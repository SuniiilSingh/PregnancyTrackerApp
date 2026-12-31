import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';

const DATABASE_NAME = 'pregnancy-companion.db';
const DATABASE_KEY_NAME = 'pregnancy-companion.database-key.v1';
const DEFAULT_REMINDER_LEAD_MINUTES = 60;
let databasePromise: Promise<SQLite.SQLiteDatabase> | undefined;

export type Pregnancy = {
  id: string;
  label: string | null;
  dueDate: string;
  datingBasis: string;
  plurality: 1 | 2 | 3;
  status: 'active' | 'ended' | 'archived';
  createdAt: string;
  updatedAt: string;
};

export type Appointment = {
  id: string;
  pregnancyId: string;
  startsAt: string;
  type: string | null;
  location: string | null;
  notes: string | null;
};

export type Question = {
  id: string;
  pregnancyId: string;
  appointmentId: string | null;
  text: string;
  status: 'open' | 'asked';
  createdAt: string;
};

export type SymptomEntry = {
  id: string;
  pregnancyId: string;
  occurredAt: string;
  entryType: 'symptom' | 'wellbeing';
  category: string;
  severity: number | null;
  notes: string | null;
};

export type PostpartumKind = 'recovery' | 'feeding' | 'sleep' | 'diaper' | 'note';
export type PostpartumEntry = {
  id: string;
  pregnancyId: string;
  occurredAt: string;
  kind: PostpartumKind;
  notes: string;
};

export type TextSize = 'standard' | 'large';
export type ReminderLeadMinutes = 0 | 15 | 60 | 1440;
export type QuietHours = { enabled: boolean; start: string; end: string };

export const planKinds = ['Visit checklist', 'Hospital bag', 'Birth preferences', 'Care contacts', 'Milestones', 'Support tasks', 'Timer'] as const;
export type PlanKind = typeof planKinds[number];
export type PlanItem = {
  id: string; pregnancyId: string; kind: PlanKind; text: string;
  createdAt: string; finishedAt: string | null;
};
export type ReadingPreferences = { saved: string[]; hidden: string[]; brief: boolean };
export const defaultReading: ReadingPreferences = { saved: [], hidden: [], brief: false };

function parseReading(raw: unknown): ReadingPreferences {
  const value = objectValue(raw);
  if (!value || typeof value.brief !== 'boolean' || !Array.isArray(value.saved) || !Array.isArray(value.hidden)
      || ![...value.saved, ...value.hidden].every(key => typeof key === 'string' && /^[a-zA-Z0-9-]{1,35}\/(?:[1-9]|[1-3]\d|4[0-2])$/.test(key))) {
    throw new Error('Invalid reading preferences.');
  }
  return { saved: value.saved, hidden: value.hidden, brief: value.brief };
}

export type ExportBundle = {
  formatVersion: 2;
  plans: PlanItem[];
  reading: ReadingPreferences;
  exportedAt: string;
  pregnancies: Pregnancy[];
  appointments: Appointment[];
  questions: Question[];
  symptomEntries: SymptomEntry[];
  postpartumEntries: PostpartumEntry[];
  notificationsEnabled: boolean;
  reminderLeadMinutes: ReminderLeadMinutes;
  quietHours: QuietHours;
  contentLocale: string;
};

