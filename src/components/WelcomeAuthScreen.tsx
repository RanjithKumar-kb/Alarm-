import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, Lock, Sparkles, UserCheck, WifiOff } from 'lucide-react';
import {
  api,
  getAuthToken,
  isApiUnreachableError,
  setAuthToken,
} from '../lib/api';
import {
  createLocalWorkspaceSession,
  loadOfflineWorkspace,
  updateOfflineGoals,
  updateOfflineProfileAndPrefs,
} from '../lib/offlineWorkspace';
import { unlockAudioEngine } from '../lib/soundEngine';
import { PWAInstallButton } from './PWAInstallUI';
import type {
  PersonalityMode,
  SupportedLanguage,
  UserProfile,
} from '../types/alarm';

interface WelcomeAuthScreenProps {
  onAuthenticated: (
    user: UserProfile,
    needsOnboarding: boolean
  ) => Promise<void> | void;
  onResumeOffline?: () => void;
}

export const WelcomeAuthScreen: React.FC<WelcomeAuthScreenProps> = ({
  onAuthenticated,
  onResumeOffline,
}) => {
  const offlineSaved = useMemo(() => loadOfflineWorkspace(), []);
  const [mode, setMode] = useState<'welcome' | 'login' | 'register' | 'onboarding'>(
    'welcome'
  );
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Onboarding state
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [language, setLanguage] = useState<SupportedLanguage>('tanglish');
  const [personality, setPersonality] = useState<PersonalityMode>('caring');
  const [routine, setRoutine] = useState(
    'Early morning walk, warm filter coffee, and focused work before 9:00 AM.'
  );
  const [wakeTarget, setWakeTarget] = useState('06:30');
  const [goalTitle, setGoalTitle] = useState('Complete 30 minutes of morning exercise');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const enterStandaloneOffline = (opts: {
    fullName: string;
    email?: string;
    onboardingCompleted?: boolean;
  }) => {
    setAuthToken(null);
    createLocalWorkspaceSession({
      fullName: opts.fullName,
      email: opts.email,
      onboardingCompleted: opts.onboardingCompleted ?? true,
      language,
      personalityMode: personality,
    });
    if (onResumeOffline) {
      onResumeOffline();
    }
  };

  const handleDemoEnter = async () => {
    void unlockAudioEngine();
    setLoading(true);
    setError('');
    try {
      const res = await api.demoLogin('Karthik');
      setAuthToken(res.token);
      await onAuthenticated(res.user, false);
    } catch (err) {
      if (isApiUnreachableError(err) || !navigator.onLine) {
        enterStandaloneOffline({
          fullName: 'Karthik',
          onboardingCompleted: true,
        });
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to start demo session.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    void unlockAudioEngine();
    setLoading(true);
    setError('');
    try {
      const res = await api.login({ email, password });
      setAuthToken(res.token);
      await onAuthenticated(res.user, !res.user.onboardingCompleted);
    } catch (err) {
      if (isApiUnreachableError(err) || !navigator.onLine) {
        const existing = loadOfflineWorkspace();
        if (existing && (!email.trim() || existing.user.email === email.trim())) {
          setAuthToken(null);
          onResumeOffline?.();
          return;
        }
        const inferredName =
          email.split('@')[0]?.replace(/[._-]+/g, ' ').trim() || 'Karthik';
        enterStandaloneOffline({
          fullName: inferredName,
          email: email.trim() || undefined,
          onboardingCompleted: true,
        });
        return;
      }
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    void unlockAudioEngine();
    setLoading(true);
    setError('');
    try {
      const res = await api.register({ email, password, fullName });
      setAuthToken(res.token);
      setMode('onboarding');
    } catch (err) {
      if (isApiUnreachableError(err) || !navigator.onLine) {
        setAuthToken(null);
        createLocalWorkspaceSession({
          fullName: fullName.trim() || 'User',
          email: email.trim() || undefined,
          onboardingCompleted: false,
        });
        setMode('onboarding');
        return;
      }
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const finishOfflineOnboarding = () => {
    setAuthToken(null);
    createLocalWorkspaceSession({
      fullName: fullName.trim() || 'User',
      email: email.trim() || undefined,
      onboardingCompleted: true,
      language,
      personalityMode: personality,
    });
    updateOfflineProfileAndPrefs({
      fullName: fullName.trim() || undefined,
      preferredLanguage: language,
      defaultPersonalityMode: personality,
      dailyRoutineSummary: routine,
      wakeTargetTime: wakeTarget,
      onboardingCompleted: true,
    });
    if (goalTitle.trim()) {
      updateOfflineGoals((prev) => [
        {
          id: `local-goal-${Date.now()}`,
          userId: loadOfflineWorkspace()?.user.id || 'local-user',
          title: goalTitle.trim(),
          category: 'health',
          targetFrequency: 'daily',
          priority: 1,
          isActive: true,
          streakDays: 1,
          createdAt: new Date().toISOString(),
        },
        ...prev.filter((g) => g.title !== goalTitle.trim()),
      ]);
    }
    onResumeOffline?.();
  };

  const handleFinishOnboarding = async () => {
    void unlockAudioEngine();
    setLoading(true);
    setError('');
    if (!getAuthToken() || !navigator.onLine) {
      finishOfflineOnboarding();
      setLoading(false);
      return;
    }
    try {
      const updated = await api.updateProfile({
        fullName: fullName.trim() || undefined,
        preferredLanguage: language,
        defaultPersonalityMode: personality,
        dailyRoutineSummary: routine,
        wakeTargetTime: wakeTarget,
        onboardingCompleted: true,
      });
      if (goalTitle.trim()) {
        await api.createGoal({
          title: goalTitle.trim(),
          category: 'health',
          targetFrequency: 'daily',
          priority: 1,
        });
      }
      await onAuthenticated(updated.user, false);
    } catch (err) {
      if (isApiUnreachableError(err) || !navigator.onLine) {
        finishOfflineOnboarding();
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not save preferences.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] overflow-x-clip bg-[#F6F7F9] dark:bg-[#0B101B] text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-5 flex items-center justify-between gap-2 sm:gap-4">
        <span className="font-display text-lg sm:text-xl font-semibold tracking-tight whitespace-nowrap shrink-0">
          Smart Alarm
        </span>
        <div className="flex items-center gap-2 sm:gap-4 shrink-0">
          <PWAInstallButton />
          {mode !== 'login' && mode !== 'onboarding' && (
            <button
              type="button"
              onClick={() => {
                setError('');
                setMode('login');
              }}
              className="hidden sm:inline-flex items-center min-h-[44px] px-3 sm:px-4 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
          )}
          {mode !== 'register' && mode !== 'onboarding' && (
            <button
              type="button"
              onClick={() => {
                setError('');
                setMode('register');
              }}
              className="min-h-[40px] sm:min-h-[44px] px-3 sm:px-5 py-2 rounded-xl bg-[#1E3A5F] text-white text-xs sm:text-sm font-medium hover:bg-[#162C49] transition-colors whitespace-nowrap shrink-0"
            >
              Create Account
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
        {/* Left Editorial Hero */}
        <section className="lg:col-span-7 flex flex-col justify-between gap-8">
          <div className="space-y-5 max-w-2xl">
            <p className="text-sm font-medium text-amber-700 dark:text-amber-400">
              Consistent Indian Auntie Voice · Tamil, Tanglish, English &amp; Hindi
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.12] text-balance">
              Wake up to someone who actually remembers your goals.
            </h1>
            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              One unmistakable, warm-yet-strict family voice that adapts every morning to your schedule, remembers your excuses, caches audio offline, and verifies you are genuinely out of bed.
            </p>
          </div>

          <div className="relative rounded-3xl overflow-hidden border border-slate-200/80 dark:border-slate-800 bg-slate-200 dark:bg-slate-900 aspect-[16/9]">
            <img
              src="/src/assets/images/morning_sunrise_hero_1796888454967.jpg"
              alt="Sunlit South Indian veranda with brass lamp and kolam at dawn"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent flex items-end p-6">
              <div className="flex items-center gap-4">
                <img
                  src="/src/assets/images/auntie_portrait_1796888454717.jpg"
                  alt="Indian Auntie voice persona portrait"
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-2xl object-cover border border-white/30 shrink-0"
                />
                <div className="text-white">
                  <p className="text-sm font-semibold">
                    “Ezhundhiri kanna, 6:30 aayiduchu! Filter coffee is waiting.”
                  </p>
                  <p className="text-xs text-slate-200 mt-0.5">
                    Permanent voice identity · Offline WAV ready · Zero repetition
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Right Interactive Auth / Onboarding Card */}
        <section className="lg:col-span-5 flex flex-col justify-center">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 shadow-sm">
            {error && (
              <div
                role="alert"
                className="mb-5 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300"
              >
                {error}
              </div>
            )}

            {mode === 'welcome' && (
              <div className="space-y-6">
                <div>
                  <h2 className="font-display text-2xl font-semibold">
                    Start your morning right
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
                    Set up your personal wake-up profile or jump straight into an active workspace to audition the Auntie voice and test challenges.
                  </p>
                </div>

                <div className="space-y-3">
                  {offlineSaved && onResumeOffline && (
                    <button
                      type="button"
                      onClick={onResumeOffline}
                      className="w-full min-h-[48px] px-5 py-3 rounded-xl border border-amber-500/50 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 font-semibold text-sm flex items-center justify-center gap-2 transition-colors hover:bg-amber-100 dark:hover:bg-amber-900/50"
                    >
                      <WifiOff className="w-4 h-4" />
                      <span>
                        Open Saved Offline Routine ({offlineSaved.alarms.length}{' '}
                        blocks)
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleDemoEnter}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{loading ? 'Preparing workspace...' : 'Open Interactive Workspace'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode('register')}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#1E3A5F] hover:bg-[#162C49] text-white font-medium text-sm transition-colors"
                  >
                    Register Personal Account
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium text-sm transition-colors"
                  >
                    Sign In with Existing Account
                  </button>
                </div>

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs text-slate-600 dark:text-slate-400">
                  <p className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Locked single Auntie speaker across all languages &amp; moods</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Pre-cached offline WAV audio playback</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Camera, voice, QR &amp; movement wake-up verification</span>
                  </p>
                </div>
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-5">
                <div>
                  <h2 className="font-display text-2xl font-semibold">Sign in</h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    Return to your alarms, goals, and dialogue memory.
                  </p>
                </div>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-1.5">Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1.5">Password</label>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[48px] rounded-xl bg-[#1E3A5F] hover:bg-[#162C49] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <Lock className="w-4 h-4" />
                  <span>{loading ? 'Signing in...' : 'Sign In'}</span>
                </button>
                <div className="flex items-center justify-between text-xs text-slate-500 pt-2">
                  <button
                    type="button"
                    onClick={() => setMode('welcome')}
                    className="hover:text-slate-900 dark:hover:text-white min-h-[44px]"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('register')}
                    className="hover:text-slate-900 dark:hover:text-white min-h-[44px]"
                  >
                    Need an account? Register
                  </button>
                </div>
              </form>
            )}

            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-5">
                <div>
                  <h2 className="font-display text-2xl font-semibold">
                    Create your profile
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    Auntie will address you by name and remember your routine.
                  </p>
                </div>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-1.5">
                      What should Auntie call you?
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Priya, Karthik, Arjun"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1.5">Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1.5">Password</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[48px] rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>{loading ? 'Creating...' : 'Continue to Onboarding'}</span>
                </button>
                <div className="flex items-center justify-between text-xs text-slate-500 pt-2">
                  <button
                    type="button"
                    onClick={() => setMode('welcome')}
                    className="hover:text-slate-900 dark:hover:text-white min-h-[44px]"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="hover:text-slate-900 dark:hover:text-white min-h-[44px]"
                  >
                    Already registered? Sign In
                  </button>
                </div>
              </form>
            )}

            {mode === 'onboarding' && (
              <div className="space-y-6">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-2xl font-semibold">
                    Personalize Auntie
                  </h2>
                  <span className="text-xs font-medium text-slate-500">
                    Step {step} of 3
                  </span>
                </div>

                {step === 1 && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium mb-2">
                        Preferred wake-up language
                      </label>
                      <div className="grid grid-cols-2 gap-2.5">
                        {(
                          [
                            ['tanglish', 'Tanglish'],
                            ['tamil', 'Tamil (தமிழ்)'],
                            ['english', 'Indian English'],
                            ['hindi', 'Hindi (हिन्दी)'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setLanguage(val)}
                            className={`min-h-[44px] px-3 py-2.5 rounded-xl border text-sm font-medium transition-colors ${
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
                        Default personality mode
                      </label>
                      <div className="grid grid-cols-2 gap-2.5">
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
                            onClick={() => setPersonality(val)}
                            className={`min-h-[44px] px-3 py-2.5 rounded-xl border text-sm font-medium transition-colors ${
                              personality === val
                                ? 'bg-[#D97706] text-white border-[#D97706]'
                                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="w-full min-h-[48px] rounded-xl bg-[#1E3A5F] text-white font-semibold text-sm"
                    >
                      Next: Daily Routine
                    </button>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium mb-1.5">
                        Target wake-up time
                      </label>
                      <input
                        type="time"
                        value={wakeTarget}
                        onChange={(e) => setWakeTarget(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-clock text-base"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1.5">
                        Your ideal morning routine
                      </label>
                      <textarea
                        rows={3}
                        value={routine}
                        onChange={(e) => setRoutine(e.target.value)}
                        className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setStep(1)}
                        className="min-h-[48px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                      >
                        Back
                      </button>
                      <button
                        type="button"
                        onClick={() => setStep(3)}
                        className="flex-1 min-h-[48px] rounded-xl bg-[#1E3A5F] text-white font-semibold text-sm"
                      >
                        Next: First Goal
                      </button>
                    </div>
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium mb-1.5">
                        What personal goal should Auntie remind you about?
                      </label>
                      <input
                        type="text"
                        value={goalTitle}
                        onChange={(e) => setGoalTitle(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </div>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setStep(2)}
                        className="min-h-[48px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                      >
                        Back
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleFinishOnboarding}
                        className="flex-1 min-h-[48px] rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-semibold text-sm disabled:opacity-60"
                      >
                        {loading ? 'Saving...' : 'Finish Setup'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
};
