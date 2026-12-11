import React, { useEffect, useRef, useState } from 'react';
import { Lock, Play, ShieldCheck, Volume2 } from 'lucide-react';
import {
  api,
  fetchAndCacheAudioBlobUrl,
  getAuthToken,
  isApiUnreachableError,
} from '../lib/api';
import { buildLocalCustomAlarmCue } from '../lib/offlineWorkspace';
import {
  playWavViaWebAudio,
  speakOfflineDialogue,
  unlockAudioEngine,
  type WebAudioPlaybackHandle,
} from '../lib/soundEngine';
import type {
  GeneratedDialogue,
  PersonalityMode,
  RoutineCategory,
  SupportedLanguage,
  UserProfile,
  VoiceConfiguration,
} from '../types/alarm';

interface VoiceStudioViewProps {
  user: UserProfile;
}

export const VoiceStudioView: React.FC<VoiceStudioViewProps> = ({ user }) => {
  const isGuest = Boolean(user.isGuest) || !user.fullName.trim();
  const [voiceConfig, setVoiceConfig] = useState<VoiceConfiguration | null>(null);
  const [reasoningModel, setReasoningModel] = useState('');
  const [adminPasscodeConfigured, setAdminPasscodeConfigured] = useState(false);
  const [sarvamKeyConfigured, setSarvamKeyConfigured] = useState(false);

  const [language, setLanguage] = useState<SupportedLanguage>('english');
  const [personalityMode, setPersonalityMode] =
    useState<PersonalityMode>('caring');
  const [routineCategory, setRoutineCategory] =
    useState<RoutineCategory>('focus_work');
  const [snoozeCount, setSnoozeCount] = useState(0);
  const [customContext, setCustomContext] = useState('');

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [dialogue, setDialogue] = useState<GeneratedDialogue | null>(null);
  const [cacheHit, setCacheHit] = useState(false);
  const [audioObjectUrl, setAudioObjectUrl] = useState<string | null>(null);
  const [audioSourceLabel, setAudioSourceLabel] = useState('');
  const [needsManualPlay, setNeedsManualPlay] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const webAudioHandleRef = useRef<WebAudioPlaybackHandle | null>(null);
  const speechStopRef = useRef<(() => void) | null>(null);

  // Admin Lock Management
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [adminPasscode, setAdminPasscode] = useState('');
  const [adminSpeakerId, setAdminSpeakerId] = useState('');
  const [adminModelId, setAdminModelId] = useState('');
  const [adminProvider, setAdminProvider] = useState<'gemini-tts' | 'sarvam'>(
    'gemini-tts'
  );
  const [adminMsg, setAdminMsg] = useState('');

  useEffect(() => {
    const applyDefaultOfflineConfig = () => {
      const fallbackCfg: VoiceConfiguration = {
        id: 'voice-cfg-v1-gemini',
        configVersion: '1.0.0',
        provider: 'gemini-tts',
        modelId: 'gemini-3.8-flash-tts',
        speakerId: 'Kore',
        voicePersonaDescription:
          'Mature late-50s South Indian Auntie with warm yet firm family authority.',
        sampleRateHz: 24000,
        pace: 1.0,
        isActive: true,
        lockedByAdmin: true,
        updatedBy: 'on-device',
        createdAt: new Date().toISOString(),
      };
      setVoiceConfig(fallbackCfg);
      setReasoningModel('gemini-3.5-flash-lite');
      setAdminProvider(fallbackCfg.provider);
      setAdminModelId(fallbackCfg.modelId);
      setAdminSpeakerId(fallbackCfg.speakerId);
    };

    if (!navigator.onLine || !getAuthToken()) {
      applyDefaultOfflineConfig();
      return;
    }

    api
      .getVoiceConfig()
      .then((res) => {
        setVoiceConfig(res.voiceConfig);
        setReasoningModel(res.reasoningModel);
        setAdminPasscodeConfigured(res.adminPasscodeConfigured);
        setSarvamKeyConfigured(res.sarvamKeyConfigured);
        setAdminProvider(res.voiceConfig.provider);
        setAdminModelId(res.voiceConfig.modelId);
        setAdminSpeakerId(res.voiceConfig.speakerId);
      })
      .catch((err) => {
        if (isApiUnreachableError(err)) {
          applyDefaultOfflineConfig();
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load voice config.');
      });
  }, []);

  useEffect(() => {
    return () => {
      if (webAudioHandleRef.current) {
        webAudioHandleRef.current.stop();
        webAudioHandleRef.current = null;
      }
      if (speechStopRef.current) {
        speechStopRef.current();
        speechStopRef.current = null;
      }
      if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl);
    };
  }, [audioObjectUrl]);

  const playSpokenFallback = (text: string, lang: SupportedLanguage) => {
    if (speechStopRef.current) {
      speechStopRef.current();
      speechStopRef.current = null;
    }
    if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl);
    setAudioObjectUrl(null);
    setCacheHit(false);
    setAudioSourceLabel('Played with on-device custom speech');
    const spoken = speakOfflineDialogue(text, lang);
    speechStopRef.current = spoken.stop;
  };

  const handleGenerateAndPlay = async () => {
    void unlockAudioEngine();
    if (webAudioHandleRef.current) {
      webAudioHandleRef.current.stop();
      webAudioHandleRef.current = null;
    }
    if (speechStopRef.current) {
      speechStopRef.current();
      speechStopRef.current = null;
    }
    setGenerating(true);
    setError('');
    setNeedsManualPlay(false);

    const effectiveMessage =
      customContext.trim() ||
      (language === 'tamil'
        ? 'மருந்து சாப்பிடவும் தண்ணீர் குடிக்கவும்'
        : 'take a short break and drink water');

    const nowDate = new Date();
    const hhmm = `${String(nowDate.getHours()).padStart(2, '0')}:${String(
      nowDate.getMinutes()
    ).padStart(2, '0')}`;

    const runOfflinePreview = () => {
      const text = buildLocalCustomAlarmCue({
        customMessage: effectiveMessage,
        timeHhmm: hhmm,
        language,
        personalityMode,
        userName: isGuest ? null : user.fullName,
        isGuest,
        snoozeCount,
      });
      setDialogue({
        id: `local-dlg-${Date.now()}`,
        userId: user.id,
        alarmId: null,
        language,
        personalityMode,
        snoozeCount,
        dialogueText: text,
        spokenScript: text,
        emotionalCues: [personalityMode, 'custom-speech'],
        referencedGoal: effectiveMessage,
        reasoningModel: 'on-device',
        createdAt: new Date().toISOString(),
      });
      playSpokenFallback(text, language);
    };

    if (!navigator.onLine || !getAuthToken()) {
      runOfflinePreview();
      setGenerating(false);
      return;
    }

    try {
      const res = await api.previewVoice({
        language,
        personalityMode,
        snoozeCount,
        alarmLabel: effectiveMessage.slice(0, 60),
        customContext: effectiveMessage,
        currentTimeLabel: hhmm,
        routineCategory,
      });
      setDialogue(res.dialogue);
      setCacheHit(res.cacheHit);
      setVoiceConfig(res.voiceConfig);

      if (res.audioUrl && res.audioUrl.startsWith('/api/audio/')) {
        const blobUrl = await fetchAndCacheAudioBlobUrl(res.audioUrl);
        if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl);
        setAudioObjectUrl(blobUrl);
        setAudioSourceLabel(
          res.cacheHit ? 'Served from WAV cache' : 'Freshly synthesized AI WAV'
        );

        setTimeout(async () => {
          if (audioRef.current) {
            try {
              audioRef.current.currentTime = 0;
              audioRef.current.volume = 1;
              await audioRef.current.play();
              setNeedsManualPlay(false);
              return;
            } catch {
              // Fall back to unlocked AudioContext playback
            }
          }
          try {
            webAudioHandleRef.current = await playWavViaWebAudio(blobUrl, false);
            setNeedsManualPlay(false);
          } catch {
            setNeedsManualPlay(true);
          }
        }, 60);
      } else {
        playSpokenFallback(
          res.dialogue.spokenScript || res.dialogue.dialogueText,
          language
        );
      }
    } catch {
      runOfflinePreview();
    } finally {
      setGenerating(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminMsg('');
    try {
      await api.claimAdminPasscode(adminPasscode);
      setAdminPasscodeConfigured(true);
      setAdminMsg('Admin passcode claimed and stored securely on server.');
    } catch (err) {
      setAdminMsg(err instanceof Error ? err.message : 'Failed to claim.');
    }
  };

  const handleAdminUpdateVoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voiceConfig) return;
    setAdminMsg('');
    try {
      const res = await api.updateVoiceConfig({
        passcode: adminPasscode,
        provider: adminProvider,
        modelId: adminModelId,
        speakerId: adminSpeakerId,
        pace: voiceConfig.pace,
        voicePersonaDescription: voiceConfig.voicePersonaDescription,
      });
      setVoiceConfig(res.voiceConfig);
      setAdminMsg(
        `Permanent voice configuration updated to v${res.voiceConfig.configVersion}.`
      );
    } catch (err) {
      setAdminMsg(err instanceof Error ? err.message : 'Authorization failed.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Interactive Voice Audition */}
      <section className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-4">
          <img
            src="/src/assets/images/auntie_portrait_1796888454717.jpg"
            alt="Permanent Auntie Voice Portrait"
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
          />
          <div>
            <h1 className="font-display text-2xl font-semibold">
              Auntie Voice Audition
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Same permanent voice identity across all languages, moods, and snooze reactions.
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-2">Language</label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['english', 'English'],
                  ['tamil', 'தமிழ் (Tamil)'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setLanguage(val)}
                  className={`min-h-[44px] px-3 rounded-xl text-sm font-medium border transition-colors ${
                    language === val
                      ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium mb-2">
              Emotional Delivery Mode
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  ['caring', 'Caring'],
                  ['strict', 'Strict'],
                  ['funny', 'Funny'],
                  ['motivational', 'Motivational'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setPersonalityMode(val)}
                  className={`min-h-[44px] px-3 rounded-xl text-sm font-medium border transition-colors ${
                    personalityMode === val
                      ? 'bg-[#D97706] text-white border-[#D97706]'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5">
              What should Auntie say?
            </label>
            <textarea
              rows={2}
              value={customContext}
              onChange={(e) => {
                const v = e.target.value;
                setCustomContext(v);
                if (/[\u0B80-\u0BFF]/.test(v) && language !== 'tamil') {
                  setLanguage('tamil');
                }
              }}
              placeholder={
                language === 'tamil'
                  ? 'எ.கா. காலை மருந்து சாப்பிட்டுவிட்டு அலுவலகம் கிளம்பு'
                  : 'e.g. Call mom and submit the project report before 5 PM'
              }
              className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <p className="text-xs text-slate-500 mt-1">
              {isGuest
                ? 'Guest mode: no name will be mentioned.'
                : `Signed in as ${user.fullName}: your name will be spoken in the preview.`}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Category
              </label>
              <select
                value={routineCategory}
                onChange={(e) =>
                  setRoutineCategory(e.target.value as RoutineCategory)
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="focus_work">Task / Work / Study</option>
                <option value="wake_up">Wake-Up</option>
                <option value="medication">Medicine / Health</option>
                <option value="meals_water">Meals &amp; Hydration</option>
                <option value="fitness">Fitness &amp; Walk</option>
                <option value="wind_down">Evening / Sleep</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Snooze Level
              </label>
              <select
                value={snoozeCount}
                onChange={(e) => setSnoozeCount(Number(e.target.value))}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value={0}>0 — First Ring</option>
                <option value={1}>1 — First Snooze</option>
                <option value={2}>2 — Second Snooze</option>
                <option value={3}>3 — Persistent Snooze</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            disabled={generating}
            onClick={handleGenerateAndPlay}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            <Play className="w-4 h-4" />
            <span>
              {generating
                ? 'Generating Dialogue & Synthesizing Auntie Voice...'
                : 'Generate & Hear Auntie Voice'}
            </span>
          </button>
        </div>

        {dialogue && (
          <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                {dialogue.emotionalCues.join(' · ')}
              </span>
              <span>
                {audioSourceLabel ||
                  (cacheHit ? 'Served from WAV cache' : 'Custom voice playback')}
              </span>
            </div>
            <blockquote className="font-display text-xl leading-relaxed text-slate-900 dark:text-slate-100">
              “{dialogue.dialogueText}”
            </blockquote>
            {!audioObjectUrl && (
              <button
                type="button"
                onClick={() =>
                  playSpokenFallback(
                    dialogue.spokenScript || dialogue.dialogueText,
                    dialogue.language
                  )
                }
                className="min-h-[40px] px-4 rounded-xl border border-amber-400/60 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Replay Speech</span>
              </button>
            )}
            {audioObjectUrl && (
              <div className="space-y-2">
                <div className="bg-slate-50 dark:bg-slate-950 rounded-2xl p-3 border border-slate-200/70 dark:border-slate-800 flex items-center gap-3">
                  <Volume2 className="w-5 h-5 text-amber-600 shrink-0" />
                  <audio
                    ref={audioRef}
                    controls
                    playsInline
                    src={audioObjectUrl}
                    onPlay={() => {
                      if (webAudioHandleRef.current) {
                        webAudioHandleRef.current.stop();
                        webAudioHandleRef.current = null;
                      }
                      setNeedsManualPlay(false);
                    }}
                    className="w-full h-10"
                  />
                </div>
                {needsManualPlay && (
                  <button
                    type="button"
                    onClick={async () => {
                      await unlockAudioEngine();
                      if (audioRef.current) {
                        audioRef.current.play().catch(() => {});
                      }
                    }}
                    className="text-xs font-semibold text-amber-600 dark:text-amber-400 underline"
                  >
                    Tap here if your browser paused playback
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Right: Locked Voice Architecture Card */}
      <aside className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#1E3A5F] dark:text-amber-400" />
            <h2 className="font-display text-lg font-semibold">
              Locked Voice Identity
            </h2>
          </div>
          <span className="text-xs font-clock text-slate-500">
            v{voiceConfig?.configVersion || '1.0.0'}
          </span>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          Every speech request enforces strict voice invariance. Speaker ID, base pitch, and provider remain fixed regardless of language or mood.
        </p>

        {voiceConfig && (
          <dl className="space-y-3 text-sm border-t border-b border-slate-100 dark:border-slate-800 py-4">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">TTS Provider</dt>
              <dd className="font-medium font-clock">
                {voiceConfig.provider}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">TTS Model</dt>
              <dd className="font-medium font-clock">{voiceConfig.modelId}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Permanent Speaker</dt>
              <dd className="font-medium font-clock">{voiceConfig.speakerId}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Reasoning Model</dt>
              <dd className="font-medium font-clock">{reasoningModel}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Sample Rate</dt>
              <dd className="font-medium font-clock">
                {voiceConfig.sampleRateHz} Hz WAV
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Sarvam Key Status</dt>
              <dd className="font-medium">
                {sarvamKeyConfigured ? 'Configured' : 'Not set in environment'}
              </dd>
            </div>
          </dl>
        )}

        <button
          type="button"
          onClick={() => setShowAdminPanel((v) => !v)}
          className="w-full min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center justify-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <Lock className="w-3.5 h-3.5" />
          <span>
            {showAdminPanel
              ? 'Hide Administrator Voice Lock'
              : 'Administrator Voice Configuration'}
          </span>
        </button>

        {showAdminPanel && (
          <div className="pt-2 space-y-4">
            {adminMsg && (
              <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 rounded-xl">
                {adminMsg}
              </p>
            )}

            {!adminPasscodeConfigured ? (
              <form onSubmit={handleClaimAdmin} className="space-y-3">
                <p className="text-xs text-slate-500">
                  First-run admin setup: claim a server-hashed administrator passcode to protect voice configuration changes.
                </p>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={adminPasscode}
                  onChange={(e) => setAdminPasscode(e.target.value)}
                  placeholder="Set admin passcode (min 4 chars)"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-xl bg-[#1E3A5F] text-white text-xs font-semibold"
                >
                  Claim Admin Passcode
                </button>
              </form>
            ) : (
              <form onSubmit={handleAdminUpdateVoice} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Admin Passcode
                  </label>
                  <input
                    type="password"
                    required
                    value={adminPasscode}
                    onChange={(e) => setAdminPasscode(e.target.value)}
                    placeholder="Enter admin passcode"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Voice Provider
                  </label>
                  <select
                    value={adminProvider}
                    onChange={(e) =>
                      setAdminProvider(e.target.value as 'gemini-tts' | 'sarvam')
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="gemini-tts">Gemini 3.8 Flash TTS</option>
                    <option value="sarvam">Sarvam AI Bulbul V4 Flash</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Model ID
                    </label>
                    <input
                      type="text"
                      value={adminModelId}
                      onChange={(e) => setAdminModelId(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-clock"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Speaker ID
                    </label>
                    <input
                      type="text"
                      value={adminSpeakerId}
                      onChange={(e) => setAdminSpeakerId(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-clock"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-xl bg-[#1E3A5F] text-white text-xs font-semibold"
                >
                  Save Locked Voice Config
                </button>
              </form>
            )}
          </div>
        )}
      </aside>
    </div>
  );
};