function objectValue(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Backup is missing a valid ${field}.`);
  return value;
}

function optionalString(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new Error(`Backup has an invalid ${field}.`);
  return value;
}

function requiredArray(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`Backup is missing a valid ${field} list.`);
  return value;
}

function validBackupDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 0));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === (month ?? 1) - 1 && parsed.getUTCDate() === day;
}

export function parseExportBundle(value: unknown): ExportBundle {
  const root = objectValue(value);
  if (!root || (root.formatVersion !== undefined && root.formatVersion !== 1 && root.formatVersion !== 2)) {
    throw new Error('This file is not a supported Pregnancy Companion backup.');
  }
  const exportedAt = requiredString(root.exportedAt, 'export date');
  if (!Number.isFinite(Date.parse(exportedAt))) throw new Error('Backup export date is invalid.');

  const pregnancies: Pregnancy[] = requiredArray(root.pregnancies, 'pregnancy').map((entry) => {
    const row = objectValue(entry);
    if (!row) throw new Error('Backup contains an invalid pregnancy record.');
    const dueDate = requiredString(row.dueDate, 'due date');
    if (!validBackupDate(dueDate)) throw new Error('Backup contains an invalid due date.');
    const plurality = row.plurality ?? 1;
    if (plurality !== 1 && plurality !== 2 && plurality !== 3) throw new Error('Backup contains an invalid pregnancy type.');
    const status = row.status;
    if (status !== 'active' && status !== 'ended' && status !== 'archived') throw new Error('Backup contains an invalid pregnancy status.');
    const createdAt = requiredString(row.createdAt, 'pregnancy creation date');
    const updatedAt = requiredString(row.updatedAt, 'pregnancy update date');
    if (!Number.isFinite(Date.parse(createdAt)) || !Number.isFinite(Date.parse(updatedAt))) throw new Error('Backup contains an invalid pregnancy timestamp.');
    return {
      id: requiredString(row.id, 'pregnancy ID'), label: optionalString(row.label, 'pregnancy label'), dueDate,
      datingBasis: typeof row.datingBasis === 'string' ? row.datingBasis : 'due-date', plurality, status,
      createdAt, updatedAt,
    };
  });
  const pregnancyIds = new Set(pregnancies.map((item) => item.id));
  if (pregnancyIds.size !== pregnancies.length) throw new Error('Backup contains duplicate pregnancy IDs.');

  const appointments: Appointment[] = requiredArray(root.appointments, 'appointment').map((entry) => {
    const row = objectValue(entry);
    if (!row) throw new Error('Backup contains an invalid appointment.');
    const pregnancyId = requiredString(row.pregnancyId, 'appointment pregnancy ID');
    if (!pregnancyIds.has(pregnancyId)) throw new Error('Backup contains an appointment without a pregnancy record.');
    return {
      id: requiredString(row.id, 'appointment ID'), pregnancyId,
      startsAt: requiredString(row.startsAt, 'appointment date'), type: optionalString(row.type, 'appointment type'),
      location: optionalString(row.location, 'appointment location'), notes: optionalString(row.notes, 'appointment notes'),
    };
  });
  for (const a of appointments) {
    if (!validBackupDate(a.startsAt.slice(0, 10)) || !/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/.test(a.startsAt)) {
      throw new Error('Invalid appointment date or time.');
    }
  }
  const owners = new Map(appointments.map(item => [item.id, item.pregnancyId]));
  const appointmentIds = new Set(appointments.map((item) => item.id));
  if (appointmentIds.size !== appointments.length) throw new Error('Backup contains duplicate appointment IDs.');

  const questions: Question[] = requiredArray(root.questions, 'question').map((entry) => {
    const row = objectValue(entry);
    if (!row) throw new Error('Backup contains an invalid question.');
    const pregnancyId = requiredString(row.pregnancyId, 'question pregnancy ID');
    const appointmentId = optionalString(row.appointmentId, 'question appointment ID');
    if (!pregnancyIds.has(pregnancyId) || (appointmentId !== null && owners.get(appointmentId) !== pregnancyId)) throw new Error('Backup contains a question with a missing linked record.');
    const status = row.status;
    if (status !== 'open' && status !== 'asked') throw new Error('Backup contains an invalid question status.');
    const createdAt = requiredString(row.createdAt, 'question date');
    if (!Number.isFinite(Date.parse(createdAt))) throw new Error('Backup contains an invalid question timestamp.');
    return { id: requiredString(row.id, 'question ID'), pregnancyId, appointmentId, text: requiredString(row.text, 'question text'), status, createdAt };
  });
  if (new Set(questions.map((item) => item.id)).size !== questions.length) throw new Error('Backup contains duplicate question IDs.');

  const symptomEntries: SymptomEntry[] = requiredArray(root.symptomEntries, 'journal entry').map((entry) => {
    const row = objectValue(entry);
    if (!row) throw new Error('Backup contains an invalid journal entry.');
    const pregnancyId = requiredString(row.pregnancyId, 'journal pregnancy ID');
    const entryType = row.entryType ?? 'symptom';
    const severity = row.severity ?? null;
    const occurredAt = requiredString(row.occurredAt, 'journal date');
    if (!pregnancyIds.has(pregnancyId) || (entryType !== 'symptom' && entryType !== 'wellbeing') || (severity !== null && (!Number.isInteger(severity) || Number(severity) < 1 || Number(severity) > 5)) || !Number.isFinite(Date.parse(occurredAt))) throw new Error('Backup contains an invalid journal entry.');
    return { id: requiredString(row.id, 'journal ID'), pregnancyId, occurredAt, entryType, category: requiredString(row.category, 'journal label'), severity: severity as number | null, notes: optionalString(row.notes, 'journal notes') };
  });
  if (new Set(symptomEntries.map((item) => item.id)).size !== symptomEntries.length) throw new Error('Backup contains duplicate journal IDs.');

  const postpartumEntries: PostpartumEntry[] = (root.postpartumEntries === undefined ? [] : requiredArray(root.postpartumEntries, 'postpartum entry')).map((entry) => {
    const row = objectValue(entry);
    if (!row) throw new Error('Backup contains an invalid postpartum entry.');
    const pregnancyId = requiredString(row.pregnancyId, 'postpartum pregnancy ID');
    const occurredAt = requiredString(row.occurredAt, 'postpartum date');
    const kind = row.kind;
    if (!pregnancyIds.has(pregnancyId) || typeof kind !== 'string' || !['recovery', 'feeding', 'sleep', 'diaper', 'note'].includes(kind) || !Number.isFinite(Date.parse(occurredAt))) throw new Error('Backup contains an invalid postpartum entry.');
    return { id: requiredString(row.id, 'postpartum ID'), pregnancyId, occurredAt, kind: kind as PostpartumKind, notes: requiredString(row.notes, 'postpartum note') };
  });
  if (new Set(postpartumEntries.map((item) => item.id)).size !== postpartumEntries.length) throw new Error('Backup contains duplicate postpartum IDs.');

  const current = root.formatVersion === 2;
  const plans: PlanItem[] = (current ? requiredArray(root.plans, 'plan') : []).map(entry => {
    const item = objectValue(entry);
    if (!item || !planKinds.some(k => k === item.kind)) throw new Error('Invalid plan item.');
    const pregnancyId = requiredString(item.pregnancyId, 'plan pregnancy');
    const createdAt = requiredString(item.createdAt, 'plan time');
    const finishedAt = optionalString(item.finishedAt, 'finish time');
    if (!pregnancyIds.has(pregnancyId) || !Number.isFinite(Date.parse(createdAt)) ||
      (finishedAt !== null && (!Number.isFinite(Date.parse(finishedAt)) || Date.parse(finishedAt) < Date.parse(createdAt)))) {
      throw new Error('Invalid plan record or time.');
    }
    return { id: requiredString(item.id, 'plan ID'), pregnancyId, kind: item.kind as PlanKind,
      text: requiredString(item.text, 'plan text'), createdAt, finishedAt };
  });
  if (new Set(plans.map(item => item.id)).size !== plans.length) throw new Error('Duplicate plan IDs.');
  const running = plans.filter(item => item.kind === 'Timer' && !item.finishedAt);
  if (running.length !== new Set(running.map(item => item.pregnancyId)).size) throw new Error('Duplicate running timers.');
  const reading = current ? parseReading(root.reading) : defaultReading;
  const quiet = objectValue(root.quietHours);
  if (root.contentLocale !== undefined && (typeof root.contentLocale !== 'string' ||
    !/^[A-Za-z]{2,8}(-[a-zA-Z0-9]{1,8})*$/.test(root.contentLocale) || root.contentLocale.length > 35)) {
    throw new Error('Invalid content language.');
  }
  const quietHours: QuietHours = {
    enabled: quiet?.enabled !== false,
    start: typeof quiet?.start === 'string' ? quiet.start : '22:00',
    end: typeof quiet?.end === 'string' ? quiet.end : '07:00',
  };
  const reminderLeadMinutes = root.reminderLeadMinutes ?? DEFAULT_REMINDER_LEAD_MINUTES;
  if (typeof reminderLeadMinutes !== 'number' || ![0, 15, 60, 1440].includes(reminderLeadMinutes) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(quietHours.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(quietHours.end) || quietHours.start === quietHours.end) throw new Error('Backup contains invalid reminder preferences.');
  return {
    formatVersion: 2, plans, reading, exportedAt, pregnancies, appointments, questions, symptomEntries, postpartumEntries,
    notificationsEnabled: root.notificationsEnabled === true, reminderLeadMinutes: Number(reminderLeadMinutes) as ReminderLeadMinutes,
    quietHours, contentLocale: typeof root.contentLocale === 'string' && root.contentLocale.trim() ? root.contentLocale : 'en-US',
  };
}

async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) databasePromise = openDatabase();
  return databasePromise;
}

async function openDatabase(): Promise<SQLite.SQLiteDatabase> {
  let key = await SecureStore.getItemAsync(DATABASE_KEY_NAME);
  if (!key) {
    key = Crypto.randomUUID();
    await SecureStore.setItemAsync(DATABASE_KEY_NAME, key, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  }

  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  const cipher = await db.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version');
  if (!cipher?.cipher_version) {
    await db.closeAsync();
    throw new Error('Encrypted local storage is unavailable in this app build. Rebuild the native app with SQLCipher enabled.');
  }

  // SQLCipher requires the key before the first database read.
  await db.execAsync(`PRAGMA key = '${key.replace(/'/g, "''")}'`);
  await db.execAsync('PRAGMA foreign_keys = ON');
  const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const schemaVersion = versionRow?.user_version ?? 0;
  if (schemaVersion > 6) {
    await db.closeAsync();
    throw new Error('This database was created by a newer app version. Update the app to open these records.');
  }
  if (schemaVersion < 1) await db.execAsync(`
    CREATE TABLE IF NOT EXISTS pregnancies (
      id TEXT PRIMARY KEY NOT NULL,
      label TEXT,
      due_date TEXT NOT NULL,
      dating_basis TEXT NOT NULL DEFAULT 'due-date',
      status TEXT NOT NULL CHECK(status IN ('active', 'ended', 'archived')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY NOT NULL,
      pregnancy_id TEXT NOT NULL REFERENCES pregnancies(id) ON DELETE CASCADE,
      starts_at TEXT NOT NULL,
      type TEXT,
      location TEXT,
      notes TEXT
    );
    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY NOT NULL,
      pregnancy_id TEXT NOT NULL REFERENCES pregnancies(id) ON DELETE CASCADE,
      appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'asked')),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS symptom_entries (
      id TEXT PRIMARY KEY NOT NULL,
      pregnancy_id TEXT NOT NULL REFERENCES pregnancies(id) ON DELETE CASCADE,
      occurred_at TEXT NOT NULL,
      category TEXT NOT NULL,
      severity INTEGER CHECK(severity IS NULL OR severity BETWEEN 1 AND 5),
      notes TEXT
    );
    CREATE TABLE IF NOT EXISTS preferences (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
    PRAGMA user_version = 1;
  `);
  if (schemaVersion < 2) await db.execAsync(`
    CREATE TABLE IF NOT EXISTS appointment_reminders (
      appointment_id TEXT PRIMARY KEY NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
      pregnancy_id TEXT NOT NULL REFERENCES pregnancies(id) ON DELETE CASCADE,
      notification_id TEXT NOT NULL
    );
    PRAGMA user_version = 2;
  `);
  if (schemaVersion < 3) await db.execAsync(`
    ALTER TABLE symptom_entries ADD COLUMN entry_type TEXT NOT NULL DEFAULT 'symptom'
      CHECK(entry_type IN ('symptom', 'wellbeing'));
    PRAGMA user_version = 3;
  `);
  if (schemaVersion < 4) await db.execAsync(`
    ALTER TABLE pregnancies ADD COLUMN plurality INTEGER NOT NULL DEFAULT 1 CHECK(plurality BETWEEN 1 AND 3);
    PRAGMA user_version = 4;
  `);
  if (schemaVersion < 5) await db.execAsync(`
    CREATE TABLE IF NOT EXISTS postpartum_entries (
      id TEXT PRIMARY KEY NOT NULL,
      pregnancy_id TEXT NOT NULL REFERENCES pregnancies(id) ON DELETE CASCADE,
      occurred_at TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('recovery', 'feeding', 'sleep', 'diaper', 'note')),
      notes TEXT NOT NULL
    );
    PRAGMA user_version = 5;
  `);
  if (schemaVersion < 6) await db.withTransactionAsync(async () => {
    await db.execAsync(`
      CREATE TABLE plan_items (
        id TEXT PRIMARY KEY NOT NULL,
        pregnancy_id TEXT NOT NULL REFERENCES pregnancies(id) ON DELETE CASCADE,
        kind TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL, finished_at TEXT
      );
      CREATE INDEX plan_owner ON plan_items(pregnancy_id, created_at);
      CREATE UNIQUE INDEX one_running_timer ON plan_items(pregnancy_id) WHERE kind = 'Timer' AND finished_at IS NULL;
      PRAGMA user_version = 6;
    `);
  });
  return db;
}

