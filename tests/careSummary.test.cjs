const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

const source = fs.readFileSync('src/careSummary.ts', 'utf8');
const compiled = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
const loaded = { exports: {} };
new Function('module', 'exports', compiled)(loaded, loaded.exports);

const text = loaded.exports.buildCareSummary({
  preparedAt: '2026-12-31',
  dueDate: '2027-08-24',
  stageEstimate: '5 weeks, 0 days',
  appointments: [{ startsAt: '2027-01-18 09:30', type: 'Midwife visit', notes: 'Sensitive detail' }],
  questions: [{ text: 'Question to ask', status: 'open' }, { text: 'Already asked', status: 'asked' }],
  journal: [{ date: '2026-12-31', entryType: 'wellbeing', category: 'Worried', severity: null, notes: 'Private detail' }],
  options: { includeDueDate: true, includeAppointments: true, includeAppointmentNotes: false, includeOpenQuestions: true, includeJournal: false },
});
assert.match(text, /Estimated due date: 2027-08-24/);
assert.match(text, /Midwife visit/);
assert.match(text, /Question to ask/);
assert.doesNotMatch(text, /Sensitive detail/);
assert.doesNotMatch(text, /Already asked/);
assert.doesNotMatch(text, /Private detail/);
console.log('Care summary checks passed.');
