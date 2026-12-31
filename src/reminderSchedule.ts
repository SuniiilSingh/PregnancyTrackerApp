export type ReminderLeadMinutes = 0 | 15 | 60 | 1440;

export const REMINDER_LEAD_CHOICES: readonly ReminderLeadMinutes[] = [0, 15, 60, 1440];

export type QuietHours = { enabled: boolean; start: string; end: string };

export function reminderLeadLabel(minutes: ReminderLeadMinutes): string {
  switch (minutes) {
    case 0: return 'At appointment';
    case 15: return '15 minutes before';
    case 60: return '1 hour before';
    case 1440: return '1 day before';
  }
}

/** Parses a wall-clock appointment time in the device timezone and rejects DST gaps/invalid dates. */
export function parseLocalAppointmentDateTime(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2}) ([0-2]\d):([0-5]\d)$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (hour > 23) return null;
  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day
    || date.getHours() !== hour || date.getMinutes() !== minute) return null;
  return date;
}

function parseClock(value: string): number | null {
  const match = /^(\d{2}):([0-5]\d)$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour <= 23 ? hour * 60 + minute : null;
}

function validLocalMinute(date: Date, minuteOfDay: number): Date | null {
  for (let minute = minuteOfDay; minute < 1440; minute += 1) {
    const candidate = new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(minute / 60), minute % 60);
    if (candidate.getFullYear() === date.getFullYear() && candidate.getMonth() === date.getMonth()
      && candidate.getDate() === date.getDate() && candidate.getHours() === Math.floor(minute / 60)
      && candidate.getMinutes() === minute % 60) return candidate;
  }
  return null;
}

function applyQuietHours(reminder: Date, quietHours?: QuietHours): Date | null {
  if (!quietHours?.enabled) return reminder;
  const start = parseClock(quietHours.start);
  const end = parseClock(quietHours.end);
  if (start === null || end === null || start === end) return null;
  const current = reminder.getHours() * 60 + reminder.getMinutes();
  const sameDayWindow = start < end;
  const insideQuietHours = sameDayWindow ? current >= start && current < end : current >= start || current < end;
  if (!insideQuietHours) return reminder;
  const endDate = new Date(reminder.getFullYear(), reminder.getMonth(), reminder.getDate() + (!sameDayWindow && current >= start ? 1 : 0));
  return validLocalMinute(endDate, end);
}

/** Returns the notification instant only when its local appointment and lead time are still in the future. */
export function calculateReminderDate(
  startsAt: string,
  leadMinutes: ReminderLeadMinutes,
  now: Date = new Date(),
  quietHours?: QuietHours,
): Date | null {
  const appointment = parseLocalAppointmentDateTime(startsAt);
  if (!appointment || appointment.getTime() <= now.getTime()) return null;
  let reminder: Date;
  if (leadMinutes === 1440) {
    // A day is a local calendar day, not always 24 elapsed hours across a DST boundary.
    // If the target wall time falls inside a spring-forward gap, use the first valid minute after it.
    const targetMinute = appointment.getHours() * 60 + appointment.getMinutes();
    const priorDay = new Date(appointment.getFullYear(), appointment.getMonth(), appointment.getDate() - 1);
    reminder = new Date(priorDay.getFullYear(), priorDay.getMonth(), priorDay.getDate(), 0, 0, 0, 0);
    let found = false;
    for (let minuteOfDay = targetMinute; minuteOfDay < 1440; minuteOfDay += 1) {
      const candidate = new Date(priorDay.getFullYear(), priorDay.getMonth(), priorDay.getDate(), Math.floor(minuteOfDay / 60), minuteOfDay % 60, 0, 0);
      if (candidate.getFullYear() === priorDay.getFullYear() && candidate.getMonth() === priorDay.getMonth()
        && candidate.getDate() === priorDay.getDate() && candidate.getHours() === Math.floor(minuteOfDay / 60)
        && candidate.getMinutes() === minuteOfDay % 60) {
        reminder = candidate;
        found = true;
        break;
      }
    }
    if (!found) return null;
  } else {
    reminder = new Date(appointment.getTime() - leadMinutes * 60_000);
  }
  const adjusted = applyQuietHours(reminder, quietHours);
  return adjusted && adjusted.getTime() > now.getTime() && adjusted.getTime() <= appointment.getTime() ? adjusted : null;
}

export type ReminderReference = { appointmentId: string; pregnancyId: string; notificationId: string };

export function remindersForPregnancy<T extends ReminderReference>(reminders: T[], pregnancyId: string): T[] {
  return reminders.filter((reminder) => reminder.pregnancyId === pregnancyId);
}
