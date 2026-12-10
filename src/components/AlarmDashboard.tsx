import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  Clock,
  Download,
  Edit3,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { AlarmItem, RoutineCategory, UserProfile } from '../types/alarm';

interface AlarmDashboardProps {
  user: UserProfile;
  alarms: AlarmItem[];
  preparingId: string | null;
  pendingSnooze: {
    alarm: AlarmItem;
    ringAtMs: number;
    snoozeCount: number;
  } | null;
  onCancelSnooze: () => void;
  onToggleAlarm: (alarm: AlarmItem) => void;
  onCheckInAlarm: (alarm: AlarmItem, dateKey: string) => void;
  onLoadStarterRoutine: () => void;
  onEditAlarm: (alarm: AlarmItem) => void;
  onDeleteAlarm: (id: string) => void;
  onNewAlarm: () => void;
  onPrepareAudio: (alarm: AlarmItem) => void;
  onRingNow: (alarm: AlarmItem) => void;
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const ROUTINE_CATEGORY_LABELS: Record<RoutineCategory, string> = {
  wake_up: 'Morning Wake-Up',
  meals_water: 'Meals & Hydration',
  focus_work: 'Deep Focus & Study',
  fitness: 'Fitness & Walk',
  medication: 'Health & Medication',
  wind_down: 'Night Wind-Down',
};

const CHALLENGE_NAMES: Record<AlarmItem['challengeType'], string> = {
  speak_phrase: 'Speak Phrase',
  photo_object: 'Photo Verify',
  qr_scan: 'QR Scan',
  movement: 'Movement Steps',
};

const LANG_NAMES: Record<AlarmItem['language'], string> = {
  tanglish: 'Tanglish',
  tamil: 'Tamil',
  english: 'English',
  hindi: 'Hindi',
};

const MODE_NAMES: Record<AlarmItem['personalityMode'], string> = {
  caring: 'Caring',
  strict: 'Strict',
  funny: 'Funny',
  motivational: 'Motivational',
};

function getLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function computeNextOccurrence(alarm: AlarmItem, now: Date): Date | null {
  if (!alarm.isEnabled || alarm.daysOfWeek.length === 0) return null;
  const [hh, mm] = alarm.timeHhmm.split(':').map(Number);
  for (let offset = 0; offset < 8; offset++) {
    const candidate = new Date(now);
    candidate.setDate(now.getDate() + offset);
    candidate.setHours(hh, mm, 0, 0);
    if (
      alarm.daysOfWeek.includes(candidate.getDay()) &&
      candidate.getTime() > now.getTime()
    ) {
      return candidate;
    }
  }
  return null;
}

function formatCountdownHms(targetMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs >= 24) {
    const days = Math.floor(hrs / 24);
    const remH = hrs % 24;
    return `${days}d ${pad(remH)}h ${pad(mins)}m`;
  }
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

function formatDisplayTime(hhmm: string, use24Hour: boolean): string {
  if (use24Hour) return hhmm;
  const [h, m] = hhmm.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export const AlarmDashboard: React.FC<AlarmDashboardProps> = ({
  user,
  alarms,
  preparingId,
  pendingSnooze,
  onCancelSnooze,
  onToggleAlarm,
  onCheckInAlarm,
  onLoadStarterRoutine,
  onEditAlarm,
  onDeleteAlarm,
  onNewAlarm,
  onPrepareAudio,
  onRingNow,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [use24Hour, setUse24Hour] = useState(false);
  const [selectedDay, setSelectedDay] = useState<number | 'all'>(() =>
    new Date().getDay()
  );

  // Live 1-second phone clock ticker
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const todayKey = useMemo(() => getLocalDateKey(now), [now]);
  const todayDayIdx = now.getDay();
  const phoneTimeZone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local Time',
    []
  );

  const liveClockStr = useMemo(() => {
    return now.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: !use24Hour,
    });
  }, [now, use24Hour]);

