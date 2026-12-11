import React, { useState } from 'react';
import { BellPlus, Check, Loader2, Sparkles, UserCheck, UserX } from 'lucide-react';
import type {
  ExtractedAlarmDraft,
  PersonalityMode,
  UserProfile,
} from '../types/alarm';

interface CustomAlarmComposerProps {
  user: UserProfile;
  defaultLanguage: 'tamil' | 'english';
  defaultMode: PersonalityMode;
  onExtract: (payload: {
    prompt: string;
    preferredLanguage: 'tamil' | 'english';
    personalityMode: PersonalityMode;
  }) => Promise<ExtractedAlarmDraft>;
  onCreateFromDraft: (draft: ExtractedAlarmDraft) => Promise<void>;
}

const TAMIL_SCRIPT_REGEX = /[\u0B80-\u0BFF]/;

const DAYS = [
  { idx: 1, short: 'Mon' },
  { idx: 2, short: 'Tue' },
  { idx: 3, short: 'Wed' },
  { idx: 4, short: 'Thu' },
  { idx: 5, short: 'Fri' },
  { idx: 6, short: 'Sat' },
  { idx: 0, short: 'Sun' },
];

const TONES: Array<{ value: PersonalityMode; label: string }> = [
  { value: 'caring', label: 'Caring' },
  { value: 'strict', label: 'Strict' },
  { value: 'funny', label: 'Funny' },
  { value: 'motivational', label: 'Motivational' },
];

