import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellOff,
  Clock,
  Play,
  RefreshCw,
  ShieldAlert,
  Volume2,
} from 'lucide-react';
import {
  api,
  fetchAndCacheAudioBlobUrl,
  getAuthToken,
} from '../lib/api';
import { buildLocalCustomAlarmCue } from '../lib/offlineWorkspace';
import {
  playMorningChime,
  playWavViaWebAudio,
  startCustomSpeechAlarmLoop,
  unlockAudioEngine,
  type WebAudioPlaybackHandle,
} from '../lib/soundEngine';
import type { AlarmItem, UserProfile, WakeupSession } from '../types/alarm';

interface AlarmRingingOverlayProps {
  user: UserProfile;
  alarm: AlarmItem;
  session: WakeupSession;
  onUpdateSession: (s: WakeupSession) => void;
  onSnoozeScheduled: (alarm: AlarmItem, snoozeCount: number) => void;
  onStartChallenge: () => void;
}

export const AlarmRingingOverlay: React.FC<AlarmRingingOverlayProps> = ({
  user,
  alarm,
  session,
  onUpdateSession,
  onSnoozeScheduled,
  onStartChallenge,
}) => {
  const isGuest = Boolean(user.isGuest) || !user.fullName.trim();

  const fallbackScript = useMemo(() => {
    return (
      alarm.spokenScript?.trim() ||
      alarm.cachedDialogueText?.trim() ||
      buildLocalCustomAlarmCue({
        customMessage: alarm.customContext || alarm.label,
        timeHhmm: alarm.timeHhmm,
        language: alarm.language,
        personalityMode: alarm.personalityMode,
        userName: isGuest ? null : user.fullName,
        isGuest,
        snoozeCount: session.snoozeCount,
      })
    );
  }, [
    alarm.spokenScript,
    alarm.cachedDialogueText,
    alarm.customContext,
    alarm.label,
    alarm.timeHhmm,
    alarm.language,
    alarm.personalityMode,
    isGuest,
    user.fullName,
    session.snoozeCount,
  ]);

  const [dialogueText, setDialogueText] = useState(fallbackScript);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [usingSpeechLoop, setUsingSpeechLoop] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(true);
  const [needsUserTap, setNeedsUserTap] = useState(false);
  const [isVoicePlaying, setIsVoicePlaying] = useState(false);
  const [snoozing, setSnoozing] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [retryToken, setRetryToken] = useState(0);

  const [nowStr, setNowStr] = useState(() =>
    new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const chimeTimerRef = useRef<number | null>(null);
  const webAudioHandleRef = useRef<WebAudioPlaybackHandle | null>(null);
  const speechLoopStopRef = useRef<(() => void) | null>(null);
  const activeBlobRef = useRef<string | null>(null);

  const stopChimes = useCallback(() => {
    if (chimeTimerRef.current !== null) {
      clearInterval(chimeTimerRef.current);
      chimeTimerRef.current = null;
    }
  }, []);

  const stopWebAudioFallback = useCallback(() => {
    if (webAudioHandleRef.current) {
      webAudioHandleRef.current.stop();
      webAudioHandleRef.current = null;
    }
  }, []);

  const stopSpeechLoop = useCallback(() => {
    if (speechLoopStopRef.current) {
      speechLoopStopRef.current();
      speechLoopStopRef.current = null;
    }
  }, []);

  const stopAllAudio = useCallback(() => {
    stopChimes();
    stopWebAudioFallback();
    stopSpeechLoop();
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsVoicePlaying(false);
  }, [stopChimes, stopWebAudioFallback, stopSpeechLoop]);

  const beginSpeechLoop = useCallback(
    (scriptToSpeak: string) => {
      stopChimes();
      stopWebAudioFallback();
      stopSpeechLoop();
      setAudioUrl(null);
      setUsingSpeechLoop(true);
      setDialogueText(scriptToSpeak);
      const handle = startCustomSpeechAlarmLoop(
        scriptToSpeak,
        alarm.language,
        (speaking) => setIsVoicePlaying(speaking)
      );
      speechLoopStopRef.current = handle.stop;
      if (!handle.supported) {
        setNeedsUserTap(false);
        setStatusNote('Ringing with chime. Your browser does not provide speech playback.');
      } else {
        setStatusNote('');
      }
    },
    [alarm.language, stopChimes, stopSpeechLoop, stopWebAudioFallback]
  );

  useEffect(() => {
    const id = setInterval(() => {
      setNowStr(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        })
      );
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const attemptWavPlayback = useCallback(
    async (targetUrl: string, fromUserGesture = false) => {
      if (fromUserGesture) {
        await unlockAudioEngine();
      }
      stopWebAudioFallback();
      stopSpeechLoop();
      setUsingSpeechLoop(false);

      if (!fromUserGesture) {
        try {
          const handle = await playWavViaWebAudio(targetUrl, true);
          webAudioHandleRef.current = handle;
          stopChimes();
          setNeedsUserTap(false);
          setIsVoicePlaying(true);
          return;
        } catch {
          // Fall through to HTMLAudioElement
        }
      }

      if (audioRef.current) {
        try {
          audioRef.current.volume = 1;
          audioRef.current.muted = false;
          if (audioRef.current.readyState === 0) {
            audioRef.current.load();
          }
          await audioRef.current.play();
          stopChimes();
          setNeedsUserTap(false);
          setIsVoicePlaying(true);
          return;
        } catch {
          // Fall through to Web Audio API fallback
        }
      }

      try {
        const handle = await playWavViaWebAudio(targetUrl, true);
        webAudioHandleRef.current = handle;
        stopChimes();
        setNeedsUserTap(false);
        setIsVoicePlaying(true);
      } catch {
        setIsVoicePlaying(false);
        setNeedsUserTap(true);
      }
    },
    [stopChimes, stopSpeechLoop, stopWebAudioFallback]
  );

  useEffect(() => {
    let active = true;

    // Immediate audible chime while preparing this alarm's custom voice audio
    playMorningChime();
    stopChimes();
    chimeTimerRef.current = window.setInterval(() => {
      playMorningChime();
    }, 3600);

    async function loadAudio() {
      setLoadingAudio(true);
      setNeedsUserTap(false);
      setStatusNote('');

      // 1. Only trust genuine server-generated WAV assets tied to this exact alarm
      if (
        alarm.cachedAudioUrl &&
        alarm.cachedAudioUrl.startsWith('/api/audio/') &&
        retryToken === 0
      ) {
        try {
          const blobUrl = await fetchAndCacheAudioBlobUrl(alarm.cachedAudioUrl);
          if (!active) {
            URL.revokeObjectURL(blobUrl);
            return;
          }
          if (activeBlobRef.current && activeBlobRef.current !== blobUrl) {
            URL.revokeObjectURL(activeBlobRef.current);
          }
          activeBlobRef.current = blobUrl;
          setDialogueText(fallbackScript);
          setUsingSpeechLoop(false);
          setAudioUrl(blobUrl);
          setLoadingAudio(false);
          return;
        } catch {
          // Fall through to live server preparation or exact-text speech loop
        }
      }

      // 2. Offline or standalone guest/local session -> speak exact custom script in a loop
      if (!navigator.onLine || !getAuthToken()) {
        if (active) {
          beginSpeechLoop(fallbackScript);
          setLoadingAudio(false);
        }
        return;
      }

      // 3. Online authenticated session -> request exact dialogue + AI WAV if available
      try {
        const prepared = await api.prepareAlarmAudio(alarm.id, retryToken > 0);
        if (!active) return;
        const exactText =
          prepared.dialogue.spokenScript ||
          prepared.dialogue.dialogueText ||
          fallbackScript;
        setDialogueText(prepared.dialogue.dialogueText || exactText);

        if (prepared.audioUrl && prepared.audioUrl.startsWith('/api/audio/')) {
          try {
            const blobUrl = await fetchAndCacheAudioBlobUrl(prepared.audioUrl);
            if (!active) {
              URL.revokeObjectURL(blobUrl);
              return;
            }
            if (activeBlobRef.current && activeBlobRef.current !== blobUrl) {
              URL.revokeObjectURL(activeBlobRef.current);
            }
            activeBlobRef.current = blobUrl;
            setUsingSpeechLoop(false);
            setAudioUrl(blobUrl);
            return;
          } catch {
            // Fall through to exact-text speech loop
          }
        }

        beginSpeechLoop(exactText);
      } catch {
        if (!active) return;
        beginSpeechLoop(fallbackScript);
      } finally {
        if (active) setLoadingAudio(false);
      }
    }

    loadAudio();

    return () => {
      active = false;
      stopAllAudio();
      if (activeBlobRef.current) {
        URL.revokeObjectURL(activeBlobRef.current);
        activeBlobRef.current = null;
      }
    };
  }, [alarm.id, alarm.cachedAudioUrl, fallbackScript, retryToken, beginSpeechLoop, stopAllAudio, stopChimes]);

  useEffect(() => {
    if (audioUrl) {
      void attemptWavPlayback(audioUrl, false);
    }
  }, [audioUrl, attemptWavPlayback]);

  const handleManualPlay = async () => {
    await unlockAudioEngine();
    if (audioUrl) {
      await attemptWavPlayback(audioUrl, true);
      return;
    }
    beginSpeechLoop(dialogueText || fallbackScript);
  };

  const handleSnooze = async () => {
    if (session.snoozeCount >= alarm.snoozeLimit) {
      setStatusNote(
        'Snooze limit reached. Please complete verification to dismiss.'
      );
      return;
    }
    await unlockAudioEngine();
    setSnoozing(true);
    setStatusNote('');
    stopAllAudio();

    if (!navigator.onLine || session.id.startsWith('offline-')) {
      const nextCount = session.snoozeCount + 1;
      onUpdateSession({ ...session, snoozeCount: nextCount });
      onSnoozeScheduled(alarm, nextCount);
      setSnoozing(false);
      return;
    }

    try {
      const res = await api.snoozeSession(session.id);
      onUpdateSession(res.session);
      setDialogueText(res.dialogue.dialogueText);
      onSnoozeScheduled(alarm, res.session.snoozeCount);
    } catch {
      const nextCount = session.snoozeCount + 1;
      onUpdateSession({ ...session, snoozeCount: nextCount });
      onSnoozeScheduled(alarm, nextCount);
    } finally {
      setSnoozing(false);
    }
  };

  const handleContinueToChallenge = () => {
    stopAllAudio();
    onStartChallenge();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B101B] text-white flex flex-col justify-between p-6 sm:p-10 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Custom Alarm Ringing"
    >
      <div className="max-w-xl w-full mx-auto flex items-center justify-between text-xs text-slate-400">
        <span className="flex items-center gap-2 truncate">
          <Clock className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="truncate">{alarm.label}</span>
        </span>
        <span className="font-clock shrink-0">
          Snoozes: {session.snoozeCount} / {alarm.snoozeLimit}
        </span>
      </div>

      <div className="max-w-xl w-full mx-auto my-auto py-8 flex flex-col items-center text-center gap-6">
        <div className="relative">
          <div className="absolute -inset-4 rounded-full bg-amber-500/20 blur-xl" />
          <img
            src="/src/assets/images/auntie_portrait_1796888454717.jpg"
            alt="Alarm voice calling"
            referrerPolicy="no-referrer"
            className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover border-2 border-amber-400/70"
          />
        </div>

        <div>
          <p className="font-clock text-4xl sm:text-6xl font-bold tracking-tight">
            {nowStr}
          </p>
          <p className="text-sm text-amber-300 mt-2">
            {alarm.language === 'tamil' ? 'தமிழ்' : alarm.language} ·{' '}
            {alarm.personalityMode} ·{' '}
            {usingSpeechLoop ? 'Custom voice speech' : 'AI voice audio'}
          </p>
        </div>

        <blockquote className="font-display text-xl sm:text-2xl leading-relaxed text-slate-100 max-w-lg">
          “{dialogueText}”
        </blockquote>

        {loadingAudio && (
          <p className="text-xs text-amber-200">
            Preparing your custom voice alarm...
          </p>
        )}

        {!loadingAudio && (needsUserTap || !isVoicePlaying || usingSpeechLoop) && (
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleManualPlay}
              className="min-h-[48px] px-6 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center gap-2 shadow-lg transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>
                {usingSpeechLoop ? 'Replay Custom Voice' : 'Tap to Play Voice'}
              </span>
            </button>
            {usingSpeechLoop && navigator.onLine && getAuthToken() && (
              <button
                type="button"
                onClick={() => {
                  void unlockAudioEngine();
                  setRetryToken((n) => n + 1);
                }}
                className="min-h-[48px] px-4 rounded-2xl border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-medium flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry AI WAV</span>
              </button>
            )}
          </div>
        )}

        {audioUrl && (
          <div className="w-full max-w-sm flex items-center gap-2 bg-slate-900/90 rounded-2xl px-3 py-2 border border-slate-800">
            <Volume2 className="w-4 h-4 text-amber-400 shrink-0" />
            <audio
              ref={audioRef}
              src={audioUrl}
              controls
              loop
              playsInline
              onPlay={() => {
                stopChimes();
                stopWebAudioFallback();
                stopSpeechLoop();
                setNeedsUserTap(false);
                setIsVoicePlaying(true);
              }}
              onPause={() => {
                if (!webAudioHandleRef.current) {
                  setIsVoicePlaying(false);
                }
              }}
              onError={() => {
                beginSpeechLoop(dialogueText || fallbackScript);
              }}
              className="w-full h-9"
            />
          </div>
        )}

        {statusNote && (
          <p className="text-xs text-amber-300 flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{statusNote}</span>
          </p>
        )}
      </div>

      <div className="max-w-xl w-full mx-auto flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          disabled={snoozing || session.snoozeCount >= alarm.snoozeLimit}
          onClick={handleSnooze}
          className="sm:flex-1 min-h-[52px] px-5 rounded-2xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 font-medium text-sm flex items-center justify-center gap-2 disabled:opacity-40"
        >
          <BellOff className="w-4 h-4" />
          <span>
            {snoozing
              ? 'Scheduling Snooze...'
              : `Snooze (${alarm.snoozeMinutes}m)`}
          </span>
        </button>

        <button
          type="button"
          onClick={handleContinueToChallenge}
          className="sm:flex-[1.5] min-h-[52px] px-6 rounded-2xl bg-[#D97706] hover:bg-[#B45309] text-white font-semibold text-base transition-colors"
        >
          Dismiss Alarm
        </button>
      </div>
    </div>
  );
};
