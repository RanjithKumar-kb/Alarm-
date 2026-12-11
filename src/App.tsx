import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  Moon,
  Plus,
  Settings,
  Sun,
  Target,
  Volume2,
} from 'lucide-react';
import {
  api,
  fetchAndCacheAudioBlobUrl,
  getAuthToken,
  isApiUnreachableError,
  setAuthToken,
} from './lib/api';
import {
  buildLocalCustomAlarmCue,
  clearQueuedOfflineActions,
  extractCustomAlarmLocally,
  loadOfflineWorkspace,
  queueOfflineCheckIn,
  saveOfflineWorkspace,
  updateOfflineAlarms,
  updateOfflineContacts,
  updateOfflineGoals,
  updateOfflineProfileAndPrefs,
} from './lib/offlineWorkspace';
import { unlockAudioEngine } from './lib/soundEngine';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallUI';
import type {
  AccountabilityContact,
  AlarmItem,
  AnalyticsSnapshot,
  ExtractedAlarmDraft,
  PersonalityMode,
  UserGoal,
  UserPreferences,
  UserProfile,
  WakeupSession,
} from './types/alarm';
import { WelcomeAuthScreen } from './components/WelcomeAuthScreen';
import { AlarmDashboard } from './components/AlarmDashboard';
import { AlarmEditorModal } from './components/AlarmEditorModal';
import { VoiceStudioView } from './components/VoiceStudioView';
import { GoalsMemoryView } from './components/GoalsMemoryView';
import { ProgressAnalyticsView } from './components/ProgressAnalyticsView';
import { SettingsView } from './components/SettingsView';
import { AlarmRingingOverlay } from './components/AlarmRingingOverlay';
import { WakeUpChallengeModal } from './components/WakeUpChallengeModal';

