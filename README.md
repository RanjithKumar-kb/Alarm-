# Smart Alarm — Architecture & Implementation Guide

An intelligent, mobile-first smart alarm application that wakes users with one consistent, expressive Indian Auntie voice, contextual Gemini reasoning, multilingual code-switching (`Tamil`, `English`, `Tanglish`, `Hindi`), offline audio caching, and verifiable wake-up challenges.

---

## 1. System Architecture

```text
[Mobile / Web Client (React 19 + Tailwind v4)]
  ├── Alarm Clock Scheduler & Offline WAV Cache (Cache API / IndexedDB)
  ├── Full-Screen Ringing Screen + Escalating Snooze Engine
  ├── Wake-Up Challenges (Camera Photo, Speech Verification, QR, Movement)
  └── Bearer Session Auth (In-Memory Token, Zero localStorage Secrets)
          │
          ▼  HTTPS / REST API (/api/*)
[Express Backend Server (server.ts)]
  ├── Auth Service (scrypt password hashing + HMAC-SHA256 Bearer tokens)
  ├── AI Dialogue Service (Gemini 4 Hydrogen + Structured JSON + Memory)
  ├── Fixed Auntie Voice Service (Locked Voice Configuration v1.0.0)
  │     ├── Primary Indian TTS: Sarvam AI (bulbul:v4-flash, locked speaker)
  │     └── Studio TTS Engine: Gemini 3.8 Flash TTS (locked Kore + Auntie Voice Design)
  ├── Audio Cache Pipeline (SHA-256 deduplication + WAV RIFF header validation)
  ├── Multimodal Challenge Verifier (Gemini Vision + Gemini 3.5 Transcribe)
  └── Relational Persistence Layer (data/alarm_db.json + Supabase SQL migration)
```

---

## 2. Project Folder Structure

```text
/
├── index.html                        # Typography (Fraunces, Plus Jakarta Sans, JetBrains Mono)
├── metadata.json                     # App capabilities & camera/mic permissions
├── package.json                      # Express + Vite + TypeScript + test scripts
├── server.ts                         # Express REST API & Vite SSR/dev entry point
├── server/
│   ├── config/
│   │   └── voiceConfig.ts            # Permanent, admin-locked Auntie voice identity
│   ├── db/
│   │   └── store.ts                  # 14-table relational repository & audio cache index
│   ├── services/
│   │   ├── authService.ts            # scrypt auth, Bearer sessions, first-run admin lock
│   │   ├── aiDialogueService.ts      # Gemini structured dialogue + non-repetition memory
│   │   ├── voiceService.ts           # Locked TTS synthesis + WAV validation + caching
│   │   └── challengeService.ts       # Multimodal photo & speech challenge verification
│   └── tests/
│       └── voiceConsistency.test.ts  # Automated voice identity invariant test suite
├── supabase/
│   └── migrations/
│       └── 001_initial_schema.sql    # Production PostgreSQL / Supabase 14-table DDL + RLS
└── src/
    ├── App.tsx                       # Root state, auth router, live alarm clock watcher
    ├── index.css                     # Tailwind v4 styles & dark-mode custom variant
    ├── types/alarm.ts                # Shared TypeScript domain contracts
    ├── lib/api.ts                    # Typed client API & browser offline audio caching
    └── components/
        ├── WelcomeAuthScreen.tsx     # Welcome, Login, Registration, 3-step Onboarding
        ├── AlarmDashboard.tsx        # Next alarm countdown, schedule strip, alarm list
        ├── AlarmEditorModal.tsx      # Alarm builder + pre-alarm audio generation
        ├── VoiceStudioView.tsx       # Permanent voice lock inspector & live audition
        ├── GoalsMemoryView.tsx       # Goals, daily routine, contacts & dialogue memory
        ├── ProgressAnalyticsView.tsx # Weekly consistency chart, snooze trends & habits
        ├── SettingsView.tsx          # Printable QR generator, mobile checklist, cache mgmt
        ├── AlarmRingingOverlay.tsx   # Night-mode ringing UI + escalating Auntie snooze
        └── WakeUpChallengeModal.tsx  # Camera, Microphone, QR & Movement verification
```

