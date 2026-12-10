import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  isApiUnreachableError,
} from '../lib/api';
import { getBundledAuntieAudioUrl } from '../lib/offlineWorkspace';
import {
  playMorningChime,
  playWavViaWebAudio,
  speakOfflineDialogue,
  unlockAudioEngine,
  type WebAudioPlaybackHandle,
} from '../lib/soundEngine';
import type { AlarmItem, WakeupSession } from '../types/alarm';

interface AlarmRingingOverlayProps {
  alarm: AlarmItem;
  session: WakeupSession;
  onUpdateSession: (s: WakeupSession) => void;
  onSnoozeScheduled: (alarm: AlarmItem, snoozeCount: number) => void;
  onStartChallenge: () => void;
}

export const AlarmRingingOverlay: React.FC<AlarmRingingOverlayProps> = ({
  alarm,
  session,
  onUpdateSession,
  onSnoozeScheduled,
  onStartChallenge,
}) => {
  const [dialogueText, setDialogueText] = useState(
    alarm.cachedDialogueText ||
      `It's ${alarm.timeHhmm}! Time for "${alarm.label}".`
  );
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loadingAudio, setLoadingAudio] = useState(true);
  const [needsUserTap, setNeedsUserTap] = useState(false);
  const [isVoicePlaying, setIsVoicePlaying] = useState(false);
  const [audioError, setAudioError] = useState('');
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
  const speechStopRef = useRef<(() => void) | null>(null);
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

  const stopAllAudio = useCallback(() => {
    stopChimes();
    stopWebAudioFallback();
    if (speechStopRef.current) {
      speechStopRef.current();
      speechStopRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsVoicePlaying(false);
  }, [stopChimes, stopWebAudioFallback]);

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

  const attemptPlayback = useCallback(
    async (targetUrl: string, fromUserGesture = false) => {
      if (fromUserGesture) {
        await unlockAudioEngine();
      }
      stopWebAudioFallback();

      // For scheduled/timer alarms on mobile, try unlocked Web Audio PCM playback first
      // because iOS/Android block newly mounted <audio>.play() outside direct taps.
      if (!fromUserGesture) {
        try {
          const handle = await playWavViaWebAudio(targetUrl, true);
          webAudioHandleRef.current = handle;
          stopChimes();
          setNeedsUserTap(false);
          setIsVoicePlaying(true);
          setAudioError('');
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
          setAudioError('');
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
        setAudioError('');
      } catch {
        setIsVoicePlaying(false);
        setNeedsUserTap(true);
      }
    },
    [stopChimes, stopWebAudioFallback]
  );

  useEffect(() => {
    let active = true;

    // Audible chime immediately while voice prepares so alarm is never silent
    playMorningChime();
    stopChimes();
    chimeTimerRef.current = window.setInterval(() => {
      playMorningChime();
    }, 3600);

    async function loadAudio() {
      setLoadingAudio(true);
      setAudioError('');
      setNeedsUserTap(false);

      const playBundledAuntieWav = async () => {
        const bundledPath = getBundledAuntieAudioUrl({
          routineCategory: alarm.routineCategory,
          language: alarm.language,
          snoozeCount: session.snoozeCount,
        });
        try {
          const blobUrl = await fetchAndCacheAudioBlobUrl(bundledPath);
          if (!active) {
            URL.revokeObjectURL(blobUrl);
            return true;
          }
          if (activeBlobRef.current && activeBlobRef.current !== blobUrl) {
            URL.revokeObjectURL(activeBlobRef.current);
          }
          activeBlobRef.current = blobUrl;
          setAudioUrl(blobUrl);
          return true;
        } catch {
          return false;
        }
      };

      if (alarm.cachedAudioUrl && retryToken === 0) {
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
          setAudioUrl(blobUrl);
          setLoadingAudio(false);
          return;
        } catch {
          // Fall through to live server or bundled Auntie WAV
        }
      }

      if (!navigator.onLine || !getAuthToken()) {
        const bundledOk = await playBundledAuntieWav();
        if (!bundledOk && active) {
          const spoken = speakOfflineDialogue(
            alarm.cachedDialogueText ||
              `It's ${alarm.timeHhmm}! Time for "${alarm.label}".`,
            alarm.language
          );
          speechStopRef.current = spoken.stop;
          setStatusNote(
            spoken.supported
              ? 'Ringing with on-device voice & morning chime.'
              : 'Ringing with morning chime.'
          );
        }
        if (active) setLoadingAudio(false);
        return;
      }

      try {
        const prepared = await api.prepareAlarmAudio(alarm.id, retryToken > 0);
        if (!active) return;
        setDialogueText(prepared.dialogue.dialogueText);
        const blobUrl = await fetchAndCacheAudioBlobUrl(prepared.audioUrl);
        if (!active) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        if (activeBlobRef.current && activeBlobRef.current !== blobUrl) {
          URL.revokeObjectURL(activeBlobRef.current);
        }
        activeBlobRef.current = blobUrl;
        setAudioUrl(blobUrl);
      } catch (err) {
        if (!active) return;
        const bundledOk = await playBundledAuntieWav();
        if (!bundledOk) {
          if (isApiUnreachableError(err)) {
            const spoken = speakOfflineDialogue(
              alarm.cachedDialogueText ||
                `It's ${alarm.timeHhmm}! Time for "${alarm.label}".`,
              alarm.language
            );
            speechStopRef.current = spoken.stop;
            setStatusNote('Ringing with on-device voice & morning chime.');
          } else {
            setAudioError(
              err instanceof Error
                ? err.message
                : 'Unable to synthesize Auntie voice right now. Ringing with chime.'
            );
          }
        }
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
  }, [alarm.id, retryToken, stopAllAudio, stopChimes]);

  useEffect(() => {
    if (audioUrl) {
      void attemptPlayback(audioUrl, false);
    }
  }, [audioUrl, attemptPlayback]);

  const handleManualPlay = async () => {
    if (!audioUrl) return;
    await attemptPlayback(audioUrl, true);
  };

  const handleSnooze = async () => {
    if (session.snoozeCount >= alarm.snoozeLimit) {
      setStatusNote(
        'Snooze limit reached! Auntie insists you complete your routine verification.'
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
      const blobUrl = await fetchAndCacheAudioBlobUrl(res.audioUrl);
      if (activeBlobRef.current) {
        URL.revokeObjectURL(activeBlobRef.current);
      }
      activeBlobRef.current = blobUrl;
      setAudioUrl(blobUrl);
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
      aria-label="Routine Alarm Ringing"
    >
      <div className="max-w-xl w-full mx-auto flex items-center justify-between text-xs text-slate-400">
        <span className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-amber-400" />
          <span>{alarm.label}</span>
        </span>
        <span className="font-clock">
          Snoozes: {session.snoozeCount} / {alarm.snoozeLimit}
        </span>
      </div>

      <div className="max-w-xl w-full mx-auto my-auto py-8 flex flex-col items-center text-center gap-6">
        <div className="relative">
          <div className="absolute -inset-4 rounded-full bg-amber-500/20 blur-xl" />
          <img
            src="/src/assets/images/auntie_portrait_1796888454717.jpg"
            alt="Auntie calling for your routine"
            referrerPolicy="no-referrer"
            className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover border-2 border-amber-400/70"
          />
        </div>

        <div>
          <p className="font-clock text-4xl sm:text-6xl font-bold tracking-tight">
            {nowStr}
          </p>
          <p className="text-sm text-amber-300 mt-2">
            {alarm.language} · {alarm.personalityMode} Auntie · Actual phone time
          </p>
        </div>

        <blockquote className="font-display text-xl sm:text-2xl leading-relaxed text-slate-100 max-w-lg">
          “{dialogueText}”
        </blockquote>

        {loadingAudio && (
          <p className="text-xs text-amber-200">
            Preparing Auntie’s voice audio... chime ringing while ready.
          </p>
        )}

        {audioUrl && (needsUserTap || !isVoicePlaying) && (
          <button
            type="button"
            onClick={handleManualPlay}
            className="min-h-[48px] px-6 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center gap-2 shadow-lg transition-colors"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Tap to Play Auntie Voice</span>
          </button>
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
                setNeedsUserTap(false);
                setIsVoicePlaying(true);
              }}
              onPause={() => {
                if (!webAudioHandleRef.current) {
                  setIsVoicePlaying(false);
                }
              }}
              onError={() => {
                if (audioUrl) {
                  void playWavViaWebAudio(audioUrl, true)
                    .then((handle) => {
                      webAudioHandleRef.current = handle;
                      stopChimes();
                      setIsVoicePlaying(true);
                      setNeedsUserTap(false);
                    })
                    .catch(() => {
                      setNeedsUserTap(true);
                    });
                }
              }}
              className="w-full h-9"
            />
          </div>
        )}

        {audioError && (
          <div className="max-w-md rounded-2xl bg-red-950/50 border border-red-800/70 px-4 py-3 text-xs text-red-200 space-y-2">
            <p>{audioError}</p>
            <button
              type="button"
              onClick={() => {
                void unlockAudioEngine();
                setRetryToken((n) => n + 1);
              }}
              className="inline-flex items-center gap-1.5 font-semibold text-amber-300 hover:text-amber-200 underline"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Auntie Voice</span>
            </button>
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
          Complete Routine Verification
        </button>
      </div>
    </div>
  );
};
