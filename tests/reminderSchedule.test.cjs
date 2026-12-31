const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

const source = fs.readFileSync('src/reminderSchedule.ts', 'utf8');
const compiled = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
const loaded = { exports: {} };
new Function('module', 'exports', compiled)(loaded, loaded.exports);
const { calculateReminderDate, parseLocalAppointmentDateTime, reminderLeadLabel, remindersForPregnancy } = loaded.exports;

process.env.TZ = 'America/New_York';
const now = new Date(2025, 2, 8, 12, 0);
assert.equal(calculateReminderDate('2025-03-10 10:00', 60, now).getTime(), new Date(2025, 2, 10, 9, 0).getTime());
assert.equal(calculateReminderDate('2025-03-09 02:30', 60, now), null, 'rejects a nonexistent spring-forward wall time');
const dayBeforeAcrossDst = calculateReminderDate('2025-03-10 10:00', 1440, now);
assert.equal(dayBeforeAcrossDst.getHours(), 10, 'one day before preserves local wall time across DST');
assert.equal(dayBeforeAcrossDst.getDate(), 9);
const springGapAppointment = calculateReminderDate('2025-03-10 02:30', 1440, now);
assert.equal(springGapAppointment.getDate(), 9, 'keeps the reminder on the prior local calendar day');
assert.equal(springGapAppointment.getHours(), 3, 'moves a gap time to the first valid local minute');
assert.equal(springGapAppointment.getMinutes(), 0);
assert.equal(calculateReminderDate('2025-03-08 11:59', 0, now), null, 'does not schedule an overdue appointment');
assert.equal(calculateReminderDate('2025-03-08 12:30', 60, now), null, 'does not schedule a lead time that has already passed');
const quietHours = { enabled: true, start: '22:00', end: '07:00' };
const quietAdjusted = calculateReminderDate('2025-03-10 07:30', 60, now, quietHours);
assert.equal(quietAdjusted.getHours(), 7, 'moves overnight reminders to quiet-hours end');
assert.equal(quietAdjusted.getDate(), 10);
assert.equal(calculateReminderDate('2025-03-10 09:00', 60, now, quietHours).getHours(), 8, 'keeps reminders outside quiet hours');
assert.equal(calculateReminderDate('2025-03-10 07:30', 60, now, { enabled: true, start: 'bad', end: '07:00' }), null, 'rejects invalid quiet-hour settings');
assert.equal(parseLocalAppointmentDateTime('2025-02-30 10:00'), null);
assert.equal(reminderLeadLabel(1440), '1 day before');
const reminders = [
  { appointmentId: 'a', pregnancyId: 'p1', notificationId: 'n1' },
  { appointmentId: 'b', pregnancyId: 'p2', notificationId: 'n2' },
];
assert.deepEqual(remindersForPregnancy(reminders, 'p1').map((item) => item.notificationId), ['n1'], 'archiving one pregnancy selects only its reminders');
console.log('Reminder schedule helper checks passed.');
