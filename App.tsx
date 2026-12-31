import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  Alert, Linking, Pressable, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TextInput, View,
} from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import { loadPublishedLocales, loadPublishedWeeks, PublishedWeekContent, WeekContentResult } from './src/contentApi';
import { buildCareSummary } from './src/careSummary';
import { calculateReminderDate, parseLocalAppointmentDateTime, remindersForPregnancy, REMINDER_LEAD_CHOICES, reminderLeadLabel } from './src/reminderSchedule';
import {
  addAppointment, addPostpartumEntry, addQuestion, addSymptom, deleteAllLocalData, deleteAppointment, deletePostpartumEntry, deleteQuestion, exportAll,
  deletePregnancyRecord, deleteSymptomEntry,
  getCachedPublishedContent, getContentLocale, getNotificationsEnabled, getQuietHours, listAppointments, listPostpartumEntries, listPregnancies, listQuestions, listSymptoms,
  savePregnancy, setNotificationsEnabled, setPregnancyStatus, setQuestionStatus, setTextSize, getTextSize, updateAppointment, updateQuestionText, updateSymptomEntry,
  listAppointmentReminders, saveAppointmentReminder, deleteAppointmentReminder, getReminderLeadMinutes, setReminderLeadMinutes, setCachedPublishedContent, setContentLocale, setQuietHours, ReminderLeadMinutes, QuietHours,
  Appointment, Pregnancy, PostpartumEntry, PostpartumKind, Question, SymptomEntry, parseExportBundle, restoreAll,
} from './src/storage';

const TextScaleContext = createContext(1);

type Screen = 'home' | 'pregnancies' | 'appointments' | 'journal' | 'postpartum' | 'settings';

