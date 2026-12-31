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

export type ExportBundle = {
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
  if (schemaVersion > 5) {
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
  return db;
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
  await db.runAsync('UPDATE pregnancies SET status = ?, updated_at = ? WHERE id = ?', status, new Date().toISOString(), id);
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
  return { exportedAt: new Date().toISOString(), pregnancies, appointments, questions, symptomEntries, postpartumEntries, notificationsEnabled, reminderLeadMinutes, quietHours, contentLocale };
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
