import type {
  AccountabilityContact,
  AlarmItem,
  AnalyticsSnapshot,
  PersonalityMode,
  RoutineCategory,
  SupportedLanguage,
  UserGoal,
  UserPreferences,
  UserProfile,
} from '../types/alarm';

const WORKSPACE_STORAGE_KEY = 'smart-alarm-offline-workspace-v1';

export interface OfflineCheckInAction {
  alarmId: string;
  dateKey: string;
}

export interface OfflineChallengeCompletion {
  sessionId: string;
  challengeType: AlarmItem['challengeType'];
  targetSpec: string;
  passed: boolean;
  attempts: number;
  verificationSummary: string;
  emergencyDismissed?: boolean;
}

export interface OfflineWorkspaceSnapshot {
  user: UserProfile;
  preferences: UserPreferences | null;
  alarms: AlarmItem[];
  goals: UserGoal[];
  contacts: AccountabilityContact[];
  analytics: AnalyticsSnapshot | null;
  pendingCheckIns: OfflineCheckInAction[];
  pendingCompletions: OfflineChallengeCompletion[];
  savedAt: string;
}

export function getBundledAuntieAudioUrl(params: {
  routineCategory?: RoutineCategory;
  language?: SupportedLanguage;
  snoozeCount?: number;
}): string {
  if ((params.snoozeCount || 0) > 0) {
    return '/audio/auntie-snooze.wav';
  }
  if (params.language === 'tamil') {
    return '/audio/auntie-tamil.wav';
  }
  if (params.routineCategory === 'wake_up') {
    return '/audio/auntie-wake_up.wav';
  }
  if (params.routineCategory === 'fitness') {
    return '/audio/auntie-fitness.wav';
  }
  return '/audio/auntie-routine.wav';
}

export function loadOfflineWorkspace(): OfflineWorkspaceSnapshot | null {
  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineWorkspaceSnapshot;
    if (!parsed?.user?.id || !Array.isArray(parsed.alarms)) {
      return null;
    }
    return {
      ...parsed,
      alarms: parsed.alarms.map((a) => ({
        ...a,
        cachedAudioUrl:
          a.cachedAudioUrl ||
          getBundledAuntieAudioUrl({
            routineCategory: a.routineCategory,
            language: a.language,
          }),
        cachedAudioAssetId: a.cachedAudioAssetId || 'bundled-auntie',
      })),
      pendingCheckIns: Array.isArray(parsed.pendingCheckIns)
        ? parsed.pendingCheckIns
        : [],
      pendingCompletions: Array.isArray(parsed.pendingCompletions)
        ? parsed.pendingCompletions
        : [],
    };
  } catch {
    return null;
  }
}