function daysBetweenLocalDates(from: string, to: string): number {
  const parse = (value: string) => {
    const parts = value.split('-').map(Number);
    const year = parts[0] ?? 1970;
    const month = parts[1] ?? 1;
    const day = parts[2] ?? 1;
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((parse(to) - parse(from)) / 86400000);
}

function todayLocal(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function gestationalStage(dueDate: string): string {
  const daysPregnant = 280 - daysBetweenLocalDates(todayLocal(), dueDate);
  if (daysPregnant < 0) return 'Before the estimated pregnancy timeline';
  const week = Math.floor(daysPregnant / 7);
  const day = daysPregnant % 7;
  return `${week} weeks, ${day} days`; 
}

function gestationalWeek(dueDate: string): number {
  const daysPregnant = 280 - daysBetweenLocalDates(todayLocal(), dueDate);
  return Math.max(1, Math.min(42, Math.floor(Math.max(0, daysPregnant) / 7)));
}

function validAppointmentDateTime(value: string): boolean {
  return parseLocalAppointmentDateTime(value) !== null;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split('-').map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  if (year === undefined || month === undefined || day === undefined) return false;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [pregnancies, setPregnancies] = useState<Pregnancy[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [symptoms, setSymptoms] = useState<SymptomEntry[]>([]);
  const [postpartumEntries, setPostpartumEntries] = useState<PostpartumEntry[]>([]);
  const [postpartumPregnancyId, setPostpartumPregnancyId] = useState<string | null>(null);
  const [postpartumKind, setPostpartumKind] = useState<PostpartumKind>('recovery');
  const [postpartumNotes, setPostpartumNotes] = useState('');
  const [weekContent, setWeekContent] = useState<WeekContentResult>({ status: 'not-configured' });
  const [contentRefresh, setContentRefresh] = useState(0);
  const [contentLocale, setContentLocaleState] = useState('en-US');
  const [publishedLocales, setPublishedLocales] = useState<string[]>(['en-US']);
  const [notificationsEnabled, setNotificationsState] = useState(false);
  const [reminderLeadMinutes, setReminderLeadMinutesState] = useState<ReminderLeadMinutes>(60);
  const [quietHours, setQuietHoursState] = useState<QuietHours>({ enabled: true, start: '22:00', end: '07:00' });
  const [textSize, setTextSizeState] = useState<'standard' | 'large'>('standard');
  const [editingAppointmentId, setEditingAppointmentId] = useState<string | null>(null);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editingSymptomId, setEditingSymptomId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [label, setLabel] = useState('');
  const [plurality, setPlurality] = useState<Pregnancy['plurality']>(1);
  const [dueDate, setDueDate] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [appointmentDate, setAppointmentDate] = useState('');
  const [appointmentType, setAppointmentType] = useState('');
  const [appointmentNotes, setAppointmentNotes] = useState('');
  const [questionText, setQuestionText] = useState('');
  const [symptomCategory, setSymptomCategory] = useState('');
  const [symptomSeverity, setSymptomSeverity] = useState('');
  const [symptomNotes, setSymptomNotes] = useState('');
  const [journalType, setJournalType] = useState<'symptom' | 'wellbeing'>('symptom');
  const [includeJournalInSummary, setIncludeJournalInSummary] = useState(false);
  const [includeAppointmentNotesInSummary, setIncludeAppointmentNotesInSummary] = useState(false);
  const [includeDueDateInSummary, setIncludeDueDateInSummary] = useState(true);
  const [includeAppointmentsInSummary, setIncludeAppointmentsInSummary] = useState(true);
  const [includeQuestionsInSummary, setIncludeQuestionsInSummary] = useState(true);

  const activePregnancy = useMemo(
    () => pregnancies.find((item) => item.id === selectedId && item.status === 'active') ?? pregnancies.find((item) => item.status === 'active') ?? null,
    [pregnancies, selectedId],
  );

  async function reload(preferredId?: string) {
    try {
      setError('');
      const records = await listPregnancies();
      setPregnancies(records);
      const chosen = records.find((item) => item.id === preferredId && item.status === 'active') ?? records.find((item) => item.id === selectedId && item.status === 'active') ?? records.find((item) => item.status === 'active') ?? null;
      if (preferredId && preferredId !== selectedId) {
        setEditingAppointmentId(null); setEditingQuestionId(null); setEditingSymptomId(null);
        setAppointmentDate(''); setAppointmentType(''); setAppointmentNotes('');
        setQuestionText(''); setSymptomCategory(''); setSymptomSeverity(''); setSymptomNotes('');
      }
      setSelectedId(chosen?.id ?? null);
      setEditDueDate(chosen?.dueDate ?? '');
      setNotificationsState(await getNotificationsEnabled());
      setReminderLeadMinutesState(await getReminderLeadMinutes());
      setQuietHoursState(await getQuietHours());
      setContentLocaleState(await getContentLocale());
      setTextSizeState(await getTextSize());
      if (chosen) {
        const [nextAppointments, nextQuestions, nextSymptoms] = await Promise.all([
          listAppointments(chosen.id), listQuestions(chosen.id), listSymptoms(chosen.id),
        ]);
        setAppointments(nextAppointments);
        setQuestions(nextQuestions);
        setSymptoms(nextSymptoms);
      } else {
        setAppointments([]);
        setQuestions([]);
        setSymptoms([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Local storage could not be opened.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void reload(); }, []);

  useEffect(() => {
    let current = true;
    void loadPublishedLocales().then((locales) => {
      if (current && locales.length) setPublishedLocales(Array.from(new Set(['en-US', ...locales])).sort());
    });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    if (!activePregnancy) {
      setWeekContent({ status: 'not-configured' });
      return () => { current = false; };
    }
    void (async () => {
      const result = await loadPublishedWeeks(contentLocale);
      if (!current) return;
      if (result.status === 'loaded') {
        setWeekContent(result);
        await setCachedPublishedContent(contentLocale, JSON.stringify(result.weeks)).catch(() => undefined);
        return;
      }
      const cached = await getCachedPublishedContent(contentLocale).catch(() => null);
      if (cached) {
        try {
          const weeks = JSON.parse(cached) as PublishedWeekContent[];
          if (Array.isArray(weeks) && weeks.every((item) => Number.isInteger(item.week) && typeof item.title === 'string')) {
            setWeekContent({ status: 'loaded', weeks, source: 'cached' });
            return;
          }
        } catch {
          // Ignore a malformed cache and show the normal unavailable state.
        }
      }
      setWeekContent(result);
    })();
    return () => { current = false; };
  }, [activePregnancy?.id, contentLocale, contentRefresh]);

  async function createPregnancy() {
    if (!validDate(dueDate)) {
      Alert.alert('Check the date', 'Enter a valid date in YYYY-MM-DD format.');
      return;
    }
    try {
      const id = await savePregnancy({ label, dueDate, plurality });
      setSelectedId(id);
      setLabel('');
      setPlurality(1);
      setDueDate('');
      setEditDueDate('');
      setScreen('home');
      await reload(id);
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : 'Please try again.');
    }
  }

  async function updateDueDate() {
    if (!activePregnancy) return;
    if (!validDate(editDueDate)) {
      Alert.alert('Check the date', 'Enter a valid date in YYYY-MM-DD format.');
      return;
    }
    try {
      await savePregnancy({ id: activePregnancy.id, label: activePregnancy.label ?? '', dueDate: editDueDate });
      await reload();
      Alert.alert('Due date updated', 'Your existing notes and appointments stay with this pregnancy record.');
    } catch (e) {
      Alert.alert('Could not update', e instanceof Error ? e.message : 'Please try again.');
    }
  }

  async function createAppointment() {
    if (!activePregnancy || !validAppointmentDateTime(appointmentDate.trim())) {
      Alert.alert('Check the date and time', 'Use a valid local YYYY-MM-DD HH:MM time; daylight-saving gaps are invalid.'); return;
    }
    const payload = { startsAt: appointmentDate.trim(), type: appointmentType || null, location: null, notes: appointmentNotes || null };
    try {
      let appointmentId = editingAppointmentId;
      if (appointmentId) await updateAppointment(appointmentId, payload);
      else appointmentId = await addAppointment({ pregnancyId: activePregnancy.id, ...payload });
      if (notificationsEnabled && appointmentId) await scheduleAppointmentReminder({ id: appointmentId, pregnancyId: activePregnancy.id, startsAt: payload.startsAt, type: payload.type, location: payload.location, notes: payload.notes });
      setEditingAppointmentId(null); setAppointmentDate(''); setAppointmentType(''); setAppointmentNotes(''); await reload();
    } catch (error) {
      Alert.alert('Appointment saved without a reminder', error instanceof Error ? error.message : 'Please check your notification settings.');
      await reload();
    }
  }

  async function createQuestion() {
    if (!activePregnancy || !questionText.trim()) return;
    if (editingQuestionId) await updateQuestionText(editingQuestionId, questionText);
    else await addQuestion({ pregnancyId: activePregnancy.id, text: questionText });
    setEditingQuestionId(null); setQuestionText(''); await reload();
  }

  async function createSymptom() {
    if (!activePregnancy || !symptomCategory.trim()) return;
    const severity = symptomSeverity ? Number(symptomSeverity) : null;
    if (severity !== null && (!Number.isInteger(severity) || severity < 1 || severity > 5)) {
      Alert.alert('Check severity', 'Use a value from 1 to 5, or leave it empty.'); return;
    }
    const entry = { entryType: journalType, category: symptomCategory.trim(), severity, notes: symptomNotes || null };
    if (editingSymptomId) await updateSymptomEntry(editingSymptomId, entry);
    else await addSymptom({ pregnancyId: activePregnancy.id, occurredAt: new Date().toISOString(), ...entry });
    setEditingSymptomId(null); setSymptomCategory(''); setSymptomSeverity(''); setSymptomNotes(''); await reload();
  }

  async function openPostpartumNotes(pregnancy: Pregnancy) {
    try {
      setPostpartumPregnancyId(pregnancy.id);
      setPostpartumEntries(await listPostpartumEntries(pregnancy.id));
      setPostpartumKind('recovery');
      setPostpartumNotes('');
      setScreen('postpartum');
    } catch (e) {
      Alert.alert('Could not open postpartum notes', e instanceof Error ? e.message : 'Please try again.');
    }
  }

  async function savePostpartumNote() {
    if (!postpartumPregnancyId || !postpartumNotes.trim()) {
      Alert.alert('Add a note', 'Enter a short optional record before saving.');
      return;
    }
    try {
      await addPostpartumEntry({ pregnancyId: postpartumPregnancyId, occurredAt: new Date().toISOString(), kind: postpartumKind, notes: postpartumNotes });
      setPostpartumNotes('');
      setPostpartumEntries(await listPostpartumEntries(postpartumPregnancyId));
    } catch (e) {
      Alert.alert('Could not save postpartum note', e instanceof Error ? e.message : 'Please try again.');
    }
  }

  async function endPregnancy(pregnancy: Pregnancy) {
    Alert.alert(
      'Close this pregnancy record?',
      'If your pregnancy has ended or you have experienced a loss, you can stop reminders and choose what happens to this record. No pregnancy prompts will continue for an archived record.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Keep in archive', onPress: () => void archivePregnancy(pregnancy) },
        { text: 'Delete record', style: 'destructive', onPress: () => void removePregnancy(pregnancy) },
      ],
    );
  }

  async function archivePregnancy(pregnancy: Pregnancy) {
    try {
      await setPregnancyStatus(pregnancy.id, 'archived');
      await cancelPregnancyReminders(pregnancy.id);
      const nextActive = pregnancies.find((item) => item.id !== pregnancy.id && item.status === 'active');
      setSelectedId(nextActive?.id ?? null);
      setEditDueDate('');
      await reload(nextActive?.id);
    } catch (e) {
      Alert.alert('Could not close record', e instanceof Error ? e.message : 'Please try again.');
    }
  }

  async function removePregnancy(pregnancy: Pregnancy) {
    try {
      await cancelPregnancyReminders(pregnancy.id);
      await deletePregnancyRecord(pregnancy.id);
      const nextActive = pregnancies.find((item) => item.id !== pregnancy.id && item.status === 'active');
      setSelectedId(nextActive?.id ?? null);
      setEditDueDate('');
      await reload(nextActive?.id);
    } catch (e) {
      Alert.alert('Could not delete record', e instanceof Error ? e.message : 'Please try again.');
    }
  }

  async function scheduleAppointmentReminder(appointment: Appointment, enabled = notificationsEnabled, leadMinutes = reminderLeadMinutes, quiet = quietHours) {
    await cancelAppointmentReminder(appointment.id);
    if (!enabled) return;
    const date = calculateReminderDate(appointment.startsAt, leadMinutes, new Date(), quiet);
    if (!date) return;
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: { title: 'Appointment reminder', body: 'You have a saved appointment coming up.' },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
    });
    try {
      await saveAppointmentReminder(appointment.id, appointment.pregnancyId, notificationId);
    } catch (error) {
      await Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => undefined);
      throw error;
    }
  }

  async function cancelAppointmentReminder(appointmentId: string) {
    const reminder = (await listAppointmentReminders()).find((item) => item.appointmentId === appointmentId);
    if (!reminder) return;
    await Notifications.cancelScheduledNotificationAsync(reminder.notificationId);
    await deleteAppointmentReminder(appointmentId);
  }

  async function cancelPregnancyReminders(pregnancyId: string) {
    const reminders = remindersForPregnancy(await listAppointmentReminders(), pregnancyId);
    await Promise.all(reminders.map((reminder) => Notifications.cancelScheduledNotificationAsync(reminder.notificationId)));
    await Promise.all(reminders.map((reminder) => deleteAppointmentReminder(reminder.appointmentId)));
  }

  async function rescheduleActiveReminders(leadMinutes: ReminderLeadMinutes, quiet = quietHours) {
    const active = (await listPregnancies()).filter((pregnancy) => pregnancy.status === 'active');
    for (const pregnancy of active) {
      await cancelPregnancyReminders(pregnancy.id);
      for (const appointment of await listAppointments(pregnancy.id)) await scheduleAppointmentReminder(appointment, true, leadMinutes, quiet);
    }
  }

  async function saveQuietHours(next: QuietHours) {
    const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    if (!validTime(next.start) || !validTime(next.end) || next.start === next.end) {
      Alert.alert('Check quiet hours', 'Use different valid local times in HH:MM format.');
      return;
    }
    const previous = quietHours;
    try {
      await setQuietHours(next);
      setQuietHoursState(next);
      if (notificationsEnabled) await rescheduleActiveReminders(reminderLeadMinutes, next);
    } catch (e) {
      await setQuietHours(previous).catch(() => undefined);
      setQuietHoursState(previous);
      if (notificationsEnabled) await rescheduleActiveReminders(reminderLeadMinutes, previous).catch(() => undefined);
      Alert.alert('Could not update quiet hours', e instanceof Error ? e.message : 'Please try again.');
    }
  }

  async function changeReminderLeadMinutes(minutes: ReminderLeadMinutes) {
    const previous = reminderLeadMinutes;
    try {
      await setReminderLeadMinutes(minutes);
      setReminderLeadMinutesState(minutes);
      if (notificationsEnabled) await rescheduleActiveReminders(minutes);
    } catch (error) {
      await setReminderLeadMinutes(previous).catch(() => undefined);
      setReminderLeadMinutesState(previous);
      if (notificationsEnabled) await rescheduleActiveReminders(previous).catch(() => undefined);
      Alert.alert('Could not update reminder timing', error instanceof Error ? error.message : 'Please try again.');
    }
  }

  async function changeContentLocale(locale: string) {
    try {
      await setContentLocale(locale);
      setContentLocaleState(locale);
    } catch (e) {
      Alert.alert('Could not change content language', e instanceof Error ? e.message : 'Please try again.');
    }
  }

  async function toggleNotifications() {
    const next = !notificationsEnabled;
    if (next) {
      const permission = await Notifications.requestPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Notifications stay off', 'Permission was not granted. You can change this in your device settings.');
        return;
      }
      try {
        await setNotificationsEnabled(true);
        setNotificationsState(true);
        await rescheduleActiveReminders(reminderLeadMinutes, quietHours);
      } catch (e) {
        const reminders = await listAppointmentReminders().catch(() => []);
        await Promise.all(reminders.map((reminder) => Notifications.cancelScheduledNotificationAsync(reminder.notificationId).catch(() => undefined)));
        for (const reminder of reminders) await deleteAppointmentReminder(reminder.appointmentId).catch(() => undefined);
        await setNotificationsEnabled(false);
        setNotificationsState(false);
        Alert.alert('Could not schedule reminders', e instanceof Error ? e.message : 'Please try again.');
      }
    } else {
      try {
        const reminders = await listAppointmentReminders();
        await Promise.all(reminders.map((reminder) => Notifications.cancelScheduledNotificationAsync(reminder.notificationId)));
        for (const reminder of reminders) await deleteAppointmentReminder(reminder.appointmentId);
        await setNotificationsEnabled(false);
        setNotificationsState(false);
      } catch (e) {
        Alert.alert('Could not cancel reminders', e instanceof Error ? e.message : 'Please try again.');
      }
    }
  }

  async function removeExportTemps() {
    const directory = FileSystem.cacheDirectory;
    if (!directory) return;
    try {
      const names = await FileSystem.readDirectoryAsync(directory);
      await Promise.all(names.filter((name) => name.startsWith('pregnancy-companion-export') || name.startsWith('pregnancy-care-summary-')).map((name) => FileSystem.deleteAsync(`${directory}${name}`, { idempotent: true })));
    } catch {
      // Cache cleanup is best effort; the cache can disappear between reads.
    }
  }

  async function exportData() {
    const directory = FileSystem.cacheDirectory;
    if (!directory) { Alert.alert('Export unavailable', 'This device has no temporary file location.'); return; }
    const uri = `${directory}pregnancy-companion-export-${Date.now()}.json`;
    try {
      const bundle = await exportAll();
      await FileSystem.writeAsStringAsync(uri, JSON.stringify(bundle, null, 2));
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'Export pregnancy records' });
      else Alert.alert('Export unavailable', 'File sharing is not available on this device. No export file was retained.');
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
    }
  }

  async function restoreData() {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/json'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled) return;
      const asset = picked.assets[0];
      if (!asset) throw new Error('The selected file could not be opened.');
      if (asset.size !== undefined && asset.size > 25 * 1024 * 1024) throw new Error('Backup files must be 25 MB or smaller.');
      const content = await FileSystem.readAsStringAsync(asset.uri);
      const bundle = parseExportBundle(JSON.parse(content) as unknown);
      const details = `${bundle.pregnancies.length} pregnancy record(s), ${bundle.appointments.length} appointment(s), ${bundle.questions.length} question(s), ${bundle.symptomEntries.length} journal entry(s), and ${bundle.postpartumEntries.length} postpartum note(s).`;
      Alert.alert(
        'Replace records with this backup?',
        `${details}\n\nCurrent records will be replaced. Appointment reminders will stay off after restore; you can turn them on in Settings.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Replace and restore', style: 'destructive', onPress: () => void applyRestore(bundle) },
        ],
      );
    } catch (e) {
      Alert.alert('Could not read backup', e instanceof Error ? e.message : 'Choose a Pregnancy Companion JSON backup and try again.');
    }
  }

  async function applyRestore(bundle: Awaited<ReturnType<typeof parseExportBundle>>) {
    try {
      await Notifications.cancelAllScheduledNotificationsAsync();
      const restored = await restoreAll(bundle);
      setPostpartumPregnancyId(null);
      setPostpartumEntries([]);
      setNotificationsState(false);
      setReminderLeadMinutesState(restored.reminderLeadMinutes);
      setQuietHoursState(restored.quietHours);
      setContentLocaleState(restored.contentLocale);
      setEditingAppointmentId(null); setEditingQuestionId(null); setEditingSymptomId(null);
      setAppointmentDate(''); setAppointmentType(''); setAppointmentNotes(''); setQuestionText('');
      setSymptomCategory(''); setSymptomSeverity(''); setSymptomNotes('');
      await reload();
      Alert.alert('Backup restored', 'Your records are back on this device. Appointment reminders are off; turn them on in Settings when you are ready.');
    } catch (e) {
      Alert.alert('Restore failed', e instanceof Error ? e.message : 'Your records were not restored. Please try again.');
      await reload();
    }
  }

  async function shareCareSummary() {
    if (!activePregnancy) return;
    const directory = FileSystem.cacheDirectory;
    if (!directory) { Alert.alert('Summary unavailable', 'This device has no temporary file location.'); return; }
    const uri = `${directory}pregnancy-care-summary-${Date.now()}.txt`;
    try {
      const text = buildCareSummary({
        preparedAt: new Date().toLocaleString(),
        dueDate: activePregnancy.dueDate,
        stageEstimate: gestationalStage(activePregnancy.dueDate),
        appointments,
        questions,
        journal: symptoms.map((entry) => ({ ...entry, date: new Date(entry.occurredAt).toLocaleDateString() })),
        options: {
          includeDueDate: includeDueDateInSummary,
          includeAppointments: includeAppointmentsInSummary,
          includeAppointmentNotes: includeAppointmentNotesInSummary,
          includeOpenQuestions: includeQuestionsInSummary,
          includeJournal: includeJournalInSummary,
        },
      });
      await FileSystem.writeAsStringAsync(uri, text);
      if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is not available on this device.');
      await Sharing.shareAsync(uri, { mimeType: 'text/plain', dialogTitle: 'Share care preparation summary' });
    } catch (e) {
      Alert.alert('Summary unavailable', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
    }
  }

  async function deleteData() {
    Alert.alert('Delete all local records?', 'This permanently removes pregnancy records, appointments, questions, symptom notes, notification settings, and the encryption key from this app.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete records', style: 'destructive', onPress: async () => {
        try {
          await Notifications.cancelAllScheduledNotificationsAsync().catch(() => undefined);
          await removeExportTemps();
          await deleteAllLocalData();
          setPregnancies([]); setSelectedId(null); setAppointments([]); setQuestions([]); setSymptoms([]); setPostpartumEntries([]); setPostpartumPregnancyId(null); setNotificationsState(false); setScreen('home');
        } catch (e) {
          Alert.alert('Deletion incomplete', e instanceof Error ? e.message : 'The local records could not be fully removed.');
          await reload();
        }
      } },
    ]);
  }

  async function contactSupport() {
    const email = process.env.EXPO_PUBLIC_SUPPORT_EMAIL?.trim();
    if (!email) {
      Alert.alert('Support contact unavailable', 'This build does not have a support email configured.');
      return;
    }
    try {
      await Linking.openURL(`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('Pregnancy Companion feedback')}`);
    } catch {
      Alert.alert('Could not open email', 'Try again or use your device email app. No app records were attached.');
    }
  }

  function renderSetup() {
    return <Card>
      <ScaledText style={styles.heading}>Start a private pregnancy record</ScaledText>
      <ScaledText style={styles.body}>Your records stay on this device. Add a due date to see a date-based week estimate.</ScaledText>
      <Field label="Due date (YYYY-MM-DD)" value={dueDate} onChangeText={setDueDate} placeholder="2027-08-24" />
      <Field label="Optional label" value={label} onChangeText={setLabel} placeholder="My pregnancy" />
      <ScaledText style={styles.label}>Pregnancy type (optional)</ScaledText>
      {[1, 2, 3].map((count) => <Button key={count} title={`${count === 1 ? 'One baby' : count === 2 ? 'Twins' : 'Triplets or more'}${plurality === count ? ' · Selected' : ''}`} secondary onPress={() => setPlurality(count as Pregnancy['plurality'])} />)}
      <Button title="Save pregnancy" onPress={() => void createPregnancy()} />
    </Card>;
  }

  function renderWeekContent() {
    if (weekContent.status === 'not-configured') {
      return <ScaledText style={styles.body}>Reviewed weekly content will appear when a content API URL is configured. No unreviewed pregnancy guidance is shown.</ScaledText>;
    }
    if (weekContent.status === 'unavailable') {
      return <ScaledText style={styles.body}>Reviewed content could not be loaded. Check your connection and try again later.</ScaledText>;
    }
    const content: PublishedWeekContent | undefined = weekContent.weeks.find((item) => item.week === gestationalWeek(activePregnancy?.dueDate ?? ''));
    if (!content) return <ScaledText style={styles.body}>No clinician-reviewed content has been published for this week yet.</ScaledText>;
    return <>
      {weekContent.source === 'cached' && <ScaledText style={styles.caption}>Showing previously downloaded, clinician-reviewed content while offline.</ScaledText>}
      <ScaledText style={styles.kicker}>WEEK {content.week} · {content.locale}</ScaledText>
      <ScaledText style={styles.heading}>{content.title}</ScaledText>
      <ScaledText style={styles.body}>{content.development}</ScaledText>
      <ScaledText style={styles.body}>{content.maternalChanges}</ScaledText>
      <ScaledText style={styles.body}>{content.practicalInfo}</ScaledText>
      <ScaledText style={styles.caption}>Reviewed by {content.reviewerRole} · {content.reviewedAt} · version {content.contentVersion}</ScaledText>
      <ScaledText style={styles.caption}>Sources</ScaledText>
      {content.sources.map((source, index) => <ScaledText key={`${source.url}-${index}`} style={styles.caption}>{source.title} · {source.publisher} · {source.url}</ScaledText>)}
    </>;
  }

  function renderHome() {
    if (!activePregnancy) return renderSetup();
    const nextAppointment = appointments[0];
    const timeline = [
      ...appointments.map((item) => ({ at: item.startsAt.replace(' ', 'T'), label: 'Appointment', detail: `${item.startsAt}${item.type ? ` · ${item.type}` : ''}` })),
      ...questions.map((item) => ({ at: item.createdAt, label: item.status === 'asked' ? 'Question asked' : 'Question saved', detail: item.text })),
      ...symptoms.map((item) => ({ at: item.occurredAt, label: item.entryType === 'wellbeing' ? 'Wellbeing note' : 'Symptom note', detail: item.category })),
    ].sort((left, right) => new Date(right.at).getTime() - new Date(left.at).getTime()).slice(0, 6);
    return <>
      <Card>
        <ScaledText style={styles.kicker}>YOUR PREGNANCY</ScaledText>
        <ScaledText style={styles.heading}>{activePregnancy.label || 'Pregnancy record'}</ScaledText>
        {activePregnancy.plurality > 1 && <ScaledText style={styles.caption}>{activePregnancy.plurality === 2 ? 'Twins' : 'Triplets or more'}</ScaledText>}
        <ScaledText style={styles.stage}>{gestationalStage(activePregnancy.dueDate)}</ScaledText>
        <ScaledText style={styles.body}>Estimated due date: {activePregnancy.dueDate}</ScaledText>
        <ScaledText style={styles.caption}>Date estimate only. Confirm pregnancy dating with your care team.</ScaledText>
      </Card>
      <Card>
        <ScaledText style={styles.heading}>This week</ScaledText>
        {renderWeekContent()}
        <Button title="Refresh reviewed content" secondary onPress={() => setContentRefresh((value) => value + 1)} />
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Prepare for care</ScaledText>
        {nextAppointment ? <ScaledText style={styles.body}>Next appointment: {nextAppointment.startsAt}{nextAppointment.type ? ` · ${nextAppointment.type}` : ''}</ScaledText> : <ScaledText style={styles.body}>No appointment saved yet.</ScaledText>}
        <ScaledText style={styles.body}>{questions.filter((question) => question.status === 'open').length} open question(s) saved for your next visit.</ScaledText>
        <Button title="Appointments & questions" onPress={() => setScreen('appointments')} />
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Personal timeline</ScaledText>
        {timeline.length ? timeline.map((item, index) => <ScaledText key={`${item.label}-${item.at}-${index}`} style={styles.listItem}>• {new Date(item.at).toLocaleString()} · {item.label}: {item.detail}</ScaledText>) : <ScaledText style={styles.body}>Your saved appointments and private notes will appear here.</ScaledText>}
      </Card>
    </>;
  }

  function renderPregnancies() {
    return <>
      <Card>
        <ScaledText style={styles.heading}>Pregnancy records</ScaledText>
        <ScaledText style={styles.body}>Each pregnancy has its own record. Creating a new one will not overwrite older records.</ScaledText>
        <Field label="Due date (YYYY-MM-DD)" value={dueDate} onChangeText={setDueDate} placeholder="2027-08-24" />
        <Field label="Optional label" value={label} onChangeText={setLabel} placeholder="My pregnancy" />
        <ScaledText style={styles.label}>Pregnancy type</ScaledText>
        {[1, 2, 3].map((count) => <Button key={count} title={`${count === 1 ? 'One baby' : count === 2 ? 'Twins' : 'Triplets or more'}${plurality === count ? ' · Selected' : ''}`} secondary onPress={() => setPlurality(count as Pregnancy['plurality'])} />)}
        <Button title="Add another pregnancy" onPress={() => void createPregnancy()} />
      </Card>
      {pregnancies.map((pregnancy) => <Card key={pregnancy.id}>
        <ScaledText style={styles.heading}>{pregnancy.label || 'Pregnancy record'}</ScaledText>
        <ScaledText style={styles.body}>Due date {pregnancy.dueDate} · {pregnancy.status}{pregnancy.plurality > 1 ? ` · ${pregnancy.plurality === 2 ? 'Twins' : 'Triplets or more'}` : ''}</ScaledText>
        {pregnancy.id === activePregnancy?.id && pregnancy.status === 'active' && <><Field label="Update due date (YYYY-MM-DD)" value={editDueDate} onChangeText={setEditDueDate} placeholder="2027-08-24" /><Button title="Save due date" secondary onPress={() => void updateDueDate()} /></>}
        {pregnancy.status === 'active' && <Button title="Use this record" onPress={() => { setEditDueDate(''); setScreen('home'); void reload(pregnancy.id); }} />}
        {pregnancy.status === 'active' && <Button title="End or close this record" secondary onPress={() => void endPregnancy(pregnancy)} />}
        {pregnancy.status === 'archived' && <Button title="Baby has arrived? Start postpartum notes" secondary onPress={() => void openPostpartumNotes(pregnancy)} />}
      </Card>)}
    </>;
  }

  function renderAppointments() {
    if (!activePregnancy) return <Card><ScaledText style={styles.body}>Add a pregnancy record first to save appointments.</ScaledText></Card>;
    return <>
      <Card>
        <ScaledText style={styles.heading}>{editingAppointmentId ? 'Edit appointment' : 'Add an appointment'}</ScaledText>
        <ScaledText style={styles.caption}>Use a local date and time, for example 2027-01-18 09:30.</ScaledText>
        <Field label="Date and time" value={appointmentDate} onChangeText={setAppointmentDate} placeholder="2027-01-18 09:30" />
        <Field label="Appointment type (optional)" value={appointmentType} onChangeText={setAppointmentType} placeholder="Midwife visit" />
        <Field label="Notes (optional)" value={appointmentNotes} onChangeText={setAppointmentNotes} placeholder="Anything you want to remember" multiline />
        <Button title={editingAppointmentId ? 'Save changes' : 'Save appointment'} onPress={() => void createAppointment()} />{editingAppointmentId && <Button title="Cancel edit" secondary onPress={() => { setEditingAppointmentId(null); setAppointmentDate(''); setAppointmentType(''); setAppointmentNotes(''); }} /> }
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Questions for your care team</ScaledText>
        <Field label="Question" value={questionText} onChangeText={setQuestionText} placeholder="What would I like to ask?" multiline />
        <Button title={editingQuestionId ? 'Save question changes' : 'Save question'} onPress={() => void createQuestion()} />
        {editingQuestionId && <Button title="Cancel question edit" secondary onPress={() => { setEditingQuestionId(null); setQuestionText(''); }} />}
        {questions.map((question) => <View key={question.id}><ScaledText style={styles.listItem}>• {question.text} ({question.status})</ScaledText><Button title="Edit question" secondary onPress={() => { setEditingQuestionId(question.id); setQuestionText(question.text); }} /><Button title={question.status === 'open' ? 'Mark as asked' : 'Reopen question'} secondary onPress={async () => { await setQuestionStatus(question.id, question.status === 'open' ? 'asked' : 'open'); await reload(); }} /><Button title="Delete question" danger onPress={async () => { await deleteQuestion(question.id); if (editingQuestionId === question.id) { setEditingQuestionId(null); setQuestionText(''); } await reload(); }} /></View>)}
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Shareable care summary</ScaledText>
        <ScaledText style={styles.caption}>Nothing is shared until you tap Share. Choose which sections to include. Appointment notes and journal entries start off.</ScaledText>
        <Button title={`Estimated due date: ${includeDueDateInSummary ? 'Include' : 'Hide'}`} secondary onPress={() => setIncludeDueDateInSummary(!includeDueDateInSummary)} />
        <Button title={`Appointments: ${includeAppointmentsInSummary ? 'Include' : 'Hide'}`} secondary onPress={() => setIncludeAppointmentsInSummary(!includeAppointmentsInSummary)} />
        {includeAppointmentsInSummary && <Button title={`Appointment notes: ${includeAppointmentNotesInSummary ? 'Include' : 'Exclude'}`} secondary onPress={() => setIncludeAppointmentNotesInSummary(!includeAppointmentNotesInSummary)} />}
        <Button title={`Open questions: ${includeQuestionsInSummary ? 'Include' : 'Hide'}`} secondary onPress={() => setIncludeQuestionsInSummary(!includeQuestionsInSummary)} />
        <Button title={`Symptom and wellbeing journal: ${includeJournalInSummary ? 'Include' : 'Exclude'}`} secondary onPress={() => setIncludeJournalInSummary(!includeJournalInSummary)} />
        <Button title="Share care-preparation summary" onPress={() => void shareCareSummary()} />
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Saved appointments</ScaledText>
        {appointments.length ? appointments.map((appointment) => <View key={appointment.id}><ScaledText style={styles.listItem}>• {appointment.startsAt}{appointment.type ? ` · ${appointment.type}` : ''}{appointment.notes ? `\n  ${appointment.notes}` : ''}</ScaledText><Button title="Edit appointment" secondary onPress={() => { setEditingAppointmentId(appointment.id); setAppointmentDate(appointment.startsAt); setAppointmentType(appointment.type ?? ''); setAppointmentNotes(appointment.notes ?? ''); }} /><Button title="Delete appointment" danger onPress={async () => { await cancelAppointmentReminder(appointment.id); await deleteAppointment(appointment.id); if (editingAppointmentId === appointment.id) setEditingAppointmentId(null); await reload(); }} /></View>) : <ScaledText style={styles.body}>No appointments saved.</ScaledText>}
      </Card>
    </>;
  }

  function renderJournal() {
    if (!activePregnancy) return <Card><ScaledText style={styles.body}>Add a pregnancy record first to save notes.</ScaledText></Card>;
    return <>
      <Card>
        <ScaledText style={styles.heading}>Optional symptom and wellbeing journal</ScaledText>
        <ScaledText style={styles.caption}>This journal stores what you choose to enter. It does not diagnose symptoms or assess urgency. Every field is optional except the short label.</ScaledText>
        <Button title={`Entry type: ${journalType === 'symptom' ? 'Symptom' : 'Wellbeing'}`} secondary onPress={() => setJournalType(journalType === 'symptom' ? 'wellbeing' : 'symptom')} />
        <Field label={journalType === 'symptom' ? 'Symptom or observation' : 'How you are feeling (optional label)'} value={symptomCategory} onChangeText={setSymptomCategory} placeholder={journalType === 'symptom' ? 'For example: sleep, nausea, or a note' : 'For example: calm, worried, tired, or skip'} />
        <Field label="Severity or intensity (optional, 1–5)" value={symptomSeverity} onChangeText={setSymptomSeverity} placeholder="Leave empty if you prefer" keyboardType="number-pad" />
        <Field label="Context (optional)" value={symptomNotes} onChangeText={setSymptomNotes} placeholder="Anything you want to remember" multiline />
        <Button title={editingSymptomId ? 'Save entry changes' : 'Save private entry'} onPress={() => void createSymptom()} />
        {editingSymptomId && <Button title="Cancel entry edit" secondary onPress={() => { setEditingSymptomId(null); setSymptomCategory(''); setSymptomSeverity(''); setSymptomNotes(''); }} />}
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Your private entries</ScaledText>
        {symptoms.length ? symptoms.map((symptom) => <View key={symptom.id}><ScaledText style={styles.listItem}>• {new Date(symptom.occurredAt).toLocaleString()} · {symptom.entryType === 'wellbeing' ? 'Wellbeing' : 'Symptom'}: {symptom.category}{symptom.severity ? ` · intensity ${symptom.severity}/5` : ''}{symptom.notes ? `\n  ${symptom.notes}` : ''}</ScaledText><Button title="Edit entry" secondary onPress={() => { setEditingSymptomId(symptom.id); setJournalType(symptom.entryType); setSymptomCategory(symptom.category); setSymptomSeverity(symptom.severity?.toString() ?? ''); setSymptomNotes(symptom.notes ?? ''); }} /><Button title="Delete entry" danger onPress={async () => { await deleteSymptomEntry(symptom.id); if (editingSymptomId === symptom.id) { setEditingSymptomId(null); setSymptomCategory(''); setSymptomSeverity(''); setSymptomNotes(''); } await reload(); }} /></View>) : <ScaledText style={styles.body}>No journal entries saved.</ScaledText>}
      </Card>
    </>;
  }

  function renderPostpartum() {
    const pregnancy = pregnancies.find((item) => item.id === postpartumPregnancyId);
    if (!pregnancy) return <Card><ScaledText style={styles.body}>Choose an archived pregnancy record to open postpartum notes.</ScaledText><Button title="Back to records" onPress={() => setScreen('pregnancies')} /></Card>;
    const kinds: PostpartumKind[] = ['recovery', 'feeding', 'sleep', 'diaper', 'note'];
    return <>
      <Card>
        <ScaledText style={styles.heading}>Postpartum notes</ScaledText>
        <ScaledText style={styles.caption}>Private, user-entered notes only. This screen does not assess health or replace your care team’s advice. Entries stay with {pregnancy.label || 'this pregnancy record'}.</ScaledText>
        <ScaledText style={styles.label}>Note type</ScaledText>
        {kinds.map((kind) => <Button key={kind} title={`${kind[0]?.toUpperCase()}${kind.slice(1)}${postpartumKind === kind ? ' · Selected' : ''}`} secondary onPress={() => setPostpartumKind(kind)} />)}
        <Field label="Your note" value={postpartumNotes} onChangeText={setPostpartumNotes} placeholder="A brief note for your own records" multiline />
        <Button title="Save postpartum note" onPress={() => void savePostpartumNote()} />
        <Button title="Back to pregnancy records" secondary onPress={() => setScreen('pregnancies')} />
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Postpartum timeline</ScaledText>
        {postpartumEntries.length ? postpartumEntries.map((entry) => <View key={entry.id}><ScaledText style={styles.listItem}>• {new Date(entry.occurredAt).toLocaleString()} · {entry.kind}: {entry.notes}</ScaledText><Button title="Delete note" danger onPress={async () => { await deletePostpartumEntry(entry.id); if (postpartumPregnancyId) setPostpartumEntries(await listPostpartumEntries(postpartumPregnancyId)); }} /></View>) : <ScaledText style={styles.body}>No postpartum notes saved.</ScaledText>}
      </Card>
    </>;
  }

  function renderSettings() {
    return <>
      <Card>
        <ScaledText style={styles.heading}>Privacy and notifications</ScaledText><ScaledText style={styles.body}>Text size: {textSize === 'large' ? 'Large' : 'Standard'}</ScaledText><Button title="Use larger text" secondary onPress={async () => { await setTextSize('large'); setTextSizeState('large'); }} /><Button title="Use standard text" secondary onPress={async () => { await setTextSize('standard'); setTextSizeState('standard'); }} />
        <ScaledText style={styles.body}>Your pregnancy records are stored locally in an encrypted database. No record is sent to the backend.</ScaledText>
        <Button title={`Appointment reminders: ${notificationsEnabled ? 'On' : 'Off'}`} onPress={() => void toggleNotifications()} secondary />
        <ScaledText style={styles.caption}>Notifications are off by default. When enabled, future appointment reminders are scheduled using the selected timing. Archiving a record cancels only its reminders; turning reminders off cancels all appointment reminders.</ScaledText>
        <ScaledText style={styles.body}>Reminder timing: {reminderLeadLabel(reminderLeadMinutes)}</ScaledText>
        {REMINDER_LEAD_CHOICES.map((minutes) => <Button key={minutes} title={`${reminderLeadLabel(minutes)}${minutes === reminderLeadMinutes ? ' · Selected' : ''}`} secondary onPress={() => void changeReminderLeadMinutes(minutes)} />)}
        <Button title={`Quiet hours: ${quietHours.enabled ? 'On' : 'Off'}`} secondary onPress={() => void saveQuietHours({ ...quietHours, enabled: !quietHours.enabled })} />
        <Field label="Quiet hours start (local HH:MM)" value={quietHours.start} onChangeText={(start) => setQuietHoursState({ ...quietHours, start })} placeholder="22:00" />
        <Field label="Quiet hours end (local HH:MM)" value={quietHours.end} onChangeText={(end) => setQuietHoursState({ ...quietHours, end })} placeholder="07:00" />
        <Button title="Save quiet hours" secondary onPress={() => void saveQuietHours(quietHours)} />
        <ScaledText style={styles.caption}>Reminders that fall during quiet hours move to the next quiet-hours end, unless that would be after the appointment.</ScaledText>
        <Button title="Export my records" onPress={() => void exportData()} />
        <ScaledText style={styles.caption}>Exports are readable JSON files. Keep them somewhere private. You can restore one later; restoring replaces the records currently on this device.</ScaledText>
        <Button title="Restore records from backup" secondary onPress={() => void restoreData()} />
        <Button title="Delete all local records" onPress={() => void deleteData()} danger />
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Content language</ScaledText>
        <ScaledText style={styles.caption}>The app requests only the selected language catalog and chooses the current week on-device. If a locale has no approved content, the app does not substitute another region’s material.</ScaledText>
        {publishedLocales.map((locale) => <Button key={locale} title={`${locale}${contentLocale === locale ? ' · Selected' : ''}`} secondary onPress={() => void changeContentLocale(locale)} />)}
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Health content</ScaledText>
        <ScaledText style={styles.body}>Weekly guidance appears only when the backend has a published clinician-reviewed item. Until then, the app shows an unavailable-content state instead of medical copy. Personal records stay on this device.</ScaledText>
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Help and feedback</ScaledText>
        <ScaledText style={styles.body}>No records are attached to feedback. This MVP has no ads or subscription prompts.</ScaledText>
        <Button title="Contact support" secondary onPress={() => void contactSupport()} />
      </Card>
    </>;
  }

  if (loading) return <SafeAreaView style={styles.safe}><ScaledText style={styles.loading}>Opening encrypted local records…</ScaledText></SafeAreaView>;
  return <TextScaleContext.Provider value={textSize === 'large' ? 1.2 : 1}><SafeAreaView style={styles.safe}>
    <StatusBar barStyle="dark-content" />
    <View style={styles.header}><ScaledText style={styles.brand}>Pregnancy Companion</ScaledText><ScaledText style={styles.headerCaption}>Private by default</ScaledText></View>
    {error ? <View style={styles.error}><ScaledText style={styles.errorText}>{error}</ScaledText><Button title="Try again" onPress={() => { setLoading(true); void reload(); }} /></View> : null}
    <ScrollView contentContainerStyle={styles.content}>
      {screen === 'home' && renderHome()}
      {screen === 'pregnancies' && renderPregnancies()}
      {screen === 'appointments' && renderAppointments()}
      {screen === 'journal' && renderJournal()}
      {screen === 'postpartum' && renderPostpartum()}
      {screen === 'settings' && renderSettings()}
    </ScrollView>
    <View style={styles.nav}>
      {([['home', 'Home'], ['pregnancies', 'Records'], ['appointments', 'Care prep'], ['journal', 'Journal'], ['settings', 'Settings']] as const).map(([key, title]) =>
        <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: screen === key }} onPress={() => setScreen(key)} style={[styles.navItem, screen === key && styles.navSelected]}>
          <ScaledText style={[styles.navText, screen === key && styles.navTextSelected]}>{title}</ScaledText>
        </Pressable>,
      )}
    </View>
  </SafeAreaView></TextScaleContext.Provider>;
}

function ScaledText(props: React.ComponentProps<typeof Text>) {
  const scale = useContext(TextScaleContext);
  const flat = StyleSheet.flatten(props.style) ?? {};
  return <Text {...props} style={[flat, typeof flat.fontSize === 'number' ? { fontSize: flat.fontSize * scale } : null, typeof flat.lineHeight === 'number' ? { lineHeight: flat.lineHeight * scale } : null]} />;
}

function Card({ children }: { children: React.ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

function Field(props: React.ComponentProps<typeof TextInput> & { label: string }) {
  const { label, ...inputProps } = props;
  const scale = useContext(TextScaleContext);
  return <View style={styles.fieldWrap}><ScaledText style={styles.label}>{label}</ScaledText><TextInput {...inputProps} accessibilityLabel={label} style={[styles.input, { fontSize: 16 * scale }, inputProps.multiline && styles.multiline]} placeholderTextColor="#68717d" /></View>;
}

function Button({ title, onPress, secondary, danger }: { title: string; onPress: () => void; secondary?: boolean; danger?: boolean }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={[styles.button, secondary && styles.buttonSecondary, danger && styles.buttonDanger]}>
    <ScaledText style={[styles.buttonText, secondary && styles.buttonSecondaryText]}>{title}</ScaledText>
  </Pressable>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f5f7f5' },
  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14, backgroundColor: '#f5f7f5' },
  brand: { fontSize: 22, fontWeight: '700', color: '#173c38' },
  headerCaption: { marginTop: 3, fontSize: 13, color: '#52625e' },
  content: { padding: 16, paddingBottom: 26 },
  card: { backgroundColor: '#ffffff', borderRadius: 18, padding: 18, marginBottom: 14, borderWidth: 1, borderColor: '#e3e9e5' },
  kicker: { fontSize: 12, color: '#366a60', fontWeight: '700', letterSpacing: 0.7, marginBottom: 5 },
  heading: { fontSize: 20, lineHeight: 27, fontWeight: '700', color: '#1e302d', marginBottom: 9 },
  stage: { fontSize: 25, lineHeight: 32, fontWeight: '700', color: '#257365', marginBottom: 6 },
  body: { fontSize: 16, lineHeight: 23, color: '#384540', marginBottom: 8 },
  caption: { fontSize: 13, lineHeight: 19, color: '#5b6963', marginBottom: 8 },
  fieldWrap: { marginTop: 8, marginBottom: 8 },
  label: { fontSize: 14, fontWeight: '600', color: '#34433e', marginBottom: 5 },
  input: { minHeight: 46, borderRadius: 10, borderWidth: 1, borderColor: '#b9c8c1', backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 10, color: '#17231f', fontSize: 16 },
  multiline: { minHeight: 82, textAlignVertical: 'top' },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14, borderRadius: 10, backgroundColor: '#1e6659', marginTop: 8 },
  buttonSecondary: { backgroundColor: '#e7f0ed', borderWidth: 1, borderColor: '#bad1c9' },
  buttonDanger: { backgroundColor: '#9e3434' },
  buttonText: { fontSize: 15, fontWeight: '700', color: '#fff' },
  buttonSecondaryText: { color: '#1d5046' },
  listItem: { fontSize: 15, lineHeight: 22, color: '#34433e', marginTop: 10 },
  nav: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderColor: '#dce5e0', paddingHorizontal: 4, paddingTop: 7, paddingBottom: 10 },
  navItem: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingHorizontal: 2 },
  navSelected: { backgroundColor: '#e4f1ec' },
  navText: { fontSize: 12, color: '#59665f', fontWeight: '500' },
  navTextSelected: { color: '#15584a', fontWeight: '700' },
  error: { marginHorizontal: 16, marginBottom: 8, padding: 12, borderRadius: 12, backgroundColor: '#fff0ee', borderColor: '#e3b6ae', borderWidth: 1 },
  errorText: { fontSize: 14, lineHeight: 20, color: '#742c22' },
  loading: { flex: 1, textAlign: 'center', textAlignVertical: 'center', padding: 24, fontSize: 16, color: '#34433e' },
});
