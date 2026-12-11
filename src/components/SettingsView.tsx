import React, { useState } from 'react';
import {
  Download,
  LogOut,
  Printer,
  Shield,
  Smartphone,
  Trash2,
} from 'lucide-react';
import {
  api,
  clearOfflineBrowserAudioCache,
  getAuthToken,
  isApiUnreachableError,
} from '../lib/api';
import { PWAInstallButton } from './PWAInstallUI';
import type {
  AlarmItem,
  PersonalityMode,
  SupportedLanguage,
  UserPreferences,
  UserProfile,
} from '../types/alarm';

interface SettingsViewProps {
  user: UserProfile;
  preferences: UserPreferences | null;
  alarms: AlarmItem[];
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  onSignOut: () => void;
  onCacheCleared: () => void;
  onCacheAllOffline: () => Promise<number>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  preferences,
  alarms,
  darkMode,
  onToggleDarkMode,
  onUpdatePreferences,
  onSignOut,
  onCacheCleared,
  onCacheAllOffline,
}) => {
  const [qrToken] = useState('MORNING-KITCHEN-QR');
  const [cacheMessage, setCacheMessage] = useState('');
  const [cachingAll, setCachingAll] = useState(false);

  const cachedBlocksCount = alarms.filter((a) => Boolean(a.cachedAudioUrl)).length;

  const handleClearCache = async () => {
    await clearOfflineBrowserAudioCache();
    if (!navigator.onLine || !getAuthToken()) {
      setCacheMessage('Cleared offline device audio cache.');
      onCacheCleared();
      return;
    }
    try {
      const res = await api.clearServerAudioCache();
      setCacheMessage(`Cleared ${res.clearedCount} cached WAV files.`);
    } catch (err) {
      if (isApiUnreachableError(err)) {
        setCacheMessage('Cleared offline device audio cache.');
      } else {
        setCacheMessage('Cleared device cache; server cache untouched.');
      }
    }
    onCacheCleared();
  };

  const handleCacheAll = async () => {
    setCachingAll(true);
    setCacheMessage('');
    try {
      const count = await onCacheAllOffline();
      setCacheMessage(
        `Saved ${count} routine audio clips on this device for offline use.`
      );
    } catch (err) {
      setCacheMessage(
        err instanceof Error
          ? err.message
          : 'Could not download all offline audio clips.'
      );
    } finally {
      setCachingAll(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Preferences, Privacy, Cache */}
      <div className="lg:col-span-7 space-y-6">
        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-display text-2xl font-semibold">Settings</h1>
              <p className="text-sm text-slate-500">
                {user.isGuest || !user.fullName.trim()
                  ? 'Guest (no name called in alarms)'
                  : `${user.fullName} · ${user.email}`}
              </p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <LogOut className="w-4 h-4" />
              <span>{user.isGuest ? 'Sign In' : 'Sign Out'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-medium mb-1.5">
                Default Language
              </label>
              <select
                value={preferences?.preferredLanguage || 'tanglish'}
                onChange={(e) =>
                  onUpdatePreferences({
                    preferredLanguage: e.target.value as SupportedLanguage,
                  })
                }
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="tanglish">Tanglish</option>
                <option value="tamil">Tamil (தமிழ்)</option>
                <option value="english">Indian English</option>
                <option value="hindi">Hindi (हिन्दी)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">
                Default Auntie Mode
              </label>
              <select
                value={preferences?.defaultPersonalityMode || 'caring'}
                onChange={(e) =>
                  onUpdatePreferences({
                    defaultPersonalityMode: e.target.value as PersonalityMode,
                  })
                }
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="caring">Caring</option>
                <option value="strict">Strict</option>
                <option value="funny">Funny</option>
                <option value="motivational">Motivational</option>
              </select>
            </div>
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center justify-between gap-4 min-h-[44px] cursor-pointer">
              <span className="text-sm">Nightstand Dark Theme</span>
              <input
                type="checkbox"
                checked={darkMode}
                onChange={onToggleDarkMode}
                className="w-5 h-5 accent-[#D97706]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 min-h-[44px] cursor-pointer">
              <span className="text-sm">
                Allow AI memory of goals &amp; non-repetition history
              </span>
              <input
                type="checkbox"
                checked={preferences?.consentAiMemory ?? true}
                onChange={(e) =>
                  onUpdatePreferences({ consentAiMemory: e.target.checked })
                }
                className="w-5 h-5 accent-[#D97706]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 min-h-[44px] cursor-pointer">
              <span className="text-sm">
                Allow microphone speech verification challenges
              </span>
              <input
                type="checkbox"
                checked={preferences?.consentVoiceRecording ?? true}
                onChange={(e) =>
                  onUpdatePreferences({
                    consentVoiceRecording: e.target.checked,
                  })
                }
                className="w-5 h-5 accent-[#D97706]"
              />
            </label>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Shield className="w-5 h-5 text-amber-600" />
              <h2 className="font-display text-lg font-semibold">
                Offline Phone App &amp; Audio Cache
              </h2>
            </div>
            <span className="font-clock text-xs text-slate-500">
              {cachedBlocksCount} / {alarms.length} ready offline
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Install Smart Alarm onto your home screen and pre-download every routine block’s Auntie WAV file so alarms ring and play even in Airplane Mode.
          </p>

          <PWAInstallButton variant="full" />

          {cacheMessage && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400">
              {cacheMessage}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              disabled={cachingAll || alarms.length === 0}
              onClick={handleCacheAll}
              className="min-h-[44px] px-4 rounded-xl bg-[#1E3A5F] hover:bg-[#162C49] text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>
                {cachingAll
                  ? 'Downloading Offline Audio...'
                  : 'Download All Routine Audio'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleClearCache}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear Cached Audio</span>
            </button>
          </div>
        </section>
      </div>

      {/* Right: Printable QR + Mobile Reliability Checklist */}
      <div className="lg:col-span-5 space-y-6">
        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">
              Away-From-Bed QR Token
            </h2>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Tape this token near your bathroom mirror or kitchen kettle for the QR Scan wake-up challenge.
          </p>
          <div className="bg-slate-50 dark:bg-slate-950 rounded-2xl p-5 border border-slate-200/70 dark:border-slate-800 flex flex-col items-center gap-3">
            {/* Deterministic geometric QR-style matrix SVG */}
            <svg
              viewBox="0 0 21 21"
              className="w-32 h-32 text-slate-900 dark:text-white"
              aria-label="Wake-up challenge QR token"
            >
              <rect width="21" height="21" fill="white" />
              <path
                fill="#0f172a"
                d="M1,1 h7 v7 h-7 z M2,2 v5 h5 v-5 z M3,3 h3 v3 h-3 z M13,1 h7 v7 h-7 z M14,2 v5 h5 v-5 z M15,3 h3 v3 h-3 z M1,13 h7 v7 h-7 z M2,14 v5 h5 v-5 z M3,15 h3 v3 h-3 z M9,2 h2 v2 h-2 z M9,6 h2 v3 h-2 z M10,10 h3 v2 h-3 z M14,10 h2 v2 h-2 z M18,10 h2 v3 h-2 z M10,14 h3 v2 h-3 z M15,14 h4 v2 h-4 z M11,17 h2 v3 h-2 z M16,17 h3 v3 h-3 z"
              />
            </svg>
            <code className="font-clock text-sm font-semibold tracking-wider">
              {qrToken}
            </code>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-3">
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-[#1E3A5F] dark:text-amber-400" />
            <h2 className="font-display text-lg font-semibold">
              Mobile Alarm Reliability Guide
            </h2>
          </div>
          <ul className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <li>
              <strong>Android:</strong> Grant <em>Alarms &amp; reminders</em> (exact alarm permission) and set Battery usage to <em>Unrestricted</em> so OEM sleep killers do not defer wake-up triggers.
            </li>
            <li>
              <strong>iOS:</strong> Enable <em>Time Sensitive Notifications</em> and keep Sleep Focus exceptions active; note that iOS restricts arbitrary background audio wake without supported Alarm/Notification APIs.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
};