export function saveOfflineWorkspace(
  patch: Omit<
    OfflineWorkspaceSnapshot,
    'pendingCheckIns' | 'pendingCompletions' | 'savedAt'
  >
): void {
  try {
    const existing = loadOfflineWorkspace();
    const next: OfflineWorkspaceSnapshot = {
      ...patch,
      pendingCheckIns: existing?.pendingCheckIns || [],
      pendingCompletions: existing?.pendingCompletions || [],
      savedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function updateOfflineAlarms(
  updater: (alarms: AlarmItem[]) => AlarmItem[]
): void {
  const existing = loadOfflineWorkspace();
  if (!existing) return;
  try {
    existing.alarms = updater(existing.alarms);
    existing.savedAt = new Date().toISOString();
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage quota errors
  }
}

export function updateOfflineGoals(
  updater: (goals: UserGoal[]) => UserGoal[]
): void {
  const existing = loadOfflineWorkspace();
  if (!existing) return;
  try {
    existing.goals = updater(existing.goals);
    existing.savedAt = new Date().toISOString();
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage quota errors
  }
}

export function updateOfflineContacts(
  updater: (contacts: AccountabilityContact[]) => AccountabilityContact[]
): void {
  const existing = loadOfflineWorkspace();
  if (!existing) return;
  try {
    existing.contacts = updater(existing.contacts);
    existing.savedAt = new Date().toISOString();
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage quota errors
  }
}

export function updateOfflineProfileAndPrefs(patch: {
  fullName?: string;
  onboardingCompleted?: boolean;
  preferredLanguage?: SupportedLanguage;
  defaultPersonalityMode?: PersonalityMode;
  dailyRoutineSummary?: string;
  wakeTargetTime?: string;
  sleepTargetTime?: string;
  consentAiMemory?: boolean;
  consentVoiceRecording?: boolean;
}): OfflineWorkspaceSnapshot | null {
  const existing = loadOfflineWorkspace();
  if (!existing) return null;
  const now = new Date().toISOString();
  if (patch.fullName !== undefined) {
    existing.user = { ...existing.user, fullName: patch.fullName };
  }
  if (patch.onboardingCompleted !== undefined) {
    existing.user = {
      ...existing.user,
      onboardingCompleted: patch.onboardingCompleted,
    };
  }
  if (existing.preferences) {
    existing.preferences = {
      ...existing.preferences,
      ...(patch.preferredLanguage !== undefined
        ? { preferredLanguage: patch.preferredLanguage }
        : {}),
      ...(patch.defaultPersonalityMode !== undefined
        ? { defaultPersonalityMode: patch.defaultPersonalityMode }
        : {}),
      ...(patch.dailyRoutineSummary !== undefined
        ? { dailyRoutineSummary: patch.dailyRoutineSummary }
        : {}),
      ...(patch.wakeTargetTime !== undefined
        ? { wakeTargetTime: patch.wakeTargetTime }
        : {}),
      ...(patch.sleepTargetTime !== undefined
        ? { sleepTargetTime: patch.sleepTargetTime }
        : {}),
      ...(patch.consentAiMemory !== undefined
        ? { consentAiMemory: patch.consentAiMemory }
        : {}),
      ...(patch.consentVoiceRecording !== undefined
        ? { consentVoiceRecording: patch.consentVoiceRecording }
        : {}),
      updatedAt: now,
    };
  }
  existing.savedAt = now;
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage quota errors
  }
  return existing;
}

export function buildLocalAuntieCue(params: {
  userName: string;
  label: string;
  timeHhmm: string;
  language: SupportedLanguage;
  personalityMode: PersonalityMode;
  routineCategory?: RoutineCategory;
  snoozeCount?: number;
}): string {
  const name = params.userName || 'kanna';
  const snoozeNote =
    (params.snoozeCount || 0) > 0
      ? ` Already ${params.snoozeCount} snooze aayiduchu!`
      : '';
  if (params.language === 'tamil') {
    return `${name}, மணி ${params.timeHhmm}! ${params.label} நேரம் வந்தாச்சு, சீக்கிரம் எழுந்து ஆரம்பிக்கலாம்.${snoozeNote}`;
  }
  if (params.language === 'hindi') {
    return `${name} beta, ${params.timeHhmm} baj gaye hain! ${params.label} ka time ho gaya hai, chalo shuru karo.${snoozeNote}`;
  }
  if (params.language === 'english') {
    return `${name}, it is ${params.timeHhmm} now! Time for ${params.label} — up and moving, no skipping your routine.${snoozeNote}`;
  }
  return `${name} kanna, ${params.timeHhmm} aayiduchu! ${params.label} time — phone-ah paathuttu udane start pannu.${snoozeNote}`;
}

export function createLocalStarterAlarms(
  userId: string,
  userName: string,
  language: SupportedLanguage,
  personalityMode: PersonalityMode
): AlarmItem[] {
  const now = new Date().toISOString();
  const templates: Array<{
    label: string;
    timeHhmm: string;
    routineCategory: RoutineCategory;
    durationMinutes: number;
    challengeType: AlarmItem['challengeType'];
    challengeTarget: string;
    customContext: string;
  }> = [
    {
      label: 'Morning Wake-Up & Warm Water',
      timeHhmm: '06:30',
      routineCategory: 'wake_up',
      durationMinutes: 30,
      challengeType: 'speak_phrase',
      challengeTarget: 'I am awake and ready for my routine',
      customContext: 'Drink warm water and step outside for sunlight.',
    },
    {
      label: 'Deep Focus & Study Block',
      timeHhmm: '09:00',
      routineCategory: 'focus_work',
      durationMinutes: 90,
      challengeType: 'qr_scan',
      challengeTarget: 'MORNING-KITCHEN-QR',
      customContext: 'Start top priority task before checking messages.',
    },
    {
      label: 'Lunch & Hydration Break',
      timeHhmm: '13:00',
      routineCategory: 'meals_water',
      durationMinutes: 45,
      challengeType: 'photo_object',
      challengeTarget: 'Water bottle or lunch plate',
      customContext: 'Step away from screen and eat on time.',
    },
    {
      label: 'Evening Walk & Stretch',
      timeHhmm: '17:45',
      routineCategory: 'fitness',
      durationMinutes: 40,
      challengeType: 'movement',
      challengeTarget: '15 morning steps',
      customContext: 'Fresh air walk without phone scrolling.',
    },
    {
      label: 'Dinner & Family Check-In',
      timeHhmm: '20:30',
      routineCategory: 'meals_water',
      durationMinutes: 45,
      challengeType: 'speak_phrase',
      challengeTarget: 'Dinner on time and evening calm',
      customContext: 'Light meal and wrap up work thoughts.',
    },
    {
      label: 'Night Wind-Down & Sleep Prep',
      timeHhmm: '22:30',
      routineCategory: 'wind_down',
      durationMinutes: 25,
      challengeType: 'qr_scan',
      challengeTarget: 'MORNING-KITCHEN-QR',
      customContext: 'Put phone on charger across the room for restful sleep.',
    },
  ];

  return templates.map((tpl, index) => ({
    id: `local-alarm-${Date.now()}-${index}`,
    userId,
    label: tpl.label,
    timeHhmm: tpl.timeHhmm,
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    isEnabled: true,
    snoozeLimit: 3,
    snoozeMinutes: 5,
    personalityMode,
    language,
    challengeType: tpl.challengeType,
    challengeTarget: tpl.challengeTarget,
    customContext: tpl.customContext,
    routineCategory: tpl.routineCategory,
    durationMinutes: tpl.durationMinutes,
    completedDates: [],
    cachedDialogueId: null,
    cachedAudioAssetId: 'bundled-auntie',
    cachedDialogueText: buildLocalAuntieCue({
      userName,
      label: tpl.label,
      timeHhmm: tpl.timeHhmm,
      language,
      personalityMode,
      routineCategory: tpl.routineCategory,
    }),
    cachedAudioUrl: getBundledAuntieAudioUrl({
      routineCategory: tpl.routineCategory,
      language,
    }),
    createdAt: now,
    updatedAt: now,
  }));
}

export function createLocalWorkspaceSession(opts: {
  fullName: string;
  email?: string;
  onboardingCompleted?: boolean;
  language?: SupportedLanguage;
  personalityMode?: PersonalityMode;
}): OfflineWorkspaceSnapshot {
  const existing = loadOfflineWorkspace();
  const now = new Date().toISOString();
  const cleanName = opts.fullName.trim() || 'Karthik';
  const cleanEmail = (opts.email || `${cleanName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user'}@local.smartalarm`).trim();
  const language = opts.language || existing?.preferences?.preferredLanguage || 'tanglish';
  const mode = opts.personalityMode || existing?.preferences?.defaultPersonalityMode || 'caring';
  const userId = existing?.user?.id || `local-user-${Date.now()}`;

  const user: UserProfile = {
    id: userId,
    email: cleanEmail,
    fullName: cleanName,
    role: 'user',
    onboardingCompleted: opts.onboardingCompleted ?? true,
    createdAt: existing?.user?.createdAt || now,
  };

  const preferences: UserPreferences = existing?.preferences || {
    id: `local-pref-${Date.now()}`,
    userId,
    preferredLanguage: language,
    defaultPersonalityMode: mode,
    dailyRoutineSummary:
      'Early morning walk, warm filter coffee, and focused work before 9:00 AM.',
    wakeTargetTime: '06:30',
    sleepTargetTime: '22:30',
    consentAiMemory: true,
    consentVoiceRecording: true,
    updatedAt: now,
  };

  const alarms =
    existing?.alarms && existing.alarms.length > 0
      ? existing.alarms
      : createLocalStarterAlarms(userId, cleanName, language, mode);

  const goals: UserGoal[] =
    existing?.goals && existing.goals.length > 0
      ? existing.goals
      : [
          {
            id: `local-goal-${Date.now()}`,
            userId,
            title: 'Complete 30 minutes of morning exercise',
            category: 'health',
            targetFrequency: 'daily',
            priority: 1,
            isActive: true,
            streakDays: 1,
            createdAt: now,
          },
        ];

  const contacts = existing?.contacts || [];
  const analytics: AnalyticsSnapshot = existing?.analytics || {
    summary: {
      totalSessions: 0,
      completedSessions: 0,
      totalSnoozes: 0,
      cachedAudioFiles: 0,
      cachedAudioBytes: 0,
    },
    sessions: [],
    snoozes: [],
    challengeResults: [],
    dialogues: [],
    notifications: [],
  };

  const snapshot: OfflineWorkspaceSnapshot = {
    user,
    preferences,
    alarms,
    goals,
    contacts,
    analytics,
    pendingCheckIns: existing?.pendingCheckIns || [],
    pendingCompletions: existing?.pendingCompletions || [],
    savedAt: now,
  };

  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }

  return snapshot;
}

export function queueOfflineCheckIn(alarmId: string, dateKey: string): void {
  const existing = loadOfflineWorkspace();
  if (!existing) return;
  try {
    existing.pendingCheckIns.push({ alarmId, dateKey });
    existing.savedAt = new Date().toISOString();
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage errors
  }
}

export function queueOfflineCompletion(
  item: OfflineChallengeCompletion
): void {
  const existing = loadOfflineWorkspace();
  if (!existing) return;
  try {
    existing.pendingCompletions.push(item);
    existing.savedAt = new Date().toISOString();
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage errors
  }
}

export function clearQueuedOfflineActions(): void {
  const existing = loadOfflineWorkspace();
  if (!existing) return;
  try {
    existing.pendingCheckIns = [];
    existing.pendingCompletions = [];
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage errors
  }
}

export function computeLocalPhraseOverlap(
  expected: string,
  actual: string
): number {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
  const expTokens = norm(expected);
  const actTokens = new Set(norm(actual));
  if (expTokens.length === 0) return 1;
  let hits = 0;
  for (const t of expTokens) {
    if (actTokens.has(t)) hits++;
  }
  return hits / expTokens.length;
}
