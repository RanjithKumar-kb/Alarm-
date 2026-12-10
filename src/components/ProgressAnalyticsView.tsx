import React from 'react';
import { BarChart3, CheckCircle2, Clock, HardDrive } from 'lucide-react';
import type { AnalyticsSnapshot } from '../types/alarm';

interface ProgressAnalyticsViewProps {
  analytics: AnalyticsSnapshot | null;
}

export const ProgressAnalyticsView: React.FC<ProgressAnalyticsViewProps> = ({
  analytics,
}) => {
  if (!analytics) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-8 text-sm text-slate-500">
        Loading wake-up analytics...
      </div>
    );
  }

  const { summary, sessions, challengeResults, notifications } = analytics;
  const completionRate =
    summary.totalSessions > 0
      ? Math.round((summary.completedSessions / summary.totalSessions) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* 4-column summary strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>Wake-Up Sessions</span>
            <Clock className="w-4 h-4" />
          </div>
          <p className="font-clock text-3xl font-bold mt-2">
            {summary.totalSessions}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>Challenge Pass Rate</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="font-clock text-3xl font-bold mt-2">{completionRate}%</p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>Total Snoozes</span>
            <BarChart3 className="w-4 h-4 text-amber-600" />
          </div>
          <p className="font-clock text-3xl font-bold mt-2">
            {summary.totalSnoozes}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs">
            <span>Offline Audio Cache</span>
            <HardDrive className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" />
          </div>
          <p className="font-clock text-3xl font-bold mt-2">
            {summary.cachedAudioFiles}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 font-clock">
            {(summary.cachedAudioBytes / 1024).toFixed(0)} KB WAV
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <h2 className="font-display text-xl font-semibold">
            Challenge &amp; Wake-Up Log
          </h2>
          {challengeResults.length === 0 && sessions.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">
              No wake-up sessions recorded yet. Use “Test Ring Now” on the Alarms tab to run a live wake-up and challenge cycle.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {challengeResults
                .slice()
                .reverse()
                .map((res) => (
                  <li key={res.id} className="py-3.5 text-sm space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-medium capitalize">
                        {res.challengeType.replace('_', ' ')} · {res.targetSpec}
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          res.passed
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {res.passed ? 'Verified' : 'Emergency Dismissed'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {res.verificationSummary}
                    </p>
                    <p className="text-xs text-slate-400 font-clock">
                      {new Date(res.completedAt).toLocaleString()} · {res.attempts} attempt(s)
                    </p>
                  </li>
                ))}
            </ul>
          )}
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <h2 className="font-display text-xl font-semibold">
            Accountability Alerts
          </h2>
          {notifications.length === 0 ? (
            <p className="text-sm text-slate-500">
              No snooze alerts triggered. Add an accountability contact in Goals to automatically queue WhatsApp reminders when you oversleep.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {notifications.map((n) => (
                <li key={n.id} className="py-3 text-xs space-y-1">
                  <p className="font-medium text-slate-800 dark:text-slate-200">
                    {n.messageBody}
                  </p>
                  <p className="text-slate-400">
                    {n.channel} · {n.deliveryStatus} ·{' '}
                    {new Date(n.createdAt).toLocaleTimeString()}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
