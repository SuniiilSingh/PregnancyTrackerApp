const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');

// Exercise the actual migrations and queries. Native key storage and SQLCipher need device checks.
const sqlite = new DatabaseSync(':memory:');
const adapter = {
  execAsync: async sql => sqlite.exec(sql),
  runAsync: async (sql, ...args) => sqlite.prepare(sql).run(...args),
  getAllAsync: async (sql, ...args) => sqlite.prepare(sql).all(...args),
  getFirstAsync: async (sql, ...args) => sql === 'PRAGMA cipher_version'
    ? { cipher_version: 'test adapter' } : sqlite.prepare(sql).get(...args),
  async withTransactionAsync(fn) {
    sqlite.exec('BEGIN');
    try { await fn(); sqlite.exec('COMMIT'); }
    catch (e) { sqlite.exec('ROLLBACK'); throw e; }
  },
};
function load(name) {
  const exports = {};
  const code = ts.transpile(fs.readFileSync('src/' + name + '.ts', 'utf8'),
    { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
  const deps = {
    'expo-crypto': require('node:crypto'),
    'expo-sqlite': { openDatabaseAsync: async () => adapter },
    'expo-secure-store': { getItemAsync: async () => 'fixture' },
  };
  new Function('exports', 'require', code)(exports, id => deps[id]);
  return exports;
}

async function main() {
  const db = load('storage');
  const a = await db.savePregnancy({ dueDate: '2028-02-29' });
  const b = await db.savePregnancy({ dueDate: '2028-05-14' });
  const id = await db.addAppointment({ pregnancyId: a, startsAt: '2028-02-10 10:30', type: null, notes: null, location: null });
  await db.addQuestion({ pregnancyId: a, appointmentId: id, text: 'What should I bring?' });
  await db.addPlan(a, 'Hospital bag', 'Charger');
  await db.addPlan(a, 'Timer', 'Activity');
  await assert.rejects(db.addPlan(a, 'Timer', 'Second timer'));
  assert.equal((await db.listPlans(b)).length, 0);
  await db.saveReading({ saved: ['en-US/12'], hidden: [], brief: true });
  await db.setNotificationsEnabled(true);
  const bundle = JSON.parse(JSON.stringify(await db.exportAll()));
  const bad = structuredClone(bundle);
  bad.questions[0].pregnancyId = b;
  await assert.rejects(db.restoreAll(bad));
  assert.throws(() => db.parseExportBundle({ ...bundle, formatVersion: 3 }));
  assert.throws(() => db.parseExportBundle({ ...bundle, plans: undefined }));
  assert.equal((await db.listPlans(a)).length, 2);
  await db.setPregnancyStatus(a, 'ended');
  assert.ok((await db.listPlans(a)).find(p => p.kind === 'Timer').finishedAt);
  await db.deletePregnancyRecord(a);
  assert.equal((await db.listPlans(a)).length, 0);
  await db.restoreAll(bundle);
  assert.deepEqual(JSON.parse(JSON.stringify((await db.exportAll()).plans)), bundle.plans);
  assert.equal(await db.getNotificationsEnabled(), false);
  assert.deepEqual(await db.getReading(), bundle.reading);
  sqlite.exec("CREATE TRIGGER fail_restore BEFORE INSERT ON questions BEGIN SELECT RAISE(ABORT, 'interrupt'); END;");
  await assert.rejects(db.restoreAll(bundle));
  assert.equal((await db.listPlans(a)).length, 2);
  sqlite.exec('DROP TRIGGER fail_restore');
  const { reading, plans, ...legacy } = bundle;
  await db.restoreAll({ ...legacy, formatVersion: 1 });
  assert.equal((await db.listPlans(a)).length, 0);
  assert.equal((await db.listQuestions(a)).length, 1);

  const api = load('contentApi');
  const library = { locale: 'en-IN', locales: [], resources: [], history: [], weeks: [] };
  assert.deepEqual(api.readLibrary(library, 'en-IN'), library);
  assert.equal(api.readLibrary(library, 'en-US'), null);
  assert.equal(api.readLibrary({ ...library, weeks: [{ week: 12 }] }, 'en-IN'), null);
  assert.equal(api.cachedLibrary(JSON.stringify({ library, fetchedAt: Date.now() - 8 * 86400000 }), 'en-IN'), null);
  const expired = { title: 'Link', publisher: 'Example', url: 'https://example.org',
    reviewerRole: 'Reviewer', reviewedAt: '2000-01-01', expiresAt: '2000-02-01' };
  assert.deepEqual(api.readLibrary({ ...library, resources: [expired] }, 'en-IN').resources, []);
  const schedule = load('reminderSchedule');
  const at = schedule.calculateReminderDate('2027-01-01 09:00', 0, new Date(2026, 1, 1));
  assert.equal(at.getTime(), new Date(2027, 0, 1, 9).getTime());
  console.log('Record continuity, library and reminder checks passed.');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