export async function getReading(): Promise<ReadingPreferences> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM preferences WHERE key = 'reading'");
  return row ? parseReading(JSON.parse(row.value)) : defaultReading;
}

export async function saveReading(value: ReadingPreferences) {
  const db = await getDatabase();
  await db.runAsync("INSERT OR REPLACE INTO preferences(key,value) VALUES ('reading',?)", JSON.stringify(value));
}

const planSelect = 'SELECT id, pregnancy_id AS pregnancyId, kind, text, created_at AS createdAt, finished_at AS finishedAt FROM plan_items';

export async function listPlans(owner: string) {
  const db = await getDatabase();
  return db.getAllAsync<PlanItem>(planSelect + ' WHERE pregnancy_id=? ORDER BY created_at DESC', owner);
}

async function insertPlan(db: SQLite.SQLiteDatabase, item: PlanItem) {
  await db.runAsync('INSERT INTO plan_items(id,pregnancy_id,kind,text,created_at,finished_at) VALUES (?,?,?,?,?,?)',
    item.id, item.pregnancyId, item.kind, item.text, item.createdAt, item.finishedAt);
}

export async function addPlan(pregnancyId: string, kind: PlanKind, text: string) {
  const db = await getDatabase();
  await insertPlan(db, { id: Crypto.randomUUID(), pregnancyId, kind, text: text.trim(),
    createdAt: new Date().toISOString(), finishedAt: null });
}