type TabKey = 'alarms' | 'voice' | 'goals' | 'progress' | 'settings';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [alarms, setAlarms] = useState<AlarmItem[]>([]);
  const [goals, setGoals] = useState<UserGoal[]>([]);
  const [contacts, setContacts] = useState<AccountabilityContact[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSnapshot | null>(null);

  const [activeTab, setActiveTab] = useState<TabKey>('alarms');
  const [darkMode, setDarkMode] = useState(false);

  // Modals / Overlays
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingAlarm, setEditingAlarm] = useState<AlarmItem | null>(null);
  const [preparingId, setPreparingId] = useState<string | null>(null);

  const [ringingState, setRingingState] = useState<{
    alarm: AlarmItem;
    session: WakeupSession;
    inChallenge: boolean;
  } | null>(null);

  const [pendingSnooze, setPendingSnooze] = useState<{
    alarm: AlarmItem;
    ringAtMs: number;
    snoozeCount: number;
  } | null>(null);

  const [toastError, setToastError] = useState('');
  const lastTriggeredMinuteRef = useRef<string>('');
  const prewarmedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  // Unlock shared Web Audio context on mobile & desktop user gestures so alarms sound immediately
  useEffect(() => {
    const unlock = () => {
      void unlockAudioEngine();
    };
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('click', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const loadWorkspace = useCallback(async () => {
    // Flush any offline actions queued while disconnected before fetching fresh state
    const snapshot = loadOfflineWorkspace();
    if (snapshot && getAuthToken()) {
      for (const checkIn of snapshot.pendingCheckIns) {
        try {
          await api.checkInRoutineBlock(checkIn.alarmId, checkIn.dateKey);
        } catch {
          // Continue best-effort sync
        }
      }
      for (const completion of snapshot.pendingCompletions) {
        try {
          await api.completeChallenge(completion);
        } catch {
          // Continue best-effort sync
        }
      }
      if (
        snapshot.pendingCheckIns.length > 0 ||
        snapshot.pendingCompletions.length > 0
      ) {
        clearQueuedOfflineActions();
      }
    }

    const [profileRes, alarmsRes, goalsRes, contactsRes, analyticsRes] =
      await Promise.all([
        api.getProfile(),
        api.getAlarms(),
        api.getGoals(),
        api.getContacts(),
        api.getAnalytics(),
      ]);
    setUser(profileRes.user);
    setPreferences(profileRes.preferences);
    setAlarms(alarmsRes.alarms);
    setGoals(goalsRes.goals);
    setContacts(contactsRes.contacts);
    setAnalytics(analyticsRes);

    saveOfflineWorkspace({
      user: profileRes.user,
      preferences: profileRes.preferences,
      alarms: alarmsRes.alarms,
      goals: goalsRes.goals,
      contacts: contactsRes.contacts,
      analytics: analyticsRes,
    });
  }, []);

  const resumeOfflineWorkspace = useCallback(() => {
    const saved = loadOfflineWorkspace();
    if (!saved) return false;
    setEditorOpen(false);
    setRingingState(null);
    setActiveTab('alarms');
    setUser(saved.user);
    setPreferences(saved.preferences);
    setAlarms(saved.alarms);
    setGoals(saved.goals);
    setContacts(saved.contacts);
    setAnalytics(saved.analytics);
    return true;
  }, []);

  // Auto-open saved routine when launching installed app offline
  useEffect(() => {
    if (!user && typeof navigator !== 'undefined' && !navigator.onLine) {
      resumeOfflineWorkspace();
    }
  }, [user, resumeOfflineWorkspace]);

  // Sync queued offline actions when network returns
  useEffect(() => {
    const onBackOnline = () => {
      if (user && getAuthToken()) {
        void loadWorkspace().catch(() => {});
      }
    };
    window.addEventListener('online', onBackOnline);
    return () => window.removeEventListener('online', onBackOnline);
  }, [user, loadWorkspace]);

  // Quietly pre-warm the next uncached enabled routine block so it sounds instantly at phone time
  useEffect(() => {
    if (!user || alarms.length === 0) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (!getAuthToken()) return;
    const uncached = alarms.find(
      (a) =>
        a.isEnabled &&
        !a.cachedAudioAssetId &&
        !prewarmedIdsRef.current.has(a.id)
    );
    if (!uncached) return;

    prewarmedIdsRef.current.add(uncached.id);
    let cancelled = false;
    (async () => {
      try {
        const res = await api.prepareAlarmAudio(uncached.id, false);
        if (cancelled) return;
        if (res.audioUrl && res.audioUrl.startsWith('/api/audio/')) {
          const blobUrl = await fetchAndCacheAudioBlobUrl(res.audioUrl);
          URL.revokeObjectURL(blobUrl);
        }
        setAlarms((prev) =>
          prev.map((a) =>
            a.id === uncached.id
              ? {
                  ...a,
                  spokenScript: res.dialogue.spokenScript,
                  cachedDialogueId: res.dialogue.id,
                  cachedDialogueText: res.dialogue.dialogueText,
                  cachedAudioAssetId: res.asset?.id ?? null,
                  cachedAudioUrl: res.audioUrl,
                }
              : a
          )
        );
      } catch {
        // Non-blocking background warm-up; Ring overlay can synthesize on demand
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, alarms]);

  const handleAuthenticated = async (loggedInUser: UserProfile) => {
    void unlockAudioEngine();
    setEditorOpen(false);
    setRingingState(null);
    setActiveTab('alarms');
    setUser(loggedInUser);
    try {
      await loadWorkspace();
    } catch (err) {
      setToastError(
        err instanceof Error
          ? err.message
          : 'Loaded your account, but could not refresh routine data.'
      );
    }
  };

  const triggerAlarm = useCallback(
    async (alarm: AlarmItem) => {
      void unlockAudioEngine();
      setPendingSnooze(null);

      const startOfflineSession = () => {
        const now = new Date().toISOString();
        setRingingState({
          alarm,
          session: {
            id: `offline-${Date.now()}`,
            userId: alarm.userId,
            alarmId: alarm.id,
            scheduledFor: now,
            startedAt: now,
            completedAt: null,
            snoozeCount: 0,
            finalStatus: 'ringing',
          },
          inChallenge: false,
        });
      };

      if (typeof navigator !== 'undefined' && (!navigator.onLine || !getAuthToken())) {
        startOfflineSession();
        return;
      }

      try {
        const res = await api.startSession(alarm.id);
        setRingingState({
          alarm,
          session: res.session,
          inChallenge: false,
        });
      } catch {
        // Always ring locally even if network dropped
        startOfflineSession();
      }
    },
    []
  );

  // Real-time 1-second actual phone clock & snooze watcher
  useEffect(() => {
    if (!user || ringingState) return;
    const interval = setInterval(() => {
      const now = new Date();

      if (pendingSnooze && now.getTime() >= pendingSnooze.ringAtMs) {
        const dueAlarm = pendingSnooze.alarm;
        setPendingSnooze(null);
        triggerAlarm(dueAlarm);
        return;
      }

      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const hhmm = `${hh}:${mm}`;
      const dayIdx = now.getDay();
      const minuteKey = `${now.toDateString()}-${hhmm}`;

      if (lastTriggeredMinuteRef.current === minuteKey) return;

      const match = alarms.find(
        (a) =>
          a.isEnabled && a.timeHhmm === hhmm && a.daysOfWeek.includes(dayIdx)
      );
      if (match) {
        lastTriggeredMinuteRef.current = minuteKey;
        triggerAlarm(match);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [user, alarms, ringingState, pendingSnooze, triggerAlarm]);

  const isLocalSession = () =>
    !getAuthToken() || (typeof navigator !== 'undefined' && !navigator.onLine);

  const handleExtractAlarm = async (payload: {
    prompt: string;
    preferredLanguage: 'tamil' | 'english';
    personalityMode: PersonalityMode;
  }): Promise<ExtractedAlarmDraft> => {
    const isGuest = Boolean(user?.isGuest) || !user?.fullName?.trim();
    const nowPlus = new Date(Date.now() + 5 * 60_000);
    const defaultTimeHhmm = `${String(nowPlus.getHours()).padStart(2, '0')}:${String(
      nowPlus.getMinutes()
    ).padStart(2, '0')}`;

    const runLocal = () =>
      extractCustomAlarmLocally({
        prompt: payload.prompt,
        preferredLanguage: payload.preferredLanguage,
        personalityMode: payload.personalityMode,
        userName: isGuest ? null : user?.fullName?.trim() || null,
        isGuest,
        defaultTimeHhmm,
      });

    if (isLocalSession()) {
      return runLocal();
    }

    try {
      const res = await api.extractCustomAlarm({
        ...payload,
        defaultTimeHhmm,
      });
      return res.draft;
    } catch (err) {
      if (isApiUnreachableError(err)) {
        return runLocal();
      }
      return runLocal();
    }
  };

  const handleCreateFromDraft = async (draft: ExtractedAlarmDraft) => {
    void unlockAudioEngine();
    const alarmPayload = {
      label: draft.label.trim() || draft.customMessage.slice(0, 56),
      timeHhmm: draft.timeHhmm,
      daysOfWeek: draft.daysOfWeek.length > 0 ? draft.daysOfWeek : [0, 1, 2, 3, 4, 5, 6],
      isEnabled: true,
      snoozeLimit: 3,
      snoozeMinutes: 5,
      personalityMode: draft.personalityMode,
      language: draft.language,
      challengeType: 'speak_phrase' as const,
      challengeTarget:
        draft.language === 'tamil'
          ? 'நான் விழித்துவிட்டேன்'
          : 'I am awake and ready',
      customContext: draft.customMessage.trim(),
      spokenScript: draft.spokenAlarmMessage.trim(),
      routineCategory: draft.routineCategory,
      durationMinutes: 15,
      completedDates: [] as string[],
    };

    const insertLocally = () => {
      const now = new Date().toISOString();
      const created: AlarmItem = {
        id: `local-alarm-${Date.now()}`,
        userId: user?.id || 'local-user',
        ...alarmPayload,
        cachedDialogueId: null,
        cachedAudioAssetId: null,
        cachedDialogueText: alarmPayload.spokenScript,
        cachedAudioUrl: null,
        createdAt: now,
        updatedAt: now,
      };
      setAlarms((prev) => [...prev, created]);
      updateOfflineAlarms((prev) => [...prev, created]);
    };

    if (isLocalSession()) {
      insertLocally();
      return;
    }

    try {
      const createdRes = await api.createAlarm(alarmPayload);
      const createdId = createdRes.alarm.id;
      prewarmedIdsRef.current.add(createdId);
      setAlarms((prev) => [...prev, createdRes.alarm]);
      setPreparingId(createdId);
      try {
        const prepared = await api.prepareAlarmAudio(createdId, false);
        if (prepared.audioUrl && prepared.audioUrl.startsWith('/api/audio/')) {
          const blobUrl = await fetchAndCacheAudioBlobUrl(prepared.audioUrl);
          URL.revokeObjectURL(blobUrl);
        }
      } catch {
        // Keeps the extracted spokenScript ready for on-device speech playback
      } finally {
        setPreparingId(null);
      }
      await loadWorkspace();
    } catch (err) {
      if (isApiUnreachableError(err)) {
        insertLocally();
        return;
      }
      throw err;
    }
  };

  const handleSaveAlarm = async (
    payload: Omit<
      AlarmItem,
      | 'id'
      | 'userId'
      | 'cachedDialogueId'
      | 'cachedAudioAssetId'
      | 'createdAt'
      | 'updatedAt'
    >,
    existingId?: string
  ) => {
    const isGuest = Boolean(user?.isGuest) || !user?.fullName?.trim();
    const saveLocally = () => {
      const now = new Date().toISOString();
      const cue =
        payload.spokenScript?.trim() ||
        buildLocalCustomAlarmCue({
          customMessage: payload.customContext || payload.label,
          timeHhmm: payload.timeHhmm,
          language: payload.language,
          personalityMode: payload.personalityMode,
          userName: isGuest ? null : user?.fullName?.trim() || null,
          isGuest,
        });
      if (existingId) {
        const applyUpdate = (list: AlarmItem[]) =>
          list.map((a) =>
            a.id === existingId
              ? {
                  ...a,
                  ...payload,
                  spokenScript: cue,
                  cachedDialogueId: null,
                  cachedDialogueText: cue,
                  cachedAudioAssetId: null,
                  cachedAudioUrl: null,
                  updatedAt: now,
                }
              : a
          );
        setAlarms(applyUpdate);
        updateOfflineAlarms(applyUpdate);
      } else {
        const created: AlarmItem = {
          id: `local-alarm-${Date.now()}`,
          userId: user?.id || 'local-user',
          ...payload,
          spokenScript: cue,
          cachedDialogueId: null,
          cachedAudioAssetId: null,
          cachedDialogueText: cue,
          cachedAudioUrl: null,
          createdAt: now,
          updatedAt: now,
        };
        const applyInsert = (list: AlarmItem[]) => [...list, created];
        setAlarms(applyInsert);
        updateOfflineAlarms(applyInsert);
      }
    };

    if (isLocalSession()) {
      saveLocally();
      return;
    }

    try {
      let targetId = existingId;
      if (existingId) {
        await api.updateAlarm(existingId, payload);
      } else {
        const res = await api.createAlarm(payload);
        targetId = res.alarm.id;
      }
      if (targetId) {
        prewarmedIdsRef.current.add(targetId);
        try {
          const prepared = await api.prepareAlarmAudio(targetId, false);
          if (prepared.audioUrl && prepared.audioUrl.startsWith('/api/audio/')) {
            const blobUrl = await fetchAndCacheAudioBlobUrl(prepared.audioUrl);
            URL.revokeObjectURL(blobUrl);
          }
        } catch {
          // Alarm saves even if TTS is temporarily unavailable
        }
      }
      await loadWorkspace();
    } catch (err) {
      if (isApiUnreachableError(err)) {
        saveLocally();
        return;
      }
      throw err;
    }
  };

  const handleToggleAlarm = async (alarm: AlarmItem) => {
    const nextEnabled = !alarm.isEnabled;
    setAlarms((prev) =>
      prev.map((a) =>
        a.id === alarm.id ? { ...a, isEnabled: nextEnabled } : a
      )
    );
    updateOfflineAlarms((prev) =>
      prev.map((a) =>
        a.id === alarm.id ? { ...a, isEnabled: nextEnabled } : a
      )
    );
    if (isLocalSession()) return;
    try {
      await api.updateAlarm(alarm.id, { isEnabled: nextEnabled });
    } catch (err) {
      if (isApiUnreachableError(err)) return;
      setToastError(
        err instanceof Error ? err.message : 'Unable to update routine block.'
      );
    }
  };

  const handleDeleteAlarm = async (id: string) => {
    if (isLocalSession()) {
      setAlarms((prev) => prev.filter((a) => a.id !== id));
      updateOfflineAlarms((prev) => prev.filter((a) => a.id !== id));
      return;
    }
    try {
      await api.deleteAlarm(id);
      setAlarms((prev) => prev.filter((a) => a.id !== id));
      updateOfflineAlarms((prev) => prev.filter((a) => a.id !== id));
    } catch (err) {
      if (isApiUnreachableError(err)) {
        setAlarms((prev) => prev.filter((a) => a.id !== id));
        updateOfflineAlarms((prev) => prev.filter((a) => a.id !== id));
        return;
      }
      setToastError(
        err instanceof Error ? err.message : 'Unable to delete routine block.'
      );
    }
  };

  const handlePrepareAudio = async (alarm: AlarmItem) => {
    void unlockAudioEngine();
    const isGuest = Boolean(user?.isGuest) || !user?.fullName?.trim();
    if (isLocalSession()) {
      const cue = buildLocalCustomAlarmCue({
        customMessage: alarm.customContext || alarm.label,
        timeHhmm: alarm.timeHhmm,
        language: alarm.language,
        personalityMode: alarm.personalityMode,
        userName: isGuest ? null : user?.fullName?.trim() || null,
        isGuest,
      });
      const updateList = (prev: AlarmItem[]) =>
        prev.map((a) =>
          a.id === alarm.id
            ? {
                ...a,
                spokenScript: cue,
                cachedDialogueText: cue,
                cachedAudioUrl: null,
                cachedAudioAssetId: null,
              }
            : a
        );
      setAlarms(updateList);
      updateOfflineAlarms(updateList);
      return;
    }
    setPreparingId(alarm.id);
    setToastError('');
    try {
      const prepared = await api.prepareAlarmAudio(alarm.id, true);
      if (prepared.audioUrl && prepared.audioUrl.startsWith('/api/audio/')) {
        const blobUrl = await fetchAndCacheAudioBlobUrl(prepared.audioUrl);
        URL.revokeObjectURL(blobUrl);
      }
      await loadWorkspace();
    } catch (err) {
      setToastError(
        err instanceof Error ? err.message : 'Could not refresh alarm audio.'
      );
    } finally {
      setPreparingId(null);
    }
  };

  const handleCacheAllOffline = async (): Promise<number> => {
    if (isLocalSession()) {
      throw new Error('Connect online once to download AI WAV voice clips.');
    }
    let cachedCount = 0;
    for (const alarm of alarms) {
      const prepared = await api.prepareAlarmAudio(alarm.id, false);
      if (prepared.audioUrl && prepared.audioUrl.startsWith('/api/audio/')) {
        const blobUrl = await fetchAndCacheAudioBlobUrl(prepared.audioUrl);
        URL.revokeObjectURL(blobUrl);
        cachedCount += 1;
      }
    }
    await loadWorkspace();
    return cachedCount;
  };

  const handleCheckInAlarm = async (alarm: AlarmItem, dateKey: string) => {
    const existing = alarm.completedDates || [];
    const optimistic = existing.includes(dateKey)
      ? existing.filter((d) => d !== dateKey)
      : [...existing.slice(-29), dateKey];

    setAlarms((prev) =>
      prev.map((a) =>
        a.id === alarm.id ? { ...a, completedDates: optimistic } : a
      )
    );
    updateOfflineAlarms((prev) =>
      prev.map((a) =>
        a.id === alarm.id ? { ...a, completedDates: optimistic } : a
      )
    );

    if (isLocalSession()) {
      queueOfflineCheckIn(alarm.id, dateKey);
      return;
    }

    try {
      const res = await api.checkInRoutineBlock(alarm.id, dateKey);
      setAlarms((prev) =>
        prev.map((a) =>
          a.id === alarm.id
            ? { ...a, completedDates: res.alarm.completedDates }
            : a
        )
      );
    } catch {
      queueOfflineCheckIn(alarm.id, dateKey);
    }
  };

  const handleSignOut = () => {
    setAuthToken(null);
    setUser(null);
    setAlarms([]);
    setGoals([]);
    setAnalytics(null);
    setPendingSnooze(null);
  };

  if (!user) {
    return (
      <>
        <WelcomeAuthScreen
          onAuthenticated={handleAuthenticated}
          onResumeOffline={resumeOfflineWorkspace}
        />
        <OfflineIndicator />
      </>
    );
  }

  const NAV_ITEMS: Array<{
    key: TabKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'alarms', label: 'Routine', icon: Bell },
    { key: 'voice', label: 'Voice', icon: Volume2 },
    { key: 'goals', label: 'Goals', icon: Target },
    { key: 'progress', label: 'Progress', icon: BarChart3 },
    { key: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-[100dvh] overflow-x-clip bg-[#F6F7F9] dark:bg-[#0B101B] text-slate-900 dark:text-slate-100 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-10">
      {/* Three-Zone Desktop & Mobile Top Header */}
      <header className="sticky top-0 z-30 h-14 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-6xl mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Single-element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('alarms')}
            className="font-display text-base sm:text-lg font-semibold tracking-tight whitespace-nowrap shrink-0 text-left"
          >
            Smart Alarm
          </button>

          {/* Zone 2: 5 clean single-line navigation links */}
          <nav
            aria-label="Primary Navigation"
            className="hidden md:flex items-center gap-6"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`min-h-[44px] text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    active
                      ? 'border-[#D97706] text-slate-900 dark:text-white'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary action + optional install prompt */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              aria-label="Toggle night theme"
              onClick={onToggleDarkModeForHeader()}
              className="md:hidden min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300"
            >
              {darkMode ? (
                <Sun className="w-5 h-5" />
              ) : (
                <Moon className="w-5 h-5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingAlarm(null);
                setEditorOpen(true);
              }}
              className="min-h-[40px] px-3 sm:px-4 py-2 rounded-xl bg-[#1E3A5F] hover:bg-[#162C49] text-white text-xs sm:text-sm font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>New Alarm</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {toastError && (
          <div
            role="alert"
            className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-4"
          >
            <span>{toastError}</span>
            <button
              type="button"
              onClick={() => setToastError('')}
              className="text-xs font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'alarms' && (
          <AlarmDashboard
            user={user}
            alarms={alarms}
            defaultLanguage={
              preferences?.preferredLanguage === 'tamil' ? 'tamil' : 'english'
            }
            defaultMode={preferences?.defaultPersonalityMode || 'caring'}
            preparingId={preparingId}
            pendingSnooze={pendingSnooze}
            onCancelSnooze={() => setPendingSnooze(null)}
            onToggleAlarm={handleToggleAlarm}
            onCheckInAlarm={handleCheckInAlarm}
            onExtractAlarm={handleExtractAlarm}
            onCreateFromDraft={handleCreateFromDraft}
            onEditAlarm={(alarm) => {
              setEditingAlarm(alarm);
              setEditorOpen(true);
            }}
            onDeleteAlarm={handleDeleteAlarm}
            onNewAlarm={() => {
              setEditingAlarm(null);
              setEditorOpen(true);
            }}
            onPrepareAudio={handlePrepareAudio}
            onRingNow={triggerAlarm}
            onSignInPrompt={handleSignOut}
          />
        )}

        {activeTab === 'voice' && <VoiceStudioView user={user} />}

        {activeTab === 'goals' && (
          <GoalsMemoryView
            goals={goals}
            preferences={preferences}
            contacts={contacts}
            recentDialogues={analytics?.dialogues || []}
            onCreateGoal={async (payload) => {
              const createLocally = () => {
                const goal: UserGoal = {
                  id: `local-goal-${Date.now()}`,
                  userId: user.id,
                  ...payload,
                  isActive: true,
                  streakDays: 0,
                  createdAt: new Date().toISOString(),
                };
                setGoals((prev) => [...prev, goal]);
                updateOfflineGoals((prev) => [...prev, goal]);
              };
              if (isLocalSession()) {
                createLocally();
                return;
              }
              try {
                await api.createGoal(payload);
                await loadWorkspace();
              } catch (err) {
                if (isApiUnreachableError(err)) {
                  createLocally();
                  return;
                }
                throw err;
              }
            }}
            onToggleGoal={async (goal) => {
              const toggleLocally = () => {
                setGoals((prev) =>
                  prev.map((g) =>
                    g.id === goal.id ? { ...g, isActive: !g.isActive } : g
                  )
                );
                updateOfflineGoals((prev) =>
                  prev.map((g) =>
                    g.id === goal.id ? { ...g, isActive: !g.isActive } : g
                  )
                );
              };
              if (isLocalSession()) {
                toggleLocally();
                return;
              }
              try {
                await api.toggleGoal(goal.id, !goal.isActive);
                await loadWorkspace();
              } catch (err) {
                if (isApiUnreachableError(err)) {
                  toggleLocally();
                  return;
                }
                throw err;
              }
            }}
            onDeleteGoal={async (id) => {
              const deleteLocally = () => {
                setGoals((prev) => prev.filter((g) => g.id !== id));
                updateOfflineGoals((prev) => prev.filter((g) => g.id !== id));
              };
              if (isLocalSession()) {
                deleteLocally();
                return;
              }
              try {
                await api.deleteGoal(id);
                await loadWorkspace();
              } catch (err) {
                if (isApiUnreachableError(err)) {
                  deleteLocally();
                  return;
                }
                throw err;
              }
            }}
            onSaveRoutine={async (routine, wakeTargetTime) => {
              const saveRoutineLocally = () => {
                const updated = updateOfflineProfileAndPrefs({
                  dailyRoutineSummary: routine,
                  wakeTargetTime,
                });
                if (updated?.preferences) setPreferences(updated.preferences);
              };
              if (isLocalSession()) {
                saveRoutineLocally();
                return;
              }
              try {
                await api.updateProfile({
                  dailyRoutineSummary: routine,
                  wakeTargetTime,
                });
                await loadWorkspace();
              } catch (err) {
                if (isApiUnreachableError(err)) {
                  saveRoutineLocally();
                  return;
                }
                throw err;
              }
            }}
            onCreateContact={async (payload) => {
              const createContactLocally = () => {
                const contact: AccountabilityContact = {
                  id: `local-contact-${Date.now()}`,
                  userId: user.id,
                  ...payload,
                  isEnabled: true,
                };
                setContacts((prev) => [...prev, contact]);
                updateOfflineContacts((prev) => [...prev, contact]);
              };
              if (isLocalSession()) {
                createContactLocally();
                return;
              }
              try {
                await api.createContact(payload);
                await loadWorkspace();
              } catch (err) {
                if (isApiUnreachableError(err)) {
                  createContactLocally();
                  return;
                }
                throw err;
              }
            }}
            onDeleteContact={async (id) => {
              const deleteContactLocally = () => {
                setContacts((prev) => prev.filter((c) => c.id !== id));
                updateOfflineContacts((prev) => prev.filter((c) => c.id !== id));
              };
              if (isLocalSession()) {
                deleteContactLocally();
                return;
              }
              try {
                await api.deleteContact(id);
                await loadWorkspace();
              } catch (err) {
                if (isApiUnreachableError(err)) {
                  deleteContactLocally();
                  return;
                }
                throw err;
              }
            }}
          />
        )}

        {activeTab === 'progress' && (
          <ProgressAnalyticsView analytics={analytics} />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            user={user}
            preferences={preferences}
            alarms={alarms}
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onUpdatePreferences={async (patch) => {
              const updateLocally = () => {
                const updated = updateOfflineProfileAndPrefs(patch);
                if (updated?.preferences) setPreferences(updated.preferences);
              };
              if (isLocalSession()) {
                updateLocally();
                return;
              }
              try {
                await api.updateProfile(patch);
                await loadWorkspace();
              } catch (err) {
                if (isApiUnreachableError(err)) {
                  updateLocally();
                  return;
                }
                throw err;
              }
            }}
            onSignOut={handleSignOut}
            onCacheCleared={async () => {
              if (!isLocalSession()) {
                await loadWorkspace().catch(() => {});
              }
            }}
            onCacheAllOffline={handleCacheAllOffline}
          />
        )}
      </main>

      <OfflineIndicator />

      {/* Mobile Bottom Thumb-Zone Navigation Bar (<= 64px height + safe area) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 min-h-16 pb-[env(safe-area-inset-bottom)] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActiveTab(item.key)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 ${
                active
                  ? 'text-[#D97706]'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium tracking-tight">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Alarm Editor Modal */}
      {editorOpen && (
        <AlarmEditorModal
          initialAlarm={editingAlarm}
          defaultLanguage={preferences?.preferredLanguage || 'english'}
          defaultMode={preferences?.defaultPersonalityMode || 'caring'}
          onClose={() => setEditorOpen(false)}
          onSave={handleSaveAlarm}
        />
      )}

      {/* Full-Screen Ringing Screen */}
      {ringingState && !ringingState.inChallenge && (
        <AlarmRingingOverlay
          user={user}
          alarm={ringingState.alarm}
          session={ringingState.session}
          onUpdateSession={(session) =>
            setRingingState((prev) => (prev ? { ...prev, session } : null))
          }
          onSnoozeScheduled={(snoozedAlarm, snoozeCount) => {
            const ringAtMs =
              Date.now() + Math.max(1, snoozedAlarm.snoozeMinutes) * 60_000;
            setPendingSnooze({
              alarm: snoozedAlarm,
              ringAtMs,
              snoozeCount,
            });
            setRingingState(null);
          }}
          onStartChallenge={() =>
            setRingingState((prev) =>
              prev ? { ...prev, inChallenge: true } : null
            )
          }
        />
      )}

      {/* Wake-Up Challenge Modal */}
      {ringingState && ringingState.inChallenge && (
        <WakeUpChallengeModal
          alarm={ringingState.alarm}
          session={ringingState.session}
          onCompleted={async () => {
            setRingingState(null);
            try {
              await loadWorkspace();
            } catch {
              // Keep UI clean if background refresh fails
            }
          }}
        />
      )}
    </div>
  );

  function onToggleDarkModeForHeader() {
    return () => setDarkMode((d) => !d);
  }
}
