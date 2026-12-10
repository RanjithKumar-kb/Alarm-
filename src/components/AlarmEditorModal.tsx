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

export const AlarmEditorModal: React.FC<AlarmEditorModalProps> = ({
  initialAlarm,
  defaultLanguage,
  defaultMode,
  onClose,
  onSave,
}) => {
  const [label, setLabel] = useState(
    initialAlarm?.label || 'Morning Wake-Up & Warm Water'
  );
  const [routineCategory, setRoutineCategory] = useState<RoutineCategory>(
    initialAlarm?.routineCategory || 'wake_up'
  );
  const [durationMinutes, setDurationMinutes] = useState(
    initialAlarm?.durationMinutes || 30
  );
  const [timeHhmm, setTimeHhmm] = useState(initialAlarm?.timeHhmm || '06:30');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>(
    initialAlarm?.daysOfWeek || [0, 1, 2, 3, 4, 5, 6]
  );
  const [language, setLanguage] = useState<SupportedLanguage>(
    initialAlarm?.language || defaultLanguage
  );
  const [personalityMode, setPersonalityMode] = useState<PersonalityMode>(
    initialAlarm?.personalityMode || defaultMode
  );
  const [challengeType, setChallengeType] = useState<ChallengeType>(
    initialAlarm?.challengeType || 'speak_phrase'
  );
  const [challengeTarget, setChallengeTarget] = useState(
    initialAlarm?.challengeTarget || 'I am awake and ready for my routine'
  );
  const [snoozeLimit, setSnoozeLimit] = useState(initialAlarm?.snoozeLimit ?? 3);
  const [snoozeMinutes, setSnoozeMinutes] = useState(
    initialAlarm?.snoozeMinutes ?? 5
  );
  const [customContext, setCustomContext] = useState(
    initialAlarm?.customContext || ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggleDay = (idx: number) => {
    setDaysOfWeek((prev) => {
      if (prev.includes(idx)) {
        return prev.length > 1 ? prev.filter((d) => d !== idx) : prev;
      }
      return [...prev, idx].sort();
    });
  };

  const handleCategoryChange = (cat: RoutineCategory) => {
    setRoutineCategory(cat);
    if (!initialAlarm) {
      if (cat === 'wake_up') {
        setLabel('Morning Wake-Up & Warm Water');
        setTimeHhmm('06:30');
        setDurationMinutes(30);
      } else if (cat === 'meals_water') {
        setLabel('Lunch & Hydration Break');
        setTimeHhmm('13:00');
        setDurationMinutes(45);
      } else if (cat === 'focus_work') {
        setLabel('Deep Focus & Study Block');
        setTimeHhmm('09:00');
        setDurationMinutes(60);
      } else if (cat === 'fitness') {
        setLabel('Evening Walk & Stretch');
        setTimeHhmm('17:45');
        setDurationMinutes(40);
      } else if (cat === 'medication') {
        setLabel('Vitamins & Medication');
        setTimeHhmm('08:30');
        setDurationMinutes(10);
      } else if (cat === 'wind_down') {
        setLabel('Night Wind-Down & Phone Off');
        setTimeHhmm('22:30');
        setDurationMinutes(20);
      }
    }
  };

  const handleChallengeTypeChange = (next: ChallengeType) => {
    setChallengeType(next);
    if (next === 'photo_object') setChallengeTarget('Coffee mug or water bottle');
    else if (next === 'speak_phrase')
      setChallengeTarget('I am awake and ready for my routine');
    else if (next === 'qr_scan') setChallengeTarget('MORNING-KITCHEN-QR');
    else setChallengeTarget('15 morning steps');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSave(
        {
          label: label.trim(),
          timeHhmm,
          daysOfWeek,
          isEnabled: initialAlarm ? initialAlarm.isEnabled : true,
          snoozeLimit,
          snoozeMinutes,
          personalityMode,
          language,
          challengeType,
          challengeTarget: challengeTarget.trim() || 'I am awake',
          customContext: customContext.trim(),
          routineCategory,
          durationMinutes,
          completedDates: initialAlarm?.completedDates || [],
        },
        initialAlarm?.id
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save routine block.'
      );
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
      aria-label={initialAlarm ? 'Edit Routine Block' : 'Add Routine Block'}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] pb-[env(safe-area-inset-bottom)] flex flex-col overflow-hidden"
      >
        <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3 sm:hidden" />

        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">
            {initialAlarm ? 'Edit Routine Block' : 'New Daily Routine Block'}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Routine Category
              </label>
              <select
                value={routineCategory}
                onChange={(e) =>
                  handleCategoryChange(e.target.value as RoutineCategory)
                }
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="wake_up">Morning Wake-Up</option>
                <option value="meals_water">Meals &amp; Hydration</option>
                <option value="focus_work">Deep Focus &amp; Study</option>
                <option value="fitness">Fitness &amp; Walk</option>
                <option value="medication">Health &amp; Medication</option>
                <option value="wind_down">Night Wind-Down</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Routine Label
              </label>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Morning Walk"
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Phone Time
              </label>
              <input
                type="time"
                required
                value={timeHhmm}
                onChange={(e) => setTimeHhmm(e.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-clock text-lg font-semibold"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Block Duration (min)
              </label>
              <input
                type="number"
                min={5}
                max={240}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-clock text-sm"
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
                <option value="tanglish">Tanglish</option>
                <option value="tamil">Tamil (தமிழ்)</option>
                <option value="english">Indian English</option>
                <option value="hindi">Hindi (हिन्दी)</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Auntie Personality Mode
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Verification Challenge
              </label>
              <select
                value={challengeType}
                onChange={(e) =>
                  handleChallengeTypeChange(e.target.value as ChallengeType)
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="speak_phrase">Speak Wake-Up Phrase</option>
                <option value="photo_object">Photo of Designated Object</option>
                <option value="qr_scan">Scan Away-From-Bed QR</option>
                <option value="movement">Morning Movement Steps</option>
              </select>
            </div>

            <div>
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

          <div className="grid grid-cols-2 gap-4">
            <div>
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
            <div>
              <label className="block text-sm font-medium mb-1.5">
                Snooze Duration (min)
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
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5">
              Custom Routine Context for Auntie
            </label>
            <textarea
              rows={2}
              value={customContext}
              onChange={(e) => setCustomContext(e.target.value)}
              placeholder="e.g. Remind me to drink 500ml water and step away from laptop"
              className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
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
              {saving ? 'Saving...' : 'Save Routine Block'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