export async function updatePlan(item: PlanItem) {
  const db = await getDatabase();
  await db.runAsync('UPDATE plan_items SET text=?, finished_at=? WHERE id=? AND pregnancy_id=?',
    item.text.trim(), item.finishedAt, item.id, item.pregnancyId);
}

export async function removePlan(item: PlanItem) {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM plan_items WHERE id=? AND pregnancy_id=?', item.id, item.pregnancyId);
}

export async function listPregnancies(): Promise<Pregnancy[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>('SELECT * FROM pregnancies ORDER BY created_at DESC');
  return rows.map((row) => ({
    id: row.id, label: row.label, dueDate: row.due_date, datingBasis: row.dating_basis, plurality: row.plurality,
    status: row.status, createdAt: row.created_at, updatedAt: row.updated_at,
  }));
}

export async function savePregnancy(input: { id?: string; label?: string; dueDate: string; plurality?: Pregnancy['plurality']; status?: Pregnancy['status'] }): Promise<string> {
  const db = await getDatabase();
  const id = input.id ?? Crypto.randomUUID();
  const now = new Date().toISOString();
  if (input.id) {
    await db.runAsync('UPDATE pregnancies SET label = ?, due_date = ?, plurality = COALESCE(?, plurality), updated_at = ? WHERE id = ?', input.label?.trim() || null, input.dueDate, input.plurality ?? null, now, id);
  } else {
    await db.runAsync(
      'INSERT INTO pregnancies (id, label, due_date, plurality, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, input.label?.trim() || null, input.dueDate, input.plurality ?? 1, input.status ?? 'active', now, now,
    );
  }
  return id;
}