---

## 3. Permanent Auntie Voice Identity Architecture

1. **Single Versioned Source of Truth**: Stored in `server/config/voiceConfig.ts` and persisted in `voice_configuration` (`config_version: "1.0.0"`).
2. **Strict Invariance**: Every speech request passes through `assertVoiceIdentityInvariant()`, ensuring:
   - Never switches speaker ID across moods (`caring`, `strict`, `funny`, `motivational`).
   - Never switches speaker ID or provider across languages (`ta-IN`, `en-IN`, `tanglish`, `hi-IN`).
   - Never silently falls back to another provider if the configured locked provider fails; returns an explicit error instead.
3. **Admin Authorization**: Modifying the active `voice_configuration` requires server-verified admin authentication (`ADMIN_VOICE_PASSCODE` or claimed first-run admin credential).
4. **Audio Caching**: Every generated `.wav` asset is keyed by `SHA-256(normalizedScript + languageCode + configVersion + speakerId)` and validated for a valid RIFF WAV header before storage and offline browser caching.

---

## 4. AI Model Selection

- **Dialogue Reasoning & Multimodal Vision**: `gemini-4-hydrogen` (`ThinkingLevel.HIGH`, strict JSON `responseSchema`, `zod` runtime validation, non-repetition memory window). Configurable via `GEMINI_REASONING_MODEL`.
- **Audio Transcription (Speak-Phrase Challenge)**: `gemini-3.5-transcribe`.
- **Text-to-Speech**:
  - When `VOICE_PROVIDER=sarvam` with `SARVAM_API_KEY`: **Sarvam AI `bulbul:v4-flash`** with locked speaker persona `ishita_enhi_companion`.
  - When `VOICE_PROVIDER=gemini-tts` (default with `GEMINI_API_KEY`): **Gemini `gemini-3.8-flash-tts`** with locked prebuilt voice `Kore` and permanent Indian Auntie Voice Design style specification.

---

## 5. Production Mobile Native Bridge Blueprint (Phase 3+ Roadmap)

For native Android & iOS deployment via Flutter (`lib/` + platform channels):
- **Android (Kotlin)**: `AlarmManager.setAlarmClock()` with `SCHEDULE_EXACT_ALARM`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK` foreground service playing cached local `.wav` files from app-private storage, `RECEIVE_BOOT_COMPLETED` receiver to reschedule alarms after reboot, and OEM battery optimization guidance (`ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`).
- **iOS (Swift)**: `UNUserNotificationCenter` time-sensitive alarm notifications + `AVAudioSession` playback category while foregrounded, and iOS 26+ `AlarmKit` integration where supported, clearly documenting iOS background execution constraints.
- **External Integrations**: Production Supabase PostgreSQL (`supabase/migrations/001_initial_schema.sql`), Cloudflare R2 presigned audio storage, and n8n webhook triggers for WhatsApp accountability alerts.

---

## 6. Commands to Run, Test & Build Android APK

```bash
# Install dependencies
npm install

# Run full-stack development server (Express + Vite on port 3000)
npm run dev

# Run Voice Consistency & Invariant Test Suite
npm test

# Type-check & lint
npm run lint

# Build production web + PWA bundle
npm run build

# Sync web assets into the Capacitor Android project
npm run apk:sync

# Build Android Debug APK (requires Java 21 + Android SDK)
# Optional: set VITE_API_BASE_URL=https://your-server-url before building
npm run apk:build
# Output APK: android/app/build/outputs/apk/debug/app-debug.apk
```

### Automated APK Build (Without Installing Android Studio)
Push this repository to GitHub and trigger the **Build Android APK** workflow (`.github/workflows/build-android-apk.yml`) to download `app-debug.apk` directly from GitHub Actions Artifacts.

