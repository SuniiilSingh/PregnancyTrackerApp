# Pregnancy Companion MVP

React Native / Expo TypeScript scaffold for local pregnancy records.

## Local privacy

Pregnancy, appointment, question, symptom, and preference records are stored in SQLCipher. A random database key is kept in iOS Keychain / Android Keystore through expo-secure-store. If SQLCipher is unavailable, the app refuses to open the database; it does not fall back to plaintext. No personal records are sent to the backend.

This requires a native development build. Expo Go does not include this project's SQLCipher configuration.

## Run

Install dependencies with npm install, then generate a native development build with npx expo prebuild and run npm run ios or npm run android.

Set `EXPO_PUBLIC_CONTENT_API_URL` to the backend base URL before starting or building the app to load published weekly content. The app offers the locales present in the published content catalog, requests the selected public catalog, and selects the current week on-device; it does not send the due date, pregnancy week, journal, appointment, or question records to the backend. Published content is cached in the encrypted local database for offline reading. Without a configured backend URL or previously downloaded content, the app shows the clinician-content-unavailable state.

Set `EXPO_PUBLIC_SUPPORT_EMAIL` to provide a feedback contact. The app opens a blank email draft with a generic subject and does not attach pregnancy records. If unset, the app says that support contact is not configured.

## Scope

- Due-date setup and date-only stage calculation.
- Separate pregnancy records, including singleton/twins/triplets-or-more labels; archive or delete an ended record and cancel its reminders.
- Local timeline for appointments, questions, symptoms, and wellbeing notes.
- Optional postpartum notes for recovery, feeding, sleep, and diaper records after the user marks that a baby has arrived.
- A shareable care-preparation summary with individually selectable due date, appointments, and open questions after an explicit Share tap; appointment notes and private journal notes are off unless separately selected.
- Adjustable standard/large text size, JSON export, delete-all plus database-key deletion.
- Notification permission is off by default. When enabled, future appointment reminders use a persisted encrypted timing preference: at appointment, 15 minutes, 1 hour (default), or 1 day before. Configurable quiet hours move reminders to the next quiet-hours end unless that would be after the appointment. Timing changes reschedule active-pregnancy reminders. Reminders are stored by appointment and pregnancy, cancelled on edit/delete/archive, and all cancelled when reminders are disabled. Appointment times use the device local timezone; invalid DST wall times and reminder times already in the past are skipped. Schema versions migrate forward without resetting newer versions; app versions with an unknown newer schema stop rather than resetting the version or overwriting the database.
- Weekly content is intentionally empty until a clinician-reviewed item is published by the backend.

Reminder notifications use generic lock-screen text and do not include appointment time or type.

## Planning and continuity

Open My plan on Home to manage a visit list, packing, birth preferences, contacts, milestones and support tasks. A personal timer records start and stop timestamps using the device clock. Only one timer per pregnancy can run. Closing that record stops it. Share selected items sends just the preview text to the device sheet. Appointment notes, contact lists, timers and journal data are excluded. In Care prep you can link a new question to a visit or choose separate optional sections for the care summary.

End tracking stores a private ended record with read-only history. Move to postpartum is a separate choice. Existing archived records retain access to their postpartum notes. Review/delete closed records under Records.

Schema 6 adds plan_items. Export format 2 adds plans and reading preferences. The restore picker accepts JSON up to 25 MB and supports version 1 and legacy unversioned files. Exported JSON is readable outside the encrypted database. Restoring replaces records and disables reminders. Uninstalling the app without a backup can lose data. Prefer a new build that supports version 2 when restoring. Never downgrade a migrated device.

The library requests a public regional snapshot under /api/v1/content/library. A successful empty response removes previous articles. Downloaded copies are shown for up to seven days with a date. Search, short view, bookmarks and hidden articles stay local. Legacy undated caches need a fresh connection after upgrade. Correction drafts include the locale, week and edition only when the user chooses to open feedback. Configure EXPO_PUBLIC_SUPPORT_EMAIL for a monitored inbox.

Use Node with node:sqlite support for npm test. The continuity suite uses SQLite in memory with simulated native providers. Check actual SQLCipher, the share sheet, notification permission and accessibility on native devices too.