export async function setPregnancyStatus(id: string, status: Pregnancy['status']): Promise<void> {
  const db = await getDatabase();
  const at = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    if (status !== 'active') await db.runAsync(
      "UPDATE plan_items SET finished_at=MAX(created_at,?) WHERE pregnancy_id=? AND kind='Timer' AND finished_at IS NULL", at, id);
    await db.runAsync('UPDATE pregnancies SET status = ?, updated_at = ? WHERE id = ?', status, at, id);
  });
}

export async function deletePregnancyRecord(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM pregnancies WHERE id = ?', id);
}

export async function listAppointments(pregnancyId: string): Promise<Appointment[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>('SELECT * FROM appointments WHERE pregnancy_id = ? ORDER BY starts_at', pregnancyId);
  return rows.map((row) => ({ id: row.id, pregnancyId: row.pregnancy_id, startsAt: row.starts_at, type: row.type, location: row.location, notes: row.notes }));
}

export type AppointmentReminder = { appointmentId: string; pregnancyId: string; notificationId: string };

export async function listAppointmentReminders(pregnancyId?: string): Promise<AppointmentReminder[]> {
  const db = await getDatabase();
  const rows = pregnancyId
    ? await db.getAllAsync<any>('SELECT appointment_id, pregnancy_id, notification_id FROM appointment_reminders WHERE pregnancy_id = ?', pregnancyId)
    : await db.getAllAsync<any>('SELECT appointment_id, pregnancy_id, notification_id FROM appointment_reminders');
  return rows.map((row) => ({ appointmentId: row.appointment_id, pregnancyId: row.pregnancy_id, notificationId: row.notification_id }));
}