  const liveDateStr = useMemo(() => {
    return now.toLocaleDateString([], {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
  }, [now]);

  const nextAlarmInfo = useMemo(() => {
    let best: { alarm: AlarmItem; at: Date } | null = null;
    for (const alarm of alarms) {
      const next = computeNextOccurrence(alarm, now);
      if (next && (!best || next.getTime() < best.at.getTime())) {
        best = { alarm, at: next };
      }
    }
    return best;
  }, [alarms, now]);

  const todayRoutineStats = useMemo(() => {
    const todaysBlocks = alarms.filter(
      (a) => a.isEnabled && a.daysOfWeek.includes(todayDayIdx)
    );
    const completedToday = todaysBlocks.filter((a) =>
      a.completedDates?.includes(todayKey)
    ).length;
    return { total: todaysBlocks.length, completed: completedToday };
  }, [alarms, todayDayIdx, todayKey]);

  const filteredAlarms = useMemo(() => {
    const sorted = [...alarms].sort((a, b) =>
      a.timeHhmm.localeCompare(b.timeHhmm)
    );
    if (selectedDay === 'all') return sorted;
    return sorted.filter((a) => a.daysOfWeek.includes(selectedDay));
  }, [alarms, selectedDay]);

  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const getRoutineStatusLabel = (alarm: AlarmItem): string => {
    if (!alarm.isEnabled) return 'Paused';
    if (alarm.completedDates?.includes(todayKey)) return 'Completed today';
    if (!alarm.daysOfWeek.includes(todayDayIdx)) return 'Scheduled other days';
    const [hh, mm] = alarm.timeHhmm.split(':').map(Number);
    const startMin = hh * 60 + mm;
    const endMin = startMin + (alarm.durationMinutes || 30);
    if (nowMinutes >= startMin && nowMinutes <= endMin) return 'Active window now';
    if (nowMinutes < startMin) return 'Upcoming today';
    return 'Earlier today';
  };

  return (
    <div className="space-y-8">
      {/* Active Snooze Countdown Alert Banner */}
      {pendingSnooze && (
        <section className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
              Snoozed: {pendingSnooze.alarm.label} (Snooze #{pendingSnooze.snoozeCount})
            </p>
            <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5 font-clock">
              Auntie calls again in {formatCountdownHms(pendingSnooze.ringAtMs, now.getTime())}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onRingNow(pendingSnooze.alarm)}
              className="min-h-[40px] px-4 rounded-xl bg-[#D97706] text-white text-xs font-semibold"
            >
              Ring Now
            </button>
            <button
              type="button"
              onClick={onCancelSnooze}
              className="min-h-[40px] px-3 rounded-xl border border-amber-300 dark:border-amber-700 text-xs font-medium text-amber-900 dark:text-amber-200"
            >
              Dismiss Snooze
            </button>
          </div>
        </section>
      )}

      {/* Top Hero Row: Actual Phone Time + Next Routine Block */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#1E3A5F] dark:text-amber-400">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Actual Phone Time</span>
                </span>
                <span aria-hidden="true">·</span>
                <span>{liveDateStr}</span>
                <span aria-hidden="true">·</span>
                <span>{phoneTimeZone}</span>
              </div>

              <div className="pt-1 flex flex-wrap items-baseline gap-3">
                <span className="font-clock text-4xl sm:text-5xl font-bold tracking-tight">
                  {liveClockStr}
                </span>
                <button
                  type="button"
                  onClick={() => setUse24Hour((v) => !v)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white underline min-h-[32px]"
                >
                  {use24Hour ? 'Switch to 12h' : 'Switch to 24h'}
                </button>
              </div>

              {nextAlarmInfo ? (
                <p className="pt-2 text-sm text-slate-700 dark:text-slate-200">
                  Next: <strong>{nextAlarmInfo.alarm.label}</strong> at{' '}
                  <span className="font-clock font-semibold">
                    {formatDisplayTime(nextAlarmInfo.alarm.timeHhmm, use24Hour)}
                  </span>{' '}
                  ·{' '}
                  <span className="font-clock text-amber-700 dark:text-amber-400 font-medium">
                    in {formatCountdownHms(nextAlarmInfo.at.getTime(), now.getTime())}
                  </span>
                </p>
              ) : (
                <p className="pt-2 text-sm text-slate-500">
                  No active routine blocks enabled right now.
                </p>
              )}
            </div>

            <div className="hidden sm:block text-right shrink-0">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Today&apos;s Progress
              </p>
              <p className="font-clock text-2xl font-bold mt-0.5">
                {todayRoutineStats.completed}/{todayRoutineStats.total}
              </p>
              <p className="text-xs text-slate-400">blocks done</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {nextAlarmInfo ? (
              <>
                <button
                  type="button"
                  onClick={() => onRingNow(nextAlarmInfo.alarm)}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <BellRing className="w-4 h-4" />
                  <span>Ring Next Block Now</span>
                </button>
                <button
                  type="button"
                  disabled={preparingId === nextAlarmInfo.alarm.id}
                  onClick={() => onPrepareAudio(nextAlarmInfo.alarm)}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {preparingId === nextAlarmInfo.alarm.id
                      ? 'Generating Audio...'
                      : nextAlarmInfo.alarm.cachedAudioAssetId
                        ? 'Refresh Offline Audio'
                        : 'Pre-Cache Offline Audio'}
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onNewAlarm}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1E3A5F] hover:bg-[#162C49] text-white text-sm font-semibold flex items-center gap-2 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Add Routine Block</span>
              </button>
            )}
          </div>
        </div>

        {/* Auntie Daily Routine Companion Card */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src="/src/assets/images/auntie_portrait_1796888454717.jpg"
              alt="Consistent Indian Auntie voice identity portrait"
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold">
                {user.fullName}&apos;s Daily Routine
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Single locked Auntie voice · Triggers on actual phone time
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {nextAlarmInfo?.alarm.cachedDialogueText
              ? `“${nextAlarmInfo.alarm.cachedDialogueText}”`
              : 'Every routine block from wake-up to bedtime stays synced to your phone clock. Pre-cache WAV audio so Auntie speaks even offline.'}
          </p>

          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
            <span>
              {alarms.filter((a) => a.isEnabled).length} active routine blocks
            </span>
            <button
              type="button"
              onClick={onLoadStarterRoutine}
              className="text-amber-700 dark:text-amber-400 font-medium hover:underline flex items-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Add Full-Day Presets</span>
            </button>
          </div>
        </div>
      </section>

      {/* Schedule Filter + Add Button */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setSelectedDay('all')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedDay === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              All Days
            </button>
            {DAY_LABELS.map((day, idx) => (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedDay(idx)}
                className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selectedDay === idx
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                {day}
                {idx === todayDayIdx ? ' · Today' : ''}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onNewAlarm}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E3A5F] hover:bg-[#162C49] text-white text-sm font-medium flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Routine Block</span>
          </button>
        </div>

        {/* Chronological Daily Routine Timeline */}
        {filteredAlarms.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-10 text-center space-y-3">
            <Bell className="w-8 h-8 text-slate-400 mx-auto" />
            <h3 className="font-display text-lg font-semibold">
              No routine blocks scheduled for this day
            </h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Add a custom routine block or load the full dawn-to-night daily routine template.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredAlarms.map((alarm) => {
              const doneToday = Boolean(alarm.completedDates?.includes(todayKey));
              const statusLabel = getRoutineStatusLabel(alarm);
              const categoryLabel =
                ROUTINE_CATEGORY_LABELS[alarm.routineCategory || 'wake_up'];

              return (
                <article
                  key={alarm.id}
                  className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-opacity ${
                    doneToday
                      ? 'border-emerald-200 dark:border-emerald-900/70'
                      : alarm.isEnabled
                        ? 'border-slate-200/90 dark:border-slate-700'
                        : 'border-slate-200/50 dark:border-slate-800/70 opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="font-clock text-2xl sm:text-3xl font-bold tracking-tight">
                          {formatDisplayTime(alarm.timeHhmm, use24Hour)}
                        </span>
                        <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                          {alarm.label}
                        </span>
                      </div>

                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                        {categoryLabel} · {alarm.durationMinutes || 30}m ·{' '}
                        <span
                          className={
                            doneToday
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : statusLabel === 'Active window now'
                                ? 'text-amber-700 dark:text-amber-400 font-medium'
                                : ''
                          }
                        >
                          {statusLabel}
                        </span>
                      </p>

                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {alarm.daysOfWeek.map((d) => DAY_LABELS[d]).join(', ')} ·{' '}
                        {LANG_NAMES[alarm.language]} ·{' '}
                        {MODE_NAMES[alarm.personalityMode]} ·{' '}
                        {CHALLENGE_NAMES[alarm.challengeType]}
                        {alarm.cachedAudioAssetId ? ' · WAV cached' : ''}
                      </p>
                    </div>

                    {/* Accessible >= 44px Switch */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={alarm.isEnabled}
                      aria-label={`Toggle ${alarm.label}`}
                      onClick={() => onToggleAlarm(alarm)}
                      className="min-w-[52px] min-h-[44px] flex items-center justify-end shrink-0"
                    >
                      <span
                        className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center ${
                          alarm.isEnabled
                            ? 'bg-[#D97706] justify-end'
                            : 'bg-slate-300 dark:bg-slate-700 justify-start'
                        }`}
                      >
                        <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
                      </span>
                    </button>
                  </div>

                  {alarm.customContext && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                      Auntie cue: {alarm.customContext}
                    </p>
                  )}

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onCheckInAlarm(alarm, todayKey)}
                        className={`min-h-[40px] px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                          doneToday
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{doneToday ? 'Done Today' : 'Mark Done'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onRingNow(alarm)}
                        className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <BellRing className="w-3.5 h-3.5" />
                        <span>Ring</span>
                      </button>

                      <button
                        type="button"
                        disabled={preparingId === alarm.id}
                        onClick={() => onPrepareAudio(alarm)}
                        className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>
                          {preparingId === alarm.id
                            ? 'Caching...'
                            : alarm.cachedAudioAssetId
                              ? 'Refresh WAV'
                              : 'Cache WAV'}
                        </span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Edit ${alarm.label}`}
                        onClick={() => onEditAlarm(alarm)}
                        className="min-w-[40px] min-h-[40px] rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${alarm.label}`}
                        onClick={() => onDeleteAlarm(alarm.id)}
                        className="min-w-[40px] min-h-[40px] rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