export const CustomAlarmComposer: React.FC<CustomAlarmComposerProps> = ({
  user,
  defaultLanguage,
  defaultMode,
  onExtract,
  onCreateFromDraft,
}) => {
  const [prompt, setPrompt] = useState('');
  const [language, setLanguage] = useState<'tamil' | 'english'>(defaultLanguage);
  const [personalityMode, setPersonalityMode] =
    useState<PersonalityMode>(defaultMode);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<ExtractedAlarmDraft | null>(null);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');

  const isGuest = Boolean(user.isGuest) || !user.fullName.trim();

  const handlePromptChange = (value: string) => {
    setPrompt(value);
    setSavedNotice('');
    if (TAMIL_SCRIPT_REGEX.test(value) && language !== 'tamil') {
      setLanguage('tamil');
    }
  };

  const handleExtractOnly = async () => {
    const clean = prompt.trim();
    if (clean.length < 2) {
      setError(
        language === 'tamil'
          ? 'அலாரம் செய்தியை தமிழில் அல்லது ஆங்கிலத்தில் உள்ளிடவும்.'
          : 'Type what you want the alarm to remind you about.'
      );
      return;
    }
    setError('');
    setSavedNotice('');
    setExtracting(true);
    try {
      const extracted = await onExtract({
        prompt: clean,
        preferredLanguage: language,
        personalityMode,
      });
      setDraft(extracted);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not extract alarm details.'
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleQuickCreate = async () => {
    const clean = prompt.trim();
    if (clean.length < 2) {
      setError(
        language === 'tamil'
          ? 'அலாரம் செய்தியை தமிழில் அல்லது ஆங்கிலத்தில் உள்ளிடவும்.'
          : 'Type what you want the alarm to remind you about.'
      );
      return;
    }
    setError('');
    setSavedNotice('');
    setSaving(true);
    try {
      const extracted = await onExtract({
        prompt: clean,
        preferredLanguage: language,
        personalityMode,
      });
      await onCreateFromDraft(extracted);
      setPrompt('');
      setDraft(null);
      setSavedNotice(
        extracted.language === 'tamil'
          ? `"${extracted.label}" (${extracted.timeHhmm}) குரல் அலாரம் சேமிக்கப்பட்டது.`
          : `Saved custom voice alarm "${extracted.label}" for ${extracted.timeHhmm}.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not create custom alarm.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setError('');
    setSaving(true);
    try {
      await onCreateFromDraft(draft);
      setSavedNotice(
        draft.language === 'tamil'
          ? `"${draft.label}" (${draft.timeHhmm}) குரல் அலாரம் சேமிக்கப்பட்டது.`
          : `Saved custom voice alarm "${draft.label}" for ${draft.timeHhmm}.`
      );
      setPrompt('');
      setDraft(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save custom alarm.'
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleDraftDay = (idx: number) => {
    if (!draft) return;
    const exists = draft.daysOfWeek.includes(idx);
    const next = exists
      ? draft.daysOfWeek.length > 1
        ? draft.daysOfWeek.filter((d) => d !== idx)
        : draft.daysOfWeek
      : [...draft.daysOfWeek, idx].sort();
    setDraft({ ...draft, daysOfWeek: next });
  };

  return (
    <section
      aria-label="Create Custom AI Voice Alarm"
      className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-7 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-semibold tracking-tight flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#D97706] shrink-0" />
            <span>Create Custom Voice Alarm</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Type any reminder in English or Tamil. AI extracts the time and message and turns it into spoken alarm audio.
          </p>
        </div>

        {/* Language Toggle */}
        <div
          className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 shrink-0"
          role="group"
          aria-label="Alarm language"
        >
          <button
            type="button"
            onClick={() => setLanguage('english')}
            className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
              language === 'english'
                ? 'bg-[#1E3A5F] text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => setLanguage('tamil')}
            className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
              language === 'tamil'
                ? 'bg-[#1E3A5F] text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            தமிழ் (Tamil)
          </button>
        </div>
      </div>

      <div className="space-y-3">
        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => handlePromptChange(e.target.value)}
          placeholder={
            language === 'tamil'
              ? 'எ.கா. காலை 6:30 மணிக்கு மருந்து சாப்பிடவும் அம்மாவுக்கு போன் பண்ணவும் நினைவூட்டு'
              : 'e.g. Remind me at 7:15 AM to call mom and take my morning tablet'
          }
          className="w-full p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">
              Tone:
            </span>
            {TONES.map((tone) => (
              <button
                key={tone.value}
                type="button"
                onClick={() => setPersonalityMode(tone.value)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-medium border transition-colors ${
                  personalityMode === tone.value
                    ? 'bg-amber-50 dark:bg-amber-950/50 border-[#D97706] text-amber-800 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {tone.label}
              </button>
            ))}
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            {isGuest ? (
              <>
                <UserX className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Guest mode · No name will be mentioned</span>
              </>
            ) : (
              <>
                <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  AI will mention <strong>{user.fullName}</strong> in this alarm
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={extracting || saving}
            onClick={handleQuickCreate}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white text-sm font-semibold flex items-center gap-2 transition-colors disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <BellPlus className="w-4 h-4" />
            )}
            <span>{saving ? 'Creating Voice Alarm...' : 'Create Voice Alarm'}</span>
          </button>

          <button
            type="button"
            disabled={extracting || saving}
            onClick={handleExtractOnly}
            className="min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium flex items-center gap-2 transition-colors disabled:opacity-60"
          >
            {extracting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4 text-[#D97706]" />
            )}
            <span>{extracting ? 'Extracting...' : 'Extract & Review'}</span>
          </button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs sm:text-sm text-red-700 dark:text-red-300"
        >
          {error}
        </p>
      )}

      {savedNotice && (
        <p className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </p>
      )}

      {/* Editable AI Extraction Review Panel */}
      {draft && (
        <form
          onSubmit={handleSaveDraft}
          className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Review Extracted Alarm
            </h3>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white underline"
            >
              Clear
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium mb-1">Time</label>
              <input
                type="time"
                required
                value={draft.timeHhmm}
                onChange={(e) => setDraft({ ...draft, timeHhmm: e.target.value })}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-clock text-base font-semibold"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Alarm Title</label>
              <input
                type="text"
                required
                value={draft.label}
                onChange={(e) => setDraft({ ...draft, label: e.target.value })}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5">Repeat Days</label>
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map((d) => {
                const active = draft.daysOfWeek.includes(d.idx);
                return (
                  <button
                    key={d.idx}
                    type="button"
                    onClick={() => toggleDraftDay(d.idx)}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors ${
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

          <div>
            <label className="block text-xs font-medium mb-1">
              Extracted Reminder
            </label>
            <input
              type="text"
              required
              value={draft.customMessage}
              onChange={(e) =>
                setDraft({ ...draft, customMessage: e.target.value })
              }
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">
              Spoken Alarm Script (played aloud when ringing)
            </label>
            <textarea
              rows={2}
              required
              value={draft.spokenAlarmMessage}
              onChange={(e) =>
                setDraft({ ...draft, spokenAlarmMessage: e.target.value })
              }
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white text-xs sm:text-sm font-semibold flex items-center gap-2 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>{saving ? 'Saving...' : 'Save & Generate Voice Alarm'}</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
