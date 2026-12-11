import type {
  AccountabilityContact,
  AlarmItem,
  AnalyticsSnapshot,
  ExtractedAlarmDraft,
  GeneratedDialogue,
  PersonalityMode,
  SupportedLanguage,
  UserGoal,
  UserPreferences,
  UserProfile,
  VoiceConfiguration,
  WakeupSession,
} from '../types/alarm';

// Auth Bearer token held strictly in memory (never in localStorage/sessionStorage).
let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  if (path.startsWith('/audio/')) return path;
  return API_BASE ? `${API_BASE}${path}` : path;
}

export class ApiUnreachableError extends Error {
  constructor(
    message = 'Server is unreachable right now. Continuing in on-device mode.'
  ) {
    super(message);
    this.name = 'ApiUnreachableError';
  }
}

export function isApiUnreachableError(err: unknown): boolean {
  return err instanceof ApiUnreachableError;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  let res: Response;
  try {
    res = await fetch(resolveApiUrl(path), { ...options, headers });
  } catch {
    throw new ApiUnreachableError();
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (!res.ok && res.status >= 500) {
      throw new ApiUnreachableError();
    }
    throw new ApiUnreachableError();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

const OFFLINE_AUDIO_CACHE = 'smart-alarm-offline-audio-v1';

function hasRiffWaveHeader(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 44 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45 // E
  );
}

/**
 * Fetches authenticated WAV audio and caches it in browser CacheStorage
 * so alarms can play offline without network connectivity.
 */
export async function fetchAndCacheAudioBlobUrl(
  audioUrl: string
): Promise<string> {
  const resolvedUrl = resolveApiUrl(audioUrl);
  const cacheKey = new URL(resolvedUrl, window.location.origin).toString();

  if ('caches' in window) {
    try {
      const cache = await caches.open(OFFLINE_AUDIO_CACHE);
      const cached = await cache.match(cacheKey);
      if (cached) {
        const buffer = await cached.arrayBuffer();
        if (hasRiffWaveHeader(new Uint8Array(buffer))) {
          const wavBlob = new Blob([buffer], { type: 'audio/wav' });
          return URL.createObjectURL(wavBlob);
        }
        await cache.delete(cacheKey);
      }
    } catch {
      // Fall through to network fetch
    }
  }

  const headers: Record<string, string> = {};
  if (memoryAuthToken && !audioUrl.startsWith('/audio/')) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }
  const res = await fetch(resolvedUrl, { headers });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(
      errJson.error || `Could not load Auntie voice audio (${res.status}).`
    );
  }

  const buffer = await res.arrayBuffer();
  if (!hasRiffWaveHeader(new Uint8Array(buffer))) {
    throw new Error('Received invalid audio payload from server.');
  }

  const wavBlob = new Blob([buffer], { type: 'audio/wav' });

  if ('caches' in window) {
    try {
      const cache = await caches.open(OFFLINE_AUDIO_CACHE);
      await cache.put(
        cacheKey,
        new Response(buffer, {
          status: 200,
          headers: { 'Content-Type': 'audio/wav' },
        })
      );
    } catch {
      // Cache quota exceeded or blocked; still play in-memory blob
    }
  }

  return URL.createObjectURL(wavBlob);
}

export async function clearOfflineBrowserAudioCache(): Promise<void> {
  if ('caches' in window) {
    await caches.delete(OFFLINE_AUDIO_CACHE);
  }
}

