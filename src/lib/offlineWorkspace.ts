import type {
  AccountabilityContact,
  AlarmItem,
  AnalyticsSnapshot,
  ExtractedAlarmDraft,
  PersonalityMode,
  RoutineCategory,
  SupportedLanguage,
  UserGoal,
  UserPreferences,
  UserProfile,
} from '../types/alarm';

const WORKSPACE_STORAGE_KEY = 'smart-alarm-offline-workspace-v1';
const TAMIL_SCRIPT_REGEX = /[\u0B80-\u0BFF]/;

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

function scrubLegacyBundledAudio(alarm: AlarmItem): AlarmItem {
  const isLegacyBundled =
    alarm.cachedAudioAssetId === 'bundled-auntie' ||
    (typeof alarm.cachedAudioUrl === 'string' &&
      alarm.cachedAudioUrl.startsWith('/audio/'));
  if (!isLegacyBundled) {
    return alarm;
  }
  return {
    ...alarm,
    cachedAudioAssetId: null,
    cachedAudioUrl: null,
  };
}

export function loadOfflineWorkspace(): OfflineWorkspaceSnapshot | null {
  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineWorkspaceSnapshot;
    if (!parsed?.user?.id || !Array.isArray(parsed.alarms)) {
      return null;
    }
    const isGuest =
      Boolean(parsed.user.isGuest) || !parsed.user.fullName?.trim();
    return {
      ...parsed,
      user: {
        ...parsed.user,
        isGuest,
        fullName: isGuest ? '' : parsed.user.fullName.trim(),
      },
      alarms: parsed.alarms.map(scrubLegacyBundledAudio),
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
      alarms: patch.alarms.map(scrubLegacyBundledAudio),
      pendingCheckIns: existing?.pendingCheckIns || [],
      pendingCompletions: existing?.pendingCompletions || [],
      savedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearOfflineWorkspace(): void {
  try {
    window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function updateOfflineAlarms(
  updater: (alarms: AlarmItem[]) => AlarmItem[]
): void {
  const existing = loadOfflineWorkspace();
  if (!existing) return;
  try {
    existing.alarms = updater(existing.alarms).map(scrubLegacyBundledAudio);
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
  if (patch.fullName !== undefined && !existing.user.isGuest) {
    existing.user = { ...existing.user, fullName: patch.fullName.trim() };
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

function formatReadableTime(hhmm: string, language: SupportedLanguage): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const paddedM = String(m).padStart(2, '0');
  if (language === 'tamil') {
    const period =
      h < 12 ? 'காலை' : h < 16 ? 'மதியம்' : h < 20 ? 'மாலை' : 'இரவு';
    const hour12 = h % 12 || 12;
    return m === 0 ? `${period} ${hour12} மணி` : `${period} ${hour12}:${paddedM}`;
  }
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 || 12;
  return `${hour12}:${paddedM} ${suffix}`;
}

/**
 * Builds a tailored spoken cue strictly for the user's custom alarm message.
 * - Signed-in user (!isGuest && non-empty userName): mentions userName explicitly.
 * - Guest mode (isGuest or blank userName): mentions NO name and NO pet names.
 */
export function buildLocalCustomAlarmCue(params: {
  customMessage: string;
  timeHhmm: string;
  language: SupportedLanguage;
  personalityMode: PersonalityMode;
  userName?: string | null;
  isGuest?: boolean;
  snoozeCount?: number;
}): string {
  const cleanName =
    params.isGuest || !params.userName?.trim() ? '' : params.userName.trim();
  const message = params.customMessage.trim() || 'your scheduled reminder';
  const timeText = formatReadableTime(params.timeHhmm, params.language);
  const snoozes = params.snoozeCount || 0;
  const useTamil =
    params.language === 'tamil' || TAMIL_SCRIPT_REGEX.test(message);

  if (useTamil) {
    const prefix = cleanName ? `${cleanName}, ` : '';
    const snoozeNote =
      snoozes > 0 ? ` ஏற்கனவே ${snoozes} முறை தள்ளிப் போட்டாச்சு.` : '';
    if (params.personalityMode === 'strict') {
      return `${prefix}இப்போது ${timeText} ஆகிவிட்டது.${snoozeNote} தாமதிக்காமல் இப்போதே ${message}.`;
    }
    if (params.personalityMode === 'funny') {
      return `${prefix}${timeText} ஆச்சு, போனை பார்த்துட்டே இருக்காமல் ${message}.${snoozeNote}`;
    }
    if (params.personalityMode === 'motivational') {
      return `${prefix}இப்போது ${timeText}. உற்சாகமாக தொடங்குங்கள்: ${message}.${snoozeNote}`;
    }
    return `${prefix}இப்போது ${timeText} ஆகிவிட்டது. ${message} என்று நினைவூட்டுகிறேன்.${snoozeNote}`;
  }

  const prefix = cleanName ? `${cleanName}, ` : '';
  const snoozeNote =
    snoozes > 0
      ? ` You have already snoozed ${snoozes} ${snoozes === 1 ? 'time' : 'times'}.`
      : '';

  if (params.personalityMode === 'strict') {
    return `${prefix}it is ${timeText} now.${snoozeNote} Do not delay — ${message} right away.`;
  }
  if (params.personalityMode === 'funny') {
    return `${prefix}it is ${timeText}, clock is ticking — ${message} before you forget.${snoozeNote}`;
  }
  if (params.personalityMode === 'motivational') {
    return `${prefix}it is ${timeText}. Stay right on track and ${message}.${snoozeNote}`;
  }
  return `${prefix}it is ${timeText} now. Friendly reminder to ${message}.${snoozeNote}`;
}

function parseTimeFromPrompt(prompt: string, fallbackHhmm: string): string {
  const normalized = prompt.replace(/[–—]/g, ' ').trim();

  // Tamil period hints
  const isTamilMorning = /காலை|அதிகாலை/.test(normalized);
  const isTamilAfternoon = /மதியம்|பிற்பகல்/.test(normalized);
  const isTamilEvening = /மாலை/.test(normalized);
  const isTamilNight = /இரவு|ராத்திரி/.test(normalized);

  // Explicit AM/PM match (e.g. 7:15 AM, 7 am, 9.30pm)
  const ampmMatch = normalized.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (ampmMatch) {
    let hour = Number(ampmMatch[1]);
    const minute = Number(ampmMatch[2] || '0');
    const isPm = ampmMatch[3].toLowerCase().startsWith('p');
    if (hour >= 1 && hour <= 12 && minute >= 0 && minute <= 59) {
      if (isPm && hour < 12) hour += 12;
      if (!isPm && hour === 12) hour = 0;
      return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }
  }

  // Tamil மணிக்கு / HH:MM or plain number with period word
  const tamilTimeMatch = normalized.match(/(\d{1,2})(?:[:.](\d{2}))?\s*மணி/);
  const colonMatch = normalized.match(/\b(\d{1,2}):(\d{2})\b/);
  const match = tamilTimeMatch || colonMatch;
  if (match) {
    let hour = Number(match[1]);
    const minute = Number(match[2] || '0');
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      if ((isTamilAfternoon || isTamilEvening || isTamilNight) && hour >= 1 && hour < 12) {
        hour += 12;
      } else if (isTamilMorning && hour === 12) {
        hour = 0;
      } else if (!isTamilMorning && !colonMatch) {
        if (/\b(evening|afternoon|night|tonight)\b/i.test(normalized) && hour >= 1 && hour < 12) {
          hour += 12;
        }
      }
      return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }
  }

  return fallbackHhmm;
}

function parseDaysFromPrompt(prompt: string): number[] {
  const lower = prompt.toLowerCase();
  if (/\b(weekdays?|mon(?:day)?\s*(?:to|-)\s*fri(?:day)?)\b/.test(lower)) {
    return [1, 2, 3, 4, 5];
  }
  if (/\b(weekends?|sat(?:urday)?\s*(?:and|&)\s*sun(?:day)?)\b/.test(lower)) {
    return [0, 6];
  }
  const dayPatterns: Array<[number, RegExp]> = [
    [0, /\b(sun|sunday)\b|ஞாயிறு|ஞாயிற்றுக்கிழமை/i],
    [1, /\b(mon|monday)\b|திங்கள்|திங்கட்கிழமை/i],
    [2, /\b(tue|tues|tuesday)\b|செவ்வாய்|செவ்வாய்க்கிழமை/i],
    [3, /\b(wed|wednesday)\b|புதன்|புதன்கிழமை/i],
    [4, /\b(thu|thur|thurs|thursday)\b|வியாழன்|வியாழக்கிழமை/i],
    [5, /\b(fri|friday)\b|வெள்ளி|வெள்ளிக்கிழமை/i],
    [6, /\b(sat|saturday)\b|சனி|சனிக்கிழமை/i],
  ];
  const matched = dayPatterns
    .filter(([, re]) => re.test(prompt))
    .map(([day]) => day);
  return matched.length > 0 ? matched : [0, 1, 2, 3, 4, 5, 6];
}

function inferCategory(text: string): RoutineCategory {
  if (/tablet|medicine|pill|doctor|insulin|bp|vitamin|மருந்து|மாத்திரை|டாக்டர்/i.test(text)) {
    return 'medication';
  }
  if (/walk|run|gym|yoga|workout|exercise|stretch|நடை|உடற்பயிற்சி|யோகா/i.test(text)) {
    return 'fitness';
  }
  if (/water|drink|breakfast|lunch|dinner|eat|meal|food|coffee|tea|தண்ணீர்|சாப்பிட|உணவு|காலை உணவு|மதிய உணவு|இரவு உணவு/i.test(text)) {
    return 'meals_water';
  }
  if (/sleep|bed|night|wind down|charger|தூங்க|படுக்க/i.test(text)) {
    return 'wind_down';
  }
  if (/wake|morning|alarm|get up|எழுப்ப|எழுந்திருக்க/i.test(text)) {
    return 'wake_up';
  }
  return 'focus_work';
}

function extractTaskMessage(prompt: string, language: 'tamil' | 'english'): string {
  let cleaned = prompt
    .replace(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/gi, ' ')
    .replace(/(\d{1,2})(?:[:.](\d{2}))?\s*மணிக்கு?/g, ' ')
    .replace(/காலை|அதிகாலை|மதியம்|பிற்பகல்|மாலை|இரவு|ராத்திரி/g, ' ')
    .replace(/\b(every\s*day|daily|weekdays?|weekends?|tomorrow|tonight|this\s+(?:morning|afternoon|evening))\b/gi, ' ')
    .replace(/\b(set\s+(?:an?\s+)?alarm|remind\s+me|wake\s+me\s+up|alarm\s+for|please|at|on|for|to)\b/gi, (m) =>
      m.toLowerCase() === 'to' ? ' ' : ' '
    )
    .replace(/(அலாரம்|நினைவூட்டுங்கள்|நினைவூட்டு|வைக்கவும்|வை|போடு|சொல்லு|சொல்லுங்கள்)/g, ' ')
    .replace(/^[,\-.:;\s]+|[,\-.:;\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < 2) {
    cleaned = prompt.trim();
  }
  if (language === 'english' && cleaned.length > 0) {
    cleaned = cleaned.charAt(0).toLowerCase() + cleaned.slice(1);
  }
  return cleaned.slice(0, 260);
}

/**
 * Deterministic offline/APK alarm extractor supporting English and Tamil Unicode prompts.
 */
export function extractCustomAlarmLocally(input: {
  prompt: string;
  preferredLanguage?: 'tamil' | 'english';
  personalityMode?: PersonalityMode;
  userName: string | null;
  isGuest: boolean;
  defaultTimeHhmm?: string;
}): ExtractedAlarmDraft {
  const prompt = input.prompt.trim();
  const language: 'tamil' | 'english' = TAMIL_SCRIPT_REGEX.test(prompt)
    ? 'tamil'
    : input.preferredLanguage || 'english';
  const personalityMode: PersonalityMode = input.personalityMode || 'caring';
  const now = new Date(Date.now() + 5 * 60_000);
  const fallbackHhmm =
    input.defaultTimeHhmm ||
    `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const timeHhmm = parseTimeFromPrompt(prompt, fallbackHhmm);
  const daysOfWeek = parseDaysFromPrompt(prompt);
  const customMessage = extractTaskMessage(prompt, language);
  const routineCategory = inferCategory(prompt);
  const rawLabel =
    language === 'english'
      ? customMessage.charAt(0).toUpperCase() + customMessage.slice(1)
      : customMessage;
  const label = rawLabel.slice(0, 56).trim() || (language === 'tamil' ? 'தனிப்பயன் அலாரம்' : 'Custom Alarm');

  const spokenAlarmMessage = buildLocalCustomAlarmCue({
    customMessage,
    timeHhmm,
    language,
    personalityMode,
    userName: input.isGuest ? null : input.userName,
    isGuest: input.isGuest,
  });

  return {
    label,
    customMessage,
    timeHhmm,
    daysOfWeek,
    language,
    personalityMode,
    routineCategory,
    spokenAlarmMessage,
    extractedBy: 'local',
  };
}

export function createLocalWorkspaceSession(opts: {
  fullName: string;
  email?: string;
  isGuest?: boolean;
  onboardingCompleted?: boolean;
  language?: SupportedLanguage;
  personalityMode?: PersonalityMode;
}): OfflineWorkspaceSnapshot {
  const existing = loadOfflineWorkspace();
  const now = new Date().toISOString();
  const isGuest = Boolean(opts.isGuest) || !opts.fullName.trim();
  const cleanName = isGuest ? '' : opts.fullName.trim();
  const cleanEmail = isGuest
    ? 'guest.member@local.smartalarm'
    : (
        opts.email ||
        `${cleanName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user'}@local.smartalarm`
      ).trim();
  const language =
    opts.language || existing?.preferences?.preferredLanguage || 'english';
  const mode =
    opts.personalityMode ||
    existing?.preferences?.defaultPersonalityMode ||
    'caring';

  const sameIdentity =
    existing &&
    Boolean(existing.user.isGuest) === isGuest &&
    (isGuest || existing.user.email.toLowerCase() === cleanEmail.toLowerCase());

  const userId = sameIdentity ? existing.user.id : `local-user-${Date.now()}`;

  const user: UserProfile = {
    id: userId,
    email: cleanEmail,
    fullName: cleanName,
    isGuest,
    role: 'user',
    onboardingCompleted: opts.onboardingCompleted ?? true,
    createdAt: sameIdentity ? existing.user.createdAt : now,
  };

  const preferences: UserPreferences =
    sameIdentity && existing.preferences
      ? { ...existing.preferences, preferredLanguage: language, updatedAt: now }
      : {
          id: `local-pref-${Date.now()}`,
          userId,
          preferredLanguage: language,
          defaultPersonalityMode: mode,
          dailyRoutineSummary: '',
          wakeTargetTime: '06:30',
          sleepTargetTime: '22:30',
          consentAiMemory: !isGuest,
          consentVoiceRecording: true,
          updatedAt: now,
        };

  // Start clean with zero predefined alarms
  const alarms: AlarmItem[] = sameIdentity ? existing.alarms : [];
  const goals: UserGoal[] = sameIdentity ? existing.goals : [];
  const contacts: AccountabilityContact[] = sameIdentity ? existing.contacts : [];
  const analytics: AnalyticsSnapshot = (sameIdentity && existing.analytics) || {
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
    pendingCheckIns: sameIdentity ? existing.pendingCheckIns : [],
    pendingCompletions: sameIdentity ? existing.pendingCompletions : [],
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
      .replace(/[^a-z0-9\s\u0B80-\u0BFF]/g, ' ')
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
