# Pregnancy Companion MVP

React Native / Expo TypeScript scaffold for local pregnancy records.

## Local privacy

Pregnancy, appointment, question, symptom, and preference records are stored in SQLCipher. A random database key is kept in iOS Keychain / Android Keystore through expo-secure-store. If SQLCipher is unavailable, the app refuses to open the database; it does not fall back to plaintext. No personal records are sent to the backend.

This requires a native development build. Expo Go does not include this project's SQLCipher configuration.

## Run

Install dependencies with npm install, then generate a native development build with npx expo prebuild and run npm run ios or npm run android.

## Scope

- Due-date setup and date-only stage calculation.
- Separate pregnancy records; archiving cancels reminders associated with that record.
- Local appointment/question list and optional symptom journal.
- Adjustable standard/large text size, JSON export, delete-all plus database-key deletion.
- Notification permission is off by default. When enabled, future appointment reminders use a persisted encrypted timing preference: at appointment, 15 minutes, 1 hour (default), or 1 day before. Timing changes reschedule active-pregnancy reminders. Reminders are stored by appointment and pregnancy, cancelled on edit/delete/archive, and all cancelled when reminders are disabled. Appointment times use the device local timezone; invalid DST wall times and reminder times already in the past are skipped. Schema versions migrate forward without resetting newer versions; app versions with an unknown newer schema stop rather than resetting the version or overwriting the database.
- Weekly content is intentionally empty until a clinician-reviewed item is published by the backend.

Reminder notifications use generic lock-screen text and do not include appointment time or type.