export const api = {
  register(payload: { email: string; password: string; fullName: string }) {
    return apiRequest<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  login(payload: { email: string; password: string }) {
    return apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  guestLogin(preferredLanguage?: 'tamil' | 'english') {
    return apiRequest<{ token: string; user: UserProfile }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ preferredLanguage }),
    });
  },
  demoLogin(fullName?: string) {
    return apiRequest<{ token: string; user: UserProfile }>('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ fullName }),
    });
  },
  getProfile() {
    return apiRequest<{
      user: UserProfile;
      preferences: UserPreferences | null;
    }>('/api/profile');
  },
  updateProfile(payload: Partial<UserPreferences> & {
    fullName?: string;
    onboardingCompleted?: boolean;
  }) {
    return apiRequest<{ user: UserProfile; preferences: UserPreferences }>(
      '/api/profile',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  },
  getGoals() {
    return apiRequest<{ goals: UserGoal[] }>('/api/goals');
  },
  createGoal(payload: {
    title: string;
    category: UserGoal['category'];
    targetFrequency: string;
    priority: number;
  }) {
    return apiRequest<{ goal: UserGoal }>('/api/goals', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  toggleGoal(id: string, isActive: boolean) {
    return apiRequest<{ goal: UserGoal }>(`/api/goals/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    });
  },
  deleteGoal(id: string) {
    return apiRequest<{ deleted: boolean }>(`/api/goals/${id}`, {
      method: 'DELETE',
    });
  },
  getAlarms() {
    return apiRequest<{ alarms: AlarmItem[] }>('/api/alarms');
  },
  extractCustomAlarm(payload: {
    prompt: string;
    preferredLanguage?: 'tamil' | 'english';
    personalityMode?: PersonalityMode;
    defaultTimeHhmm?: string;
  }) {
    return apiRequest<{ draft: ExtractedAlarmDraft }>('/api/alarms/extract', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  createAlarm(
    payload: Omit<
      AlarmItem,
      | 'id'
      | 'userId'
      | 'cachedDialogueId'
      | 'cachedAudioAssetId'
      | 'createdAt'
      | 'updatedAt'
    >
  ) {
    return apiRequest<{ alarm: AlarmItem }>('/api/alarms', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateAlarm(id: string, payload: Partial<AlarmItem>) {
    return apiRequest<{ alarm: AlarmItem }>(`/api/alarms/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteAlarm(id: string) {
    return apiRequest<{ deleted: boolean }>(`/api/alarms/${id}`, {
      method: 'DELETE',
    });
  },
  applyStarterRoutine() {
    return apiRequest<{ addedCount: number }>('/api/alarms/starter-routine', {
      method: 'POST',
    });
  },
  checkInRoutineBlock(id: string, dateKey: string) {
    return apiRequest<{ alarm: AlarmItem; completed: boolean }>(
      `/api/alarms/${id}/check-in`,
      {
        method: 'POST',
        body: JSON.stringify({ dateKey }),
      }
    );
  },
  prepareAlarmAudio(id: string, forceRegenerate = false) {
    return apiRequest<{
      dialogue: GeneratedDialogue;
      audioUrl: string | null;
      audioMode?: 'ai-wav' | 'device-tts';
      asset?: { id: string; byteSize: number } | null;
      cacheHit: boolean;
    }>(`/api/alarms/${id}/prepare-audio`, {
      method: 'POST',
      body: JSON.stringify({ forceRegenerate }),
    });
  },
  getVoiceConfig() {
    return apiRequest<{
      voiceConfig: VoiceConfiguration;
      reasoningModel: string;
      adminPasscodeConfigured: boolean;
      sarvamKeyConfigured: boolean;
    }>('/api/voice/config');
  },
  claimAdminPasscode(passcode: string) {
    return apiRequest<{ claimed: boolean }>('/api/voice/admin-claim', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
  },
  updateVoiceConfig(payload: {
    passcode: string;
    provider: 'sarvam' | 'gemini-tts';
    modelId: string;
    speakerId: string;
    pace: number;
    voicePersonaDescription: string;
  }) {
    return apiRequest<{ voiceConfig: VoiceConfiguration }>('/api/voice/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  previewVoice(payload: {
    language: SupportedLanguage;
    personalityMode: PersonalityMode;
    snoozeCount: number;
    customContext?: string;
    alarmLabel?: string;
    currentTimeLabel?: string;
    routineCategory?: AlarmItem['routineCategory'];
  }) {
    return apiRequest<{
      dialogue: GeneratedDialogue;
      audioUrl: string | null;
      audioMode?: 'ai-wav' | 'device-tts';
      cacheHit: boolean;
      voiceConfig: VoiceConfiguration;
    }>('/api/voice/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  startSession(alarmId: string | null) {
    return apiRequest<{ session: WakeupSession }>('/api/sessions/start', {
      method: 'POST',
      body: JSON.stringify({ alarmId }),
    });
  },
  snoozeSession(sessionId: string) {
    return apiRequest<{
      session: WakeupSession;
      dialogue: GeneratedDialogue;
      audioUrl: string | null;
      audioMode?: 'ai-wav' | 'device-tts';
      accountabilityAlertsQueued: number;
    }>(`/api/sessions/${sessionId}/snooze`, {
      method: 'POST',
    });
  },
  verifyPhotoChallenge(payload: {
    targetObject: string;
    imageBase64: string;
    mimeType: string;
  }) {
    return apiRequest<{
      verified: boolean;
      detectedObject: string;
      confidence: number;
      auntieFeedback: string;
    }>('/api/challenges/verify-photo', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  verifySpeechChallenge(payload: {
    expectedPhrase: string;
    audioBase64?: string;
    mimeType?: string;
    typedFallback?: string;
  }) {
    return apiRequest<{
      verified: boolean;
      transcript: string;
      similarityScore: number;
      auntieFeedback: string;
    }>('/api/challenges/verify-speech', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  completeChallenge(payload: {
    sessionId: string;
    challengeType: AlarmItem['challengeType'];
    targetSpec: string;
    passed: boolean;
    attempts: number;
    verificationSummary: string;
    emergencyDismissed?: boolean;
  }) {
    return apiRequest<{ session: WakeupSession }>('/api/challenges/complete', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getContacts() {
    return apiRequest<{ contacts: AccountabilityContact[] }>('/api/contacts');
  },
  createContact(payload: {
    contactName: string;
    relationship: string;
    phoneE164: string;
    notifyAfterSnoozes: number;
  }) {
    return apiRequest<{ contact: AccountabilityContact }>('/api/contacts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  deleteContact(id: string) {
    return apiRequest<{ deleted: boolean }>(`/api/contacts/${id}`, {
      method: 'DELETE',
    });
  },
  getAnalytics() {
    return apiRequest<AnalyticsSnapshot>('/api/analytics');
  },
  clearServerAudioCache() {
    return apiRequest<{ clearedCount: number }>('/api/audio/cache', {
      method: 'DELETE',
    });
  },
};
