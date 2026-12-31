import React, { useEffect, useRef, useMemo, useState } from 'react';
import {
  Alert, AppState, Linking, Platform, Pressable, SafeAreaView, ScrollView, StatusBar, View,
} from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import { cachedLibrary, fetchLibrary, Library } from './src/contentApi';
import { Card, Field, Button, styles, TextScaleContext, ScaledText } from './src/ui';
import { Article, LibraryView } from './src/LibraryView';
import { Planner } from './src/Planner';
import { defaultReading, ReadingPreferences, saveReading, getReading, PlanItem, listPlans } from './src/storage';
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



type Screen = 'planner' | 'library' | 'home' | 'pregnancies' | 'appointments' | 'journal' | 'postpartum' | 'settings';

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

function gestationalWeek(dueDate: string): number | null {
  const daysPregnant = 280 - daysBetweenLocalDates(todayLocal(), dueDate);
  return daysPregnant < 0 || daysPregnant >= 301 ? null : Math.max(1, Math.floor(daysPregnant / 7));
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
  const [library, setLibrary] = useState<Library | null>(null);
  const [cachedAt, setCachedAt] = useState<number | null>(null);
  const [fetching, setFetching] = useState(false);
  const [reading, setReading] = useState<ReadingPreferences>(defaultReading);
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [linkedVisit, setLinkedVisit] = useState<string | null>(null);
  const [location, setLocation] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [summaryPreview, setSummaryPreview] = useState('');
  const revision = useRef(0);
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

  function resetPrivacy() {
    setSummaryPreview('');
    setIncludeJournalInSummary(false); setIncludeAppointmentNotesInSummary(false);
    setIncludeDueDateInSummary(true); setIncludeAppointmentsInSummary(true); setIncludeQuestionsInSummary(true);
  }

  function resetForms() {
    resetPrivacy(); setLocation(''); setLinkedVisit(null); setPostpartumNotes('');
    setEditingAppointmentId(null); setEditingQuestionId(null); setEditingSymptomId(null);
    setAppointmentDate(''); setAppointmentType(''); setAppointmentNotes('');
    setQuestionText(''); setSymptomCategory(''); setSymptomSeverity(''); setSymptomNotes('');
    setLabel(''); setDueDate(''); setPlurality(1); setEditDueDate('');
  }

  useEffect(() => { if (screen !== 'appointments') resetPrivacy(); }, [screen]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', next => {
      if (next === 'active') { setNow(Date.now()); setContentRefresh(value => value + 1); }
    });
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => { listener.remove(); clearInterval(timer); };
  }, []);

  async function reload(preferredId?: string) {
    setSummaryPreview('');
    const request = ++revision.current;
    try {
      const records = await listPregnancies();
      const chosen = records.find(item => item.id === (preferredId ?? selectedId) && item.status === 'active')
        ?? records.find(item => item.status === 'active') ?? null;
      const [enabled, lead, hours, locale, size, prefs] = await Promise.all([
        getNotificationsEnabled(), getReminderLeadMinutes(), getQuietHours(), getContentLocale(), getTextSize(), getReading(),
      ]);
      const [visits, prompts, notes, nextPlans] = chosen ? await Promise.all([
        listAppointments(chosen.id), listQuestions(chosen.id), listSymptoms(chosen.id), listPlans(chosen.id),
      ]) : [[], [], [], []] as const;
      if (request !== revision.current) return;
      if ((chosen?.id ?? null) !== selectedId || preferredId) resetForms();
      setError(''); setPregnancies(records); setSelectedId(chosen?.id ?? null);
      setEditDueDate(chosen?.dueDate ?? '');
      setNotificationsState(enabled); setReminderLeadMinutesState(lead); setQuietHoursState(hours);
      setContentLocaleState(locale); setTextSizeState(size); setReading(prefs);
      setAppointments([...visits]); setQuestions([...prompts]); setSymptoms([...notes]); setPlans([...nextPlans]);
    } catch {
      if (request === revision.current) setError('Local records could not be opened. Please try again.');
    } finally {
      if (request === revision.current) setLoading(false);
    }
  }

  useEffect(() => { void reload(); void removeExportTemps(); }, []);

  const region = library?.locale === contentLocale && (!cachedAt || now - cachedAt < 7 * 86400000)
    ? { ...library, resources: library.resources.filter(r => Date.parse(r.expiresAt) > now) } : null;

  useEffect(() => {
    let current = true;
    setLibrary(null); setCachedAt(null);
    if (!activePregnancy) return;
    setFetching(true);
    void (async () => {
      const cached = await getCachedPublishedContent(contentLocale).catch(() => null);
      const copy = cached && cachedLibrary(cached, contentLocale);
      if (!current) return;
      if (copy) {
        setLibrary(copy.library); setCachedAt(copy.fetchedAt);
        setPublishedLocales(copy.library.locales);
      }
      const live = await fetchLibrary(contentLocale);
      if (!current) return;
      setFetching(false);
      if (live) {
        setLibrary(live); setCachedAt(null); setPublishedLocales(live.locales);
        await setCachedPublishedContent(contentLocale, JSON.stringify({ library: live, fetchedAt: Date.now() }))
          .catch(() => Alert.alert('Offline copy unavailable', 'Reading is available while connected.'));
      }
    })();
    return () => { current = false; };
  }, [activePregnancy?.id, contentLocale, contentRefresh]);

  async function changeReading(value: ReadingPreferences) {
    try { await saveReading(value); setReading(value); }
    catch { Alert.alert('Could not save reading preferences'); }
  }

  async function createPregnancy() {
    if (!validDate(dueDate)) {
      Alert.alert('Check the date', 'Enter a valid date in YYYY-MM-DD format.');
      return;
    }
    try {
      const id = await savePregnancy({ label, dueDate, plurality });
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
    const payload = { startsAt: appointmentDate.trim(), type: appointmentType || null, location: location.trim() || null, notes: appointmentNotes || null };
    let appointmentId = editingAppointmentId;
    try {
      if (appointmentId) await updateAppointment(appointmentId, payload);
      else appointmentId = await addAppointment({ pregnancyId: activePregnancy.id, ...payload });
    } catch {
      Alert.alert('Could not save appointment', 'Your changes are still here. Try saving again.');
      return;
    }
    setEditingAppointmentId(null); setAppointmentDate(''); setAppointmentType(''); setAppointmentNotes(''); setLocation('');
    try {
      if (notificationsEnabled) await scheduleAppointmentReminder({ id: appointmentId, pregnancyId: activePregnancy.id, ...payload });
    } catch {
      Alert.alert('Appointment saved', 'Check notification settings. The reminder could not be updated.');
    }
    await reload();
  }

  async function createQuestion() {
    if (!activePregnancy || !questionText.trim()) return;
    if (editingQuestionId) await updateQuestionText(editingQuestionId, questionText);
    else await addQuestion({ pregnancyId: activePregnancy.id, appointmentId: linkedVisit, text: questionText });
    setLinkedVisit(null);
    setEditingQuestionId(null); setQuestionText(''); await reload();
  }

  async function createSymptom() {
    if (!activePregnancy) return;
    if (!symptomCategory.trim() && !symptomNotes.trim() && !symptomSeverity) {
      Alert.alert('Nothing to save', 'You can skip this entry or add a label, intensity or note.'); return;
    }
    const severity = symptomSeverity ? Number(symptomSeverity) : null;
    if (severity !== null && (!Number.isInteger(severity) || severity < 1 || severity > 5)) {
      Alert.alert('Check severity', 'Use a value from 1 to 5, or leave it empty.'); return;
    }
    const entry = { entryType: journalType, category: symptomCategory.trim() || (journalType === 'wellbeing' ? 'Wellbeing' : 'Observation'), severity, notes: symptomNotes || null };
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
      'If your pregnancy has ended or you have experienced a loss, you can stop reminders and choose what happens to this record. Keeping it privately stops updates for this record.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Keep privately', onPress: () => void archivePregnancy(pregnancy) },
        { text: 'Delete record', style: 'destructive', onPress: () => void removePregnancy(pregnancy) },
      ],
    );
  }

  async function archivePregnancy(pregnancy: Pregnancy, status: 'ended' | 'archived' = 'ended') {
    try {
      await cancelPregnancyReminders(pregnancy.id);
      await setPregnancyStatus(pregnancy.id, status);
      const nextActive = pregnancies.find((item) => item.id !== pregnancy.id && item.status === 'active');
      resetPrivacy();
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
      resetPrivacy();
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
      let content: string;
      try {
        const info = await FileSystem.getInfoAsync(asset.uri);
        if (!info.exists || info.size > 25 * 1024 * 1024) throw new Error('Choose a backup up to 25 MB.');
        content = await FileSystem.readAsStringAsync(asset.uri);
      } finally {
        if (FileSystem.cacheDirectory && asset.uri.startsWith(FileSystem.cacheDirectory)) {
          await FileSystem.deleteAsync(asset.uri, { idempotent: true }).catch(() => undefined);
        }
      }
      const bundle = parseExportBundle(JSON.parse(content) as unknown);
      const details = `${bundle.pregnancies.length} pregnancy record(s), ${bundle.appointments.length} appointment(s), ${bundle.questions.length} question(s), ${bundle.symptomEntries.length} journal entry(s), ${bundle.postpartumEntries.length} postpartum note(s), and ${bundle.plans.length} plan item(s).`;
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
      setBusy(true);
      await Notifications.cancelAllScheduledNotificationsAsync();
      const restored = await restoreAll(bundle);
      resetForms(); setContentRefresh(n => n + 1); setLibrary(null);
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
      const recovered = !notificationsEnabled || await rescheduleActiveReminders(reminderLeadMinutes)
        .then(() => true).catch(() => false);
      Alert.alert('Restore failed', recovered ? 'Check your backup and try again.' : 'Check your reminders before trying again.');
      await reload();
    } finally {
      setBusy(false);
    }
  }

  function previewCareSummary() {
    if (!activePregnancy) return;
      setSummaryPreview(buildCareSummary({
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
      }));
  }

  async function shareCareSummary() {
    if (!activePregnancy) return;
    const directory = FileSystem.cacheDirectory;
    if (!directory) { Alert.alert('Summary unavailable', 'This device has no temporary file location.'); return; }
    const uri = `${directory}pregnancy-care-summary-${Date.now()}.txt`;
    try {
      if (!summaryPreview) return;
      const text = summaryPreview;
      await FileSystem.writeAsStringAsync(uri, text);
      if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is not available on this device.');
      await Sharing.shareAsync(uri, { mimeType: 'text/plain', dialogTitle: 'Share care preparation summary' });
    } catch (e) {
      Alert.alert('Summary unavailable', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      resetPrivacy();
      await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
    }
  }

  async function deleteData() {
    Alert.alert('Delete all local records?', 'This permanently removes pregnancy records, appointments, questions, symptom notes, notification settings, and the encryption key from this app.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete records', style: 'destructive', onPress: async () => {
        try {
          setBusy(true);
          await Notifications.cancelAllScheduledNotificationsAsync();
          await removeExportTemps();
          await deleteAllLocalData();
          resetForms(); setPlans([]); setReading(defaultReading); setLibrary(null); revision.current++;
          setPregnancies([]); setSelectedId(null); setAppointments([]); setQuestions([]); setSymptoms([]); setPostpartumEntries([]); setPostpartumPregnancyId(null); setNotificationsState(false); setScreen('home');
        } catch (e) {
          Alert.alert('Deletion incomplete', e instanceof Error ? e.message : 'The local records could not be fully removed.');
          await reload();
        } finally { setBusy(false); }
      } },
    ]);
  }

  async function contactSupport(subject = 'Pregnancy Companion feedback') {
    const email = process.env.EXPO_PUBLIC_SUPPORT_EMAIL?.trim();
    if (!email) {
      Alert.alert('Support contact unavailable', 'This build does not have a support email configured.');
      return;
    }
    try {
      await Linking.openURL(`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}`);
    } catch {
      Alert.alert('Could not open email', 'Try again or use your device email app. No app records were attached.');
    }
  }

  function renderSetup() {
    if (pregnancies.length) return <Card>
      <ScaledText style={styles.heading}>Your records</ScaledText>
      <ScaledText style={styles.body}>Tracking is off. You can review saved records or start a new one whenever you choose.</ScaledText>
      <Button title="View records" onPress={() => setScreen('pregnancies')} />
    </Card>;
    return <Card>
      <ScaledText style={styles.heading}>Start a private pregnancy record</ScaledText>
      <ScaledText style={styles.body}>Your records stay on this device. Add a due date to see a date-based week estimate.</ScaledText>
      <Field label="Due date (YYYY-MM-DD)" value={dueDate} onChangeText={setDueDate} placeholder="2027-08-24" />
      <Field label="Optional label" value={label} onChangeText={setLabel} placeholder="My pregnancy" />
      <ScaledText style={styles.label}>Pregnancy type (optional)</ScaledText>
      {[1, 2, 3].map((count) => <Button key={count} title={`${count === 1 ? 'One baby' : count === 2 ? 'Twins' : 'Triplets or more'}${plurality === count ? ' · Selected' : ''}`} secondary onPress={() => setPlurality(count as Pregnancy['plurality'])} />)}
      {validDate(dueDate) && <ScaledText style={styles.body}>Estimated stage today · {gestationalStage(dueDate)}</ScaledText>}
      <Button title="Save pregnancy" onPress={() => void createPregnancy()} />
    </Card>;
  }

  const libraryProps = region && {
    library: region, reading, save: changeReading, correction: (reference: string) => Alert.alert(
      'Suggest a correction', `The subject will include ${reference}. No personal records are attached.`,
      [{ text: 'Cancel' }, { text: 'Open feedback', onPress: () => void contactSupport('Correction · ' + reference) }]),
  };

  function renderReading(full: boolean) {
    const week = activePregnancy && gestationalWeek(activePregnancy.dueDate);
    const item = region?.weeks.find(w => w.week === week && !reading.hidden.includes(w.locale + '/' + w.week));
    return <>
      <Card>
        <ScaledText style={styles.heading}>{full ? 'Reading and resources' : 'This week'}</ScaledText>
        {cachedAt !== null && region && <ScaledText style={styles.caption}>Saved copy from {new Date(cachedAt).toLocaleDateString()}. Updates may be available.</ScaledText>}
        {fetching && <ScaledText style={styles.caption}>Checking for updates…</ScaledText>}
        {!full && item && libraryProps ? <Article key={item.locale + item.week} item={item} {...libraryProps} /> :
          (!full || !region) && <ScaledText style={styles.body}>No reviewed reading to show here yet. Your personal plan is available offline.</ScaledText>}
        <Button title={full ? 'Back to home' : 'Browse library and local resources'} secondary onPress={() => setScreen(full ? 'home' : 'library')} />
        <Button title="Refresh reviewed content" secondary onPress={() => setContentRefresh(n => n + 1)} />
      </Card>
      {full && libraryProps && <LibraryView {...libraryProps} />}
    </>;
  }

  function renderHome() {
    if (!activePregnancy) return renderSetup();
    const nextAppointment = appointments.find(a => (parseLocalAppointmentDateTime(a.startsAt)?.getTime() ?? 0) >= now);
    const timeline = [
      ...plans.filter(i => i.kind === 'Milestones').map(i => ({ at: i.createdAt, label: 'Milestone', detail: i.text })),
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
        <ScaledText style={styles.heading}>My plan</ScaledText>
        <ScaledText style={styles.body}>Checklists, contacts, birth preferences, milestones and support tasks</ScaledText>
        {plans.some(p => p.kind === 'Timer' && !p.finishedAt) && <ScaledText style={styles.caption}>A timer is running</ScaledText>}
        <Button title="Open plan and share items" onPress={() => setScreen('planner')} />
      </Card>
      {renderReading(false)}
      <Card>
        <ScaledText style={styles.heading}>Prepare for care</ScaledText>
        {nextAppointment ? <ScaledText style={styles.body}>Next appointment: {nextAppointment.startsAt}{nextAppointment.type ? ` · ${nextAppointment.type}` : ''}</ScaledText> : <ScaledText style={styles.body}>No upcoming appointments.</ScaledText>}
        <ScaledText style={styles.body}>{questions.filter((question) => question.status === 'open').length} open question(s) saved for your next visit.</ScaledText>
        <Button title="Appointments & questions" onPress={() => setScreen('appointments')} />
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Personal timeline</ScaledText>
        {timeline.length ? timeline.map((item, index) => <ScaledText key={`${item.label}-${item.at}-${index}`} style={styles.listItem}>• {new Date(item.at).toLocaleString()} · {item.label}: {item.detail}</ScaledText>) : <ScaledText style={styles.body}>Your saved appointments and private notes will appear here.</ScaledText>}
      </Card>
    </>;
  }

  const [historyId, setHistoryId] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  useEffect(() => {
    let current = true;
    setHistory([]);
    if (historyId) void Promise.all([listAppointments(historyId), listQuestions(historyId), listSymptoms(historyId),
      listPostpartumEntries(historyId), listPlans(historyId)]).then(([visits, asks, notes, after, tasks]) => {
        if (current) setHistory([
          ...visits.map(i => [i.startsAt, i.type, i.location, i.notes].filter(Boolean).join(' · ')),
          ...asks.map(i => i.status + ' · ' + i.text),
          ...notes.map(i => [i.occurredAt, i.category, i.severity, i.notes].filter(Boolean).join(' · ')),
          ...after.map(i => i.kind + ' · ' + i.notes), ...tasks.map(i => i.kind + ' · ' + i.text),
        ]);
      }).catch(() => { if (current) setHistory(['Could not load saved details.']); });
    return () => { current = false; };
  }, [historyId]);
  useEffect(() => { if (screen !== 'pregnancies') setHistoryId(null); }, [screen]);

  function renderPregnancies() {
    if (historyId) return <Card>
      <ScaledText style={styles.heading}>Saved record</ScaledText>
      <Button title="Back to records" secondary onPress={() => setHistoryId(null)} />
      {history.length ? history.map((line, index) => <ScaledText key={index} style={styles.listItem}>{line}</ScaledText>)
        : <ScaledText style={styles.body}>No saved details to display.</ScaledText>}
    </Card>;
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
        {pregnancy.status === 'active' && <Button title="End tracking or record a loss" secondary onPress={() => void endPregnancy(pregnancy)} />}
        {pregnancy.status === 'active' && <Button title="Move to postpartum" secondary onPress={() =>
          Alert.alert('Close pregnancy tracking?', 'Reminders for this record will stop. Postpartum notes will be available in Records.',
            [{ text: 'Cancel' }, { text: 'Continue', onPress: () => void archivePregnancy(pregnancy, 'archived') }])} />}
        {pregnancy.status !== 'active' && <>
          <Button title="View saved record" secondary onPress={() => setHistoryId(pregnancy.id)} />
          <Button title="Delete this record" danger onPress={() => Alert.alert('Permanently remove this record?', 'Its notes, plans and appointments will also be deleted.', [
            { text: 'Cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void removePregnancy(pregnancy) }])} />
        </>}
        {pregnancy.status === 'archived' && <Button title="Open postpartum notes" secondary onPress={() => void openPostpartumNotes(pregnancy)} />}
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
        <Field label="Location (optional)" value={location} onChangeText={setLocation} placeholder="Clinic or meeting place" />
        <Field label="Notes (optional)" value={appointmentNotes} onChangeText={setAppointmentNotes} placeholder="Anything you want to remember" multiline />
        <Button title={editingAppointmentId ? 'Save changes' : 'Save appointment'} onPress={() => void createAppointment()} />{editingAppointmentId && <Button title="Cancel edit" secondary onPress={() => { setEditingAppointmentId(null); setAppointmentDate(''); setAppointmentType(''); setAppointmentNotes(''); setLocation(''); }} /> }
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Questions for your care team</ScaledText>
        {!editingQuestionId && <>
          {!questionText && ['What should I bring to the next visit?', 'Who should I contact between visits?', 'What are my options?'].map(q =>
            <Button key={q} secondary title={q} onPress={() => setQuestionText(q)} />)}
          {appointments.map(a => <Button key={a.id} secondary={linkedVisit !== a.id}
            title={`${linkedVisit === a.id ? 'Unlink' : 'Link to'} · ${a.startsAt} ${a.type ?? ''}`}
            onPress={() => setLinkedVisit(linkedVisit === a.id ? null : a.id)} />)}
        </>}
        <Field label="Question" value={questionText} onChangeText={setQuestionText} placeholder="What would I like to ask?" multiline />
        <Button title={editingQuestionId ? 'Save question changes' : 'Save question'} onPress={() => void createQuestion()} />
        {editingQuestionId && <Button title="Cancel question edit" secondary onPress={() => { setEditingQuestionId(null); setQuestionText(''); }} />}
        {questions.map((question) => <View key={question.id}><ScaledText style={styles.listItem}>• {question.text} ({question.status}) {appointments.find(a => a.id === question.appointmentId)?.startsAt}</ScaledText><Button title="Edit question" secondary onPress={() => { setEditingQuestionId(question.id); setQuestionText(question.text); }} /><Button title={question.status === 'open' ? 'Mark as asked' : 'Reopen question'} secondary onPress={async () => { await setQuestionStatus(question.id, question.status === 'open' ? 'asked' : 'open'); await reload(); }} /><Button title="Delete question" danger onPress={async () => { await deleteQuestion(question.id); if (editingQuestionId === question.id) { setEditingQuestionId(null); setQuestionText(''); } await reload(); }} /></View>)}
      </Card>
      <Card>
        {summaryPreview ? <>
          <ScaledText style={styles.heading}>Review before sharing</ScaledText>
          <ScaledText style={styles.body}>{summaryPreview}</ScaledText>
          <Button title="Share this summary" onPress={() => void shareCareSummary()} />
          <Button title="Change selection" secondary onPress={() => setSummaryPreview('')} />
          <Button title="Cancel sharing" secondary onPress={resetPrivacy} />
        </> : <>
        <ScaledText style={styles.heading}>Shareable care summary</ScaledText>
        <ScaledText style={styles.caption}>Nothing is shared until you tap Share. Choose which sections to include. Appointment notes and journal entries start off.</ScaledText>
        <Button title={`Estimated due date: ${includeDueDateInSummary ? 'Include' : 'Hide'}`} secondary onPress={() => setIncludeDueDateInSummary(!includeDueDateInSummary)} />
        <Button title={`Appointments: ${includeAppointmentsInSummary ? 'Include' : 'Hide'}`} secondary onPress={() => { setIncludeAppointmentsInSummary(!includeAppointmentsInSummary); setIncludeAppointmentNotesInSummary(false); }} />
        {includeAppointmentsInSummary && <Button title={`Appointment notes: ${includeAppointmentNotesInSummary ? 'Include' : 'Exclude'}`} secondary onPress={() => setIncludeAppointmentNotesInSummary(!includeAppointmentNotesInSummary)} />}
        <Button title={`Open questions: ${includeQuestionsInSummary ? 'Include' : 'Hide'}`} secondary onPress={() => setIncludeQuestionsInSummary(!includeQuestionsInSummary)} />
        <Button title={`Symptom and wellbeing journal: ${includeJournalInSummary ? 'Include' : 'Exclude'}`} secondary onPress={() => setIncludeJournalInSummary(!includeJournalInSummary)} />
        <Button title="Preview care summary" onPress={previewCareSummary} />
        </>}
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Saved appointments</ScaledText>
        {appointments.length ? appointments.map((appointment) => <View key={appointment.id}><ScaledText style={styles.listItem}>• {appointment.startsAt}{appointment.type ? ` · ${appointment.type}` : ''}{appointment.location ? ' · ' + appointment.location : ''}{appointment.notes ? `\n  ${appointment.notes}` : ''}</ScaledText><Button title="Edit appointment" secondary onPress={() => { setEditingAppointmentId(appointment.id); setAppointmentDate(appointment.startsAt); setAppointmentType(appointment.type ?? ''); setAppointmentNotes(appointment.notes ?? ''); setLocation(appointment.location ?? ''); }} /><Button title="Delete appointment" danger onPress={async () => { await cancelAppointmentReminder(appointment.id); await deleteAppointment(appointment.id); if (linkedVisit === appointment.id) setLinkedVisit(null); if (editingAppointmentId === appointment.id) setEditingAppointmentId(null); await reload(); }} /></View>) : <ScaledText style={styles.body}>No appointments saved.</ScaledText>}
      </Card>
    </>;
  }

  function renderJournal() {
    if (!activePregnancy) return <Card><ScaledText style={styles.body}>Add a pregnancy record first to save notes.</ScaledText></Card>;
    return <>
      <Card>
        <ScaledText style={styles.heading}>Optional symptom and wellbeing journal</ScaledText>
        <ScaledText style={styles.caption}>This journal stores what you choose to enter. It does not diagnose symptoms or assess urgency. Add only what you want to remember.</ScaledText>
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
        <Button title="Export my records" onPress={() => Alert.alert('Export all records?', 'The file will include notes, plans and archived records in readable text. Store it privately.', [
          { text: 'Cancel' }, { text: 'Export', onPress: () => void exportData() }])} />
        <ScaledText style={styles.caption}>Exports are readable JSON files. Keep them somewhere private. You can restore one later; restoring replaces the records currently on this device.</ScaledText>
        <Button title="Restore records from backup" secondary onPress={() => void restoreData()} />
        <Button title="Delete all local records" onPress={() => void deleteData()} danger />
      </Card>
      <Card>
        <ScaledText style={styles.heading}>Content language</ScaledText>
        <ScaledText style={styles.caption}>The app requests only the selected language catalog and chooses the current week on-device. If a locale has no approved content, the app does not substitute another region’s material.</ScaledText>
        {Array.from(new Set([contentLocale, 'en-US', ...publishedLocales])).map((locale) => <Button key={locale} title={`${locale}${contentLocale === locale ? ' · Selected' : ''}`} secondary onPress={() => void changeContentLocale(locale)} />)}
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

  const androidInsets = Platform.OS === 'android' ? { paddingTop: StatusBar.currentHeight ?? 28, paddingBottom: 48 } : {};
  if (busy) return <SafeAreaView style={styles.safe}><ScaledText style={styles.loading}>Updating private records…</ScaledText></SafeAreaView>;
  if (loading) return <SafeAreaView style={styles.safe}><ScaledText style={styles.loading}>Opening encrypted local records…</ScaledText></SafeAreaView>;
  return <TextScaleContext.Provider value={textSize === 'large' ? 1.2 : 1}><SafeAreaView style={[styles.safe, androidInsets]}>
    <StatusBar barStyle="dark-content" />
    <View style={styles.header}><ScaledText style={styles.brand}>Pregnancy Companion</ScaledText><ScaledText style={styles.headerCaption}>Private by default</ScaledText></View>
    {error ? <View style={styles.error}><ScaledText style={styles.errorText}>{error}</ScaledText><Button title="Try again" onPress={() => { setLoading(true); void reload(); }} /></View> : null}
    <ScrollView key={screen + selectedId} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      {!error && <>
      {screen === 'planner' && activePregnancy && <Planner key={activePregnancy.id} owner={activePregnancy.id} plans={plans}
        appointments={appointments} reload={reload} back={() => setScreen('home')} />}
      {screen === 'library' && activePregnancy && renderReading(true)}
      {screen === 'home' && renderHome()}
      {screen === 'pregnancies' && renderPregnancies()}
      {screen === 'appointments' && renderAppointments()}
      {screen === 'journal' && renderJournal()}
      {screen === 'postpartum' && renderPostpartum()}
      {screen === 'settings' && renderSettings()}
      </>}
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