export async function saveAppointmentReminder(appointmentId: string, pregnancyId: string, notificationId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('INSERT INTO appointment_reminders (appointment_id, pregnancy_id, notification_id) VALUES (?, ?, ?) ON CONFLICT(appointment_id) DO UPDATE SET pregnancy_id = excluded.pregnancy_id, notification_id = excluded.notification_id', appointmentId, pregnancyId, notificationId);
}

export async function deleteAppointmentReminder(appointmentId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM appointment_reminders WHERE appointment_id = ?', appointmentId);
}

export async function deleteAppointment(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM appointments WHERE id = ?', id);
}

export async function updateAppointment(id: string, input: Pick<Appointment, 'startsAt' | 'type' | 'location' | 'notes'>): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('UPDATE appointments SET starts_at = ?, type = ?, location = ?, notes = ? WHERE id = ?', input.startsAt, input.type, input.location, input.notes, id);
}

export async function addAppointment(input: Omit<Appointment, 'id'>): Promise<string> {
  const db = await getDatabase();
  const id = Crypto.randomUUID();
  await db.runAsync(
    'INSERT INTO appointments (id, pregnancy_id, starts_at, type, location, notes) VALUES (?, ?, ?, ?, ?, ?)',
    id, input.pregnancyId, input.startsAt, input.type, input.location, input.notes,
  );
  return id;
}

export async function listQuestions(pregnancyId: string): Promise<Question[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>('SELECT * FROM questions WHERE pregnancy_id = ? ORDER BY created_at DESC', pregnancyId);
  return rows.map((row) => ({ id: row.id, pregnancyId: row.pregnancy_id, appointmentId: row.appointment_id, text: row.text, status: row.status, createdAt: row.created_at }));
}

export async function setQuestionStatus(id: string, status: Question['status']): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('UPDATE questions SET status = ? WHERE id = ?', status, id);
}

export async function updateQuestionText(id: string, text: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('UPDATE questions SET text = ? WHERE id = ?', text.trim(), id);
}

export async function deleteQuestion(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM questions WHERE id = ?', id);
}

export async function addQuestion(input: { pregnancyId: string; appointmentId?: string | null; text: string }): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'INSERT INTO questions (id, pregnancy_id, appointment_id, text, created_at) VALUES (?, ?, ?, ?, ?)',
    Crypto.randomUUID(), input.pregnancyId, input.appointmentId || null, input.text.trim(), new Date().toISOString(),
  );
}

export async function listSymptoms(pregnancyId: string): Promise<SymptomEntry[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>('SELECT * FROM symptom_entries WHERE pregnancy_id = ? ORDER BY occurred_at DESC', pregnancyId);
  return rows.map((row) => ({ id: row.id, pregnancyId: row.pregnancy_id, occurredAt: row.occurred_at, entryType: row.entry_type, category: row.category, severity: row.severity, notes: row.notes }));
}

export async function addSymptom(input: Omit<SymptomEntry, 'id'>): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'INSERT INTO symptom_entries (id, pregnancy_id, occurred_at, entry_type, category, severity, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
    Crypto.randomUUID(), input.pregnancyId, input.occurredAt, input.entryType, input.category, input.severity, input.notes,
  );
}

export async function updateSymptomEntry(id: string, input: Pick<SymptomEntry, 'entryType' | 'category' | 'severity' | 'notes'>): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('UPDATE symptom_entries SET entry_type = ?, category = ?, severity = ?, notes = ? WHERE id = ?', input.entryType, input.category.trim(), input.severity, input.notes, id);
}

export async function deleteSymptomEntry(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM symptom_entries WHERE id = ?', id);
}

