import React, { useState } from 'react';
import { X } from 'lucide-react';
import type {
  AlarmItem,
  ChallengeType,
  PersonalityMode,
  RoutineCategory,
  SupportedLanguage,
} from '../types/alarm';

interface AlarmEditorModalProps {
  initialAlarm: AlarmItem | null;
  defaultLanguage: SupportedLanguage;
  defaultMode: PersonalityMode;
  onClose: () => void;
  onSave: (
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
  ) => Promise<void>;
}

const DAYS = [
  { idx: 1, short: 'M' },
  { idx: 2, short: 'T' },
  { idx: 3, short: 'W' },
  { idx: 4, short: 'T' },
  { idx: 5, short: 'F' },
  { idx: 6, short: 'S' },
  { idx: 0, short: 'S' },
];

const TAMIL_SCRIPT_REGEX = /[\u0B80-\u0BFF]/;

function getDefaultTime(): string {
  const next = new Date(Date.now() + 5 * 60_000);
  return `${String(next.getHours()).padStart(2, '0')}:${String(next.getMinutes()).padStart(2, '0')}`;
}

export const AlarmEditorModal: React.FC<AlarmEditorModalProps> = ({
  initialAlarm,
  defaultLanguage,
  defaultMode,
  onClose,
  onSave,
}) => {
  const initialLang: SupportedLanguage =
    initialAlarm?.language ||
    (defaultLanguage === 'tamil' ? 'tamil' : 'english');

  const [label, setLabel] = useState(initialAlarm?.label || '');
  const [customContext, setCustomContext] = useState(
    initialAlarm?.customContext || ''
  );
  const [spokenScript, setSpokenScript] = useState(
    initialAlarm?.spokenScript || initialAlarm?.cachedDialogueText || ''
  );
  const [routineCategory, setRoutineCategory] = useState<RoutineCategory>(
    initialAlarm?.routineCategory || 'focus_work'
  );
  const [timeHhmm, setTimeHhmm] = useState(
    initialAlarm?.timeHhmm || getDefaultTime()
  );
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>(
    initialAlarm?.daysOfWeek || [0, 1, 2, 3, 4, 5, 6]
  );
  const [language, setLanguage] = useState<SupportedLanguage>(initialLang);
  const [personalityMode, setPersonalityMode] = useState<PersonalityMode>(
    initialAlarm?.personalityMode || defaultMode
  );
  const [challengeType, setChallengeType] = useState<ChallengeType>(
    initialAlarm?.challengeType || 'speak_phrase'
  );
  const [challengeTarget, setChallengeTarget] = useState(
    initialAlarm?.challengeTarget || 'I am awake and ready'
  );
  const [snoozeLimit, setSnoozeLimit] = useState(initialAlarm?.snoozeLimit ?? 3);
  const [snoozeMinutes, setSnoozeMinutes] = useState(
    initialAlarm?.snoozeMinutes ?? 5
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const showLegacyLangOption =
    initialAlarm?.language === 'tanglish' || initialAlarm?.language === 'hindi';

  const toggleDay = (idx: number) => {
    setDaysOfWeek((prev) => {
      if (prev.includes(idx)) {
        return prev.length > 1 ? prev.filter((d) => d !== idx) : prev;
      }
      return [...prev, idx].sort();
    });
  };

  const handleContextChange = (val: string) => {
    setCustomContext(val);
    if (TAMIL_SCRIPT_REGEX.test(val) && language !== 'tamil') {
      setLanguage('tamil');
    }
  };

  const handleChallengeTypeChange = (next: ChallengeType) => {
    setChallengeType(next);
    if (next === 'photo_object') setChallengeTarget('Water bottle or coffee mug');
    else if (next === 'speak_phrase') setChallengeTarget('I am awake and ready');
    else if (next === 'qr_scan') setChallengeTarget('MORNING-KITCHEN-QR');
    else setChallengeTarget('15 steps');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanContext = customContext.trim();
    const cleanLabel =
      label.trim() || cleanContext.slice(0, 56) || 'Custom Alarm';
    if (!cleanContext && !label.trim()) {
      setError('Please enter a title or reminder message for this alarm.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const scriptTrimmed = spokenScript.trim();
      const unchangedScript =
        initialAlarm &&
        scriptTrimmed ===
          (initialAlarm.spokenScript || initialAlarm.cachedDialogueText || '').trim();
      const coreChanged =
        initialAlarm &&
        (initialAlarm.customContext !== cleanContext ||
          initialAlarm.label !== cleanLabel ||
          initialAlarm.language !== language ||
          initialAlarm.personalityMode !== personalityMode ||
          initialAlarm.timeHhmm !== timeHhmm);

      await onSave(
        {
          label: cleanLabel,
          timeHhmm,
          daysOfWeek,
          isEnabled: initialAlarm ? initialAlarm.isEnabled : true,
          snoozeLimit,
          snoozeMinutes,
          personalityMode,
          language,
          challengeType,
          challengeTarget: challengeTarget.trim() || 'I am awake and ready',
          customContext: cleanContext || cleanLabel,
          spokenScript:
            unchangedScript && coreChanged
              ? undefined
              : scriptTrimmed || undefined,
          routineCategory,
          durationMinutes: initialAlarm?.durationMinutes || 30,
          completedDates: initialAlarm?.completedDates || [],
        },
        initialAlarm?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save alarm.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={initialAlarm ? 'Edit Custom Alarm' : 'New Custom Alarm'}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] pb-[env(safe-area-inset-bottom)] flex flex-col overflow-hidden"
      >
        <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3 sm:hidden" />

        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">
            {initialAlarm ? 'Edit Custom Alarm' : 'New Custom Alarm'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium mb-1.5">
              What should this alarm remind you?
            </label>
            <textarea
              rows={2}
              required
              value={customContext}
              onChange={(e) => handleContextChange(e.target.value)}
              placeholder={
                language === 'tamil'
                  ? 'எ.கா. மருந்து சாப்பிடவும் தண்ணீர் குடிக்கவும்'
                  : 'e.g. Call mom and take my evening tablet'
              }
              className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Alarm Title
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={
                  language === 'tamil'
                    ? 'எ.கா. மருந்து நினைவூட்டல்'
                    : 'e.g. Evening Tablet'
                }
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Phone Time
              </label>
              <input
                type="time"
                required
                value={timeHhmm}
                onChange={(e) => setTimeHhmm(e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-clock text-lg font-semibold"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium mb-2">Repeat Days</label>
            <div className="flex items-center justify-between gap-1.5">
              {DAYS.map((d) => {
                const active = daysOfWeek.includes(d.idx);
                return (
                  <button
                    key={d.idx}
                    type="button"
                    onClick={() => toggleDay(d.idx)}
                    className={`min-w-[42px] min-h-[44px] flex-1 rounded-xl text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-[#1E3A5F] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1.5">Language</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="english">English</option>
                <option value="tamil">தமிழ் (Tamil)</option>
                {showLegacyLangOption && initialAlarm?.language === 'tanglish' && (
                  <option value="tanglish">Tanglish</option>
                )}
                {showLegacyLangOption && initialAlarm?.language === 'hindi' && (
                  <option value="hindi">Hindi (हिन्दी)</option>
                )}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Voice Tone
              </label>
              <select
                value={personalityMode}
                onChange={(e) =>
                  setPersonalityMode(e.target.value as PersonalityMode)
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="caring">Caring</option>
                <option value="strict">Strict</option>
                <option value="funny">Funny</option>
                <option value="motivational">Motivational</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5">
              Custom Spoken Script (optional)
            </label>
            <textarea
              rows={2}
              value={spokenScript}
              onChange={(e) => setSpokenScript(e.target.value)}
              placeholder="Leave blank to let AI craft the spoken script automatically from your reminder above."
              className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1.5">Category</label>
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
                <option value="meals_water">Meals &amp; Water</option>
                <option value="fitness">Walk &amp; Exercise</option>
                <option value="wind_down">Evening / Sleep</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Dismissal Challenge
              </label>
              <select
                value={challengeType}
                onChange={(e) =>
                  handleChallengeTypeChange(e.target.value as ChallengeType)
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="speak_phrase">Speak Phrase</option>
                <option value="photo_object">Photo of Object</option>
                <option value="qr_scan">Scan QR Code</option>
                <option value="movement">Movement Steps</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-1">
              <label className="block text-sm font-medium mb-1.5">
                Max Snoozes
              </label>
              <input
                type="number"
                min={0}
                max={10}
                value={snoozeLimit}
                onChange={(e) => setSnoozeLimit(Number(e.target.value))}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-clock text-sm"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-sm font-medium mb-1.5">
                Snooze (min)
              </label>
              <input
                type="number"
                min={1}
                max={30}
                value={snoozeMinutes}
                onChange={(e) => setSnoozeMinutes(Number(e.target.value))}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-clock text-sm"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-sm font-medium mb-1.5">
                Challenge Target
              </label>
              <input
                type="text"
                value={challengeTarget}
                onChange={(e) => setChallengeTarget(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[48px] px-6 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-semibold text-sm disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Custom Alarm'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
