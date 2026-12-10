import crypto from 'node:crypto';
import { AlarmRecord, dbStore, UserRecord } from '../db/store.ts';

const EPHEMERAL_SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface SessionPayload {
  userId: string;
  email: string;
  role: 'user' | 'admin';
  exp: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function signSessionToken(user: UserRecord): string {
  const payload: SessionPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', EPHEMERAL_SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', EPHEMERAL_SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (!parsed.userId || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createStarterRoutineAlarms(
  userId: string,
  fullName: string
): AlarmRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: crypto.randomUUID(),
      userId,
      label: 'Morning Wake-Up & Warm Water',
      timeHhmm: '06:30',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      isEnabled: true,
      snoozeLimit: 3,
      snoozeMinutes: 5,
      personalityMode: 'caring',
      language: 'tanglish',
      challengeType: 'speak_phrase',
      challengeTarget: 'I am awake and ready for my morning routine',
      customContext: `Wake ${fullName} gently for warm water, sunlight, and starting the morning fresh.`,
      routineCategory: 'wake_up',
      durationMinutes: 30,
      completedDates: [],
      cachedDialogueId: null,
      cachedAudioAssetId: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: crypto.randomUUID(),
      userId,
      label: 'Deep Focus & Study Block',
      timeHhmm: '09:00',
      daysOfWeek: [1, 2, 3, 4, 5],
      isEnabled: true,
      snoozeLimit: 1,
      snoozeMinutes: 5,
      personalityMode: 'motivational',
      language: 'english',
      challengeType: 'movement',
      challengeTarget: '15 morning steps',
      customContext: 'Remind them to sit down with water, silence social apps, and focus for 45 minutes.',
      routineCategory: 'focus_work',
      durationMinutes: 60,
      completedDates: [],
      cachedDialogueId: null,
      cachedAudioAssetId: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: crypto.randomUUID(),
      userId,
      label: 'Lunch & Hydration Check-In',
      timeHhmm: '13:00',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      isEnabled: true,
      snoozeLimit: 2,
      snoozeMinutes: 10,
      personalityMode: 'caring',
      language: 'tanglish',
      challengeType: 'photo_object',
      challengeTarget: 'Water bottle or lunch plate',
      customContext: 'Insist they step away from the screen, drink water, and eat lunch properly.',
      routineCategory: 'meals_water',
      durationMinutes: 45,
      completedDates: [],
      cachedDialogueId: null,
      cachedAudioAssetId: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: crypto.randomUUID(),
      userId,
      label: 'Evening Walk & Stretch',
      timeHhmm: '17:45',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      isEnabled: true,
      snoozeLimit: 2,
      snoozeMinutes: 5,
      personalityMode: 'strict',
      language: 'tanglish',
      challengeType: 'movement',
      challengeTarget: '15 brisk steps',
      customContext: 'Push them out the door for fresh evening air and movement.',
      routineCategory: 'fitness',
      durationMinutes: 40,
      completedDates: [],
      cachedDialogueId: null,
      cachedAudioAssetId: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: crypto.randomUUID(),
      userId,
      label: 'Night Wind-Down & Phone Off',
      timeHhmm: '22:30',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      isEnabled: true,
      snoozeLimit: 1,
      snoozeMinutes: 10,
      personalityMode: 'funny',
      language: 'english',
      challengeType: 'qr_scan',
      challengeTarget: 'MORNING-KITCHEN-QR',
      customContext: 'Tease them to stop scrolling reels and go to sleep on time.',
      routineCategory: 'wind_down',
      durationMinutes: 20,
      completedDates: [],
      cachedDialogueId: null,
      cachedAudioAssetId: null,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function seedStarterWorkspaceForUser(userId: string, fullName: string): void {
  const state = dbStore.getState();
  const now = new Date().toISOString();

  if (!state.userPreferences.some((p) => p.userId === userId)) {
    state.userPreferences.push({
      id: crypto.randomUUID(),
      userId,
      preferredLanguage: 'tanglish',
      defaultPersonalityMode: 'caring',
      dailyRoutineSummary: 'Wake up early for morning walk, filter coffee, and focused deep work before 9:00 AM.',
      wakeTargetTime: '06:30',
      sleepTargetTime: '22:30',
      consentAiMemory: true,
      consentVoiceRecording: true,
      updatedAt: now,
    });
  }

  if (!state.userGoals.some((g) => g.userId === userId)) {
    state.userGoals.push(
      {
        id: crypto.randomUUID(),
        userId,
        title: '30-minute brisk morning walk & stretch',
        category: 'health',
        targetFrequency: 'daily',
        priority: 1,
        isActive: true,
        streakDays: 4,
        createdAt: now,
      },
      {
        id: crypto.randomUUID(),
        userId,
        title: 'Finish 45 minutes of focused study before checking phone',
        category: 'study',
        targetFrequency: 'weekdays',
        priority: 2,
        isActive: true,
        streakDays: 2,
        createdAt: now,
      }
    );
  }

  if (!state.alarms.some((a) => a.userId === userId)) {
    state.alarms.push(...createStarterRoutineAlarms(userId, fullName));
  }

  if (!state.subscriptions.some((s) => s.userId === userId)) {
    state.subscriptions.push({
      id: crypto.randomUUID(),
      userId,
      planTier: 'standard',
      status: 'active',
      renewsAt: null,
    });
  }

  dbStore.save();
}

export function isAdminPasscodeConfigured(): boolean {
  const envPasscode = process.env.ADMIN_VOICE_PASSCODE?.trim();
  if (envPasscode) return true;
  return Boolean(dbStore.getState().adminPasscodeHash);
}

export function claimFirstAdminPasscode(passcode: string): void {
  const envPasscode = process.env.ADMIN_VOICE_PASSCODE?.trim();
  if (envPasscode) {
    throw new Error('Admin passcode is already managed via server environment.');
  }
  const state = dbStore.getState();
  if (state.adminPasscodeHash) {
    throw new Error('Admin passcode has already been claimed.');
  }
  state.adminPasscodeHash = hashPassword(passcode);
  dbStore.save();
}

export function verifyAdminPasscode(passcode: string): boolean {
  const envPasscode = process.env.ADMIN_VOICE_PASSCODE?.trim();
  if (envPasscode) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPasscode);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const storedHash = dbStore.getState().adminPasscodeHash;
  if (!storedHash) return false;
  return verifyPassword(passcode, storedHash);
}