export async function listPostpartumEntries(pregnancyId: string): Promise<PostpartumEntry[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>('SELECT id, pregnancy_id AS pregnancyId, occurred_at AS occurredAt, kind, notes FROM postpartum_entries WHERE pregnancy_id = ? ORDER BY occurred_at DESC', pregnancyId);
  return rows.map((row) => ({ id: row.id, pregnancyId: row.pregnancyId, occurredAt: row.occurredAt, kind: row.kind, notes: row.notes }));
}

export async function addPostpartumEntry(input: Omit<PostpartumEntry, 'id'>): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('INSERT INTO postpartum_entries (id, pregnancy_id, occurred_at, kind, notes) VALUES (?, ?, ?, ?, ?)', Crypto.randomUUID(), input.pregnancyId, input.occurredAt, input.kind, input.notes.trim());
}

export async function deletePostpartumEntry(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM postpartum_entries WHERE id = ?', id);
}

export async function getTextSize(): Promise<TextSize> {
  const db = await getDatabase();
  const result = await db.getFirstAsync<{ value: string }>('SELECT value FROM preferences WHERE key = ?', 'text_size');
  return result?.value === 'large' ? 'large' : 'standard';
}

export async function setTextSize(size: TextSize): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'text_size', size);
}

export async function getReminderLeadMinutes(): Promise<ReminderLeadMinutes> {
  const db = await getDatabase();
  const result = await db.getFirstAsync<{ value: string }>('SELECT value FROM preferences WHERE key = ?', 'reminder_lead_minutes');
  const value = Number(result?.value ?? DEFAULT_REMINDER_LEAD_MINUTES);
  return value === 0 || value === 15 || value === 60 || value === 1440 ? value : DEFAULT_REMINDER_LEAD_MINUTES;
}

export async function setReminderLeadMinutes(minutes: ReminderLeadMinutes): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'reminder_lead_minutes', String(minutes));
}

export async function getQuietHours(): Promise<QuietHours> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    "SELECT key, value FROM preferences WHERE key IN ('quiet_hours_enabled', 'quiet_hours_start', 'quiet_hours_end')",
  );
  const values = new Map(rows.map((row) => [row.key, row.value]));
  return {
    enabled: values.get('quiet_hours_enabled') !== 'false',
    start: values.get('quiet_hours_start') ?? '22:00',
    end: values.get('quiet_hours_end') ?? '07:00',
  };
}

export async function setQuietHours(value: QuietHours): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    for (const [key, stored] of [
      ['quiet_hours_enabled', String(value.enabled)],
      ['quiet_hours_start', value.start],
      ['quiet_hours_end', value.end],
    ] as const) {
      await db.runAsync('INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, stored);
    }
  });
}

export async function getCachedPublishedContent(locale = 'en-US'): Promise<string | null> {
  const db = await getDatabase();
  const result = await db.getFirstAsync<{ value: string }>('SELECT value FROM preferences WHERE key = ?', `published_content_cache:${locale}`);
  return result?.value ?? null;
}

export async function setCachedPublishedContent(locale: string, json: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', `published_content_cache:${locale}`, json);
}

export async function getContentLocale(): Promise<string> {
  const db = await getDatabase();
  const result = await db.getFirstAsync<{ value: string }>('SELECT value FROM preferences WHERE key = ?', 'content_locale');
  return result?.value ?? 'en-US';
}

export async function setContentLocale(locale: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'content_locale', locale);
}

export async function getNotificationsEnabled(): Promise<boolean> {
  const db = await getDatabase();
  const result = await db.getFirstAsync<{ value: string }>('SELECT value FROM preferences WHERE key = ?', 'notifications_enabled');
  return result?.value === 'true';
}

export async function setNotificationsEnabled(enabled: boolean): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    'notifications_enabled', String(enabled),
  );
}

