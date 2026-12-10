import type {
  AccountabilityContact,
  AlarmItem,
  AnalyticsSnapshot,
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