export async function exportAll(): Promise<ExportBundle> {
  const db = await getDatabase();
  const [pregnancies, appointments, questions, symptomEntries, postpartumEntries, notificationsEnabled, reminderLeadMinutes, quietHours, contentLocale] = await Promise.all([
    listPregnancies(),
    db.getAllAsync<any>('SELECT id, pregnancy_id AS pregnancyId, starts_at AS startsAt, type, location, notes FROM appointments ORDER BY starts_at'),
    db.getAllAsync<any>('SELECT id, pregnancy_id AS pregnancyId, appointment_id AS appointmentId, text, status, created_at AS createdAt FROM questions ORDER BY created_at'),
    db.getAllAsync<any>('SELECT id, pregnancy_id AS pregnancyId, occurred_at AS occurredAt, entry_type AS entryType, category, severity, notes FROM symptom_entries ORDER BY occurred_at DESC'),
    db.getAllAsync<any>('SELECT id, pregnancy_id AS pregnancyId, occurred_at AS occurredAt, kind, notes FROM postpartum_entries ORDER BY occurred_at DESC'),
    getNotificationsEnabled(),
    getReminderLeadMinutes(),
    getQuietHours(),
    getContentLocale(),
  ]);
  const plans = await db.getAllAsync<PlanItem>(planSelect);
  const reading = await getReading();
  return { formatVersion: 2, plans, reading, exportedAt: new Date().toISOString(), pregnancies, appointments, questions, symptomEntries, postpartumEntries, notificationsEnabled, reminderLeadMinutes, quietHours, contentLocale };
}

export async function restoreAll(value: unknown): Promise<ExportBundle> {
  const bundle = parseExportBundle(value);
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.execAsync('DELETE FROM appointment_reminders; DELETE FROM pregnancies; DELETE FROM preferences;');
    for (const pregnancy of bundle.pregnancies) {
      await db.runAsync('INSERT INTO pregnancies (id, label, due_date, dating_basis, plurality, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', pregnancy.id, pregnancy.label, pregnancy.dueDate, pregnancy.datingBasis, pregnancy.plurality, pregnancy.status, pregnancy.createdAt, pregnancy.updatedAt);
    }
    for (const item of bundle.plans) await insertPlan(db, item);
    await db.runAsync("INSERT INTO preferences(key,value) VALUES ('reading',?)", JSON.stringify(bundle.reading));
    for (const appointment of bundle.appointments) {
      await db.runAsync('INSERT INTO appointments (id, pregnancy_id, starts_at, type, location, notes) VALUES (?, ?, ?, ?, ?, ?)', appointment.id, appointment.pregnancyId, appointment.startsAt, appointment.type, appointment.location, appointment.notes);
    }
    for (const question of bundle.questions) {
      await db.runAsync('INSERT INTO questions (id, pregnancy_id, appointment_id, text, status, created_at) VALUES (?, ?, ?, ?, ?, ?)', question.id, question.pregnancyId, question.appointmentId, question.text, question.status, question.createdAt);
    }
    for (const entry of bundle.symptomEntries) {
      await db.runAsync('INSERT INTO symptom_entries (id, pregnancy_id, occurred_at, entry_type, category, severity, notes) VALUES (?, ?, ?, ?, ?, ?, ?)', entry.id, entry.pregnancyId, entry.occurredAt, entry.entryType, entry.category, entry.severity, entry.notes);
    }
    for (const entry of bundle.postpartumEntries) {
      await db.runAsync('INSERT INTO postpartum_entries (id, pregnancy_id, occurred_at, kind, notes) VALUES (?, ?, ?, ?, ?)', entry.id, entry.pregnancyId, entry.occurredAt, entry.kind, entry.notes);
    }
    for (const [key, stored] of [
      ['notifications_enabled', 'false'],
      ['reminder_lead_minutes', String(bundle.reminderLeadMinutes)],
      ['quiet_hours_enabled', String(bundle.quietHours.enabled)],
      ['quiet_hours_start', bundle.quietHours.start],
      ['quiet_hours_end', bundle.quietHours.end],
      ['content_locale', bundle.contentLocale],
    ] as const) {
      await db.runAsync('INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, stored);
    }
  });
  return bundle;
}

export async function deleteAllLocalData(): Promise<void> {
  const errors: string[] = [];
  const pendingDatabase = databasePromise;
  databasePromise = undefined;
  try {
    if (pendingDatabase) {
      try {
        const db = await pendingDatabase;
        await db.closeAsync();
      } catch {
        // Opening can reject before a handle exists; still attempt database/key deletion below.
      }
    }
  } finally {
    try {
      await SQLite.deleteDatabaseAsync(DATABASE_NAME);
    } catch (error) {
      errors.push(`delete database: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      await SecureStore.deleteItemAsync(DATABASE_KEY_NAME);
    } catch (error) {
      errors.push(`delete encryption key: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (errors.length) throw new Error(`Some local data could not be removed (${errors.join('; ')}).`);
}
