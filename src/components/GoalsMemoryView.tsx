import React, { useState } from 'react';
import { Check, Plus, Trash2, Users } from 'lucide-react';
import type {
  AccountabilityContact,
  GeneratedDialogue,
  UserGoal,
  UserPreferences,
} from '../types/alarm';

interface GoalsMemoryViewProps {
  goals: UserGoal[];
  preferences: UserPreferences | null;
  contacts: AccountabilityContact[];
  recentDialogues: GeneratedDialogue[];
  onCreateGoal: (payload: {
    title: string;
    category: UserGoal['category'];
    targetFrequency: string;
    priority: number;
  }) => Promise<void>;
  onToggleGoal: (goal: UserGoal) => Promise<void>;
  onDeleteGoal: (id: string) => Promise<void>;
  onSaveRoutine: (routine: string, wakeTargetTime: string) => Promise<void>;
  onCreateContact: (payload: {
    contactName: string;
    relationship: string;
    phoneE164: string;
    notifyAfterSnoozes: number;
  }) => Promise<void>;
  onDeleteContact: (id: string) => Promise<void>;
}

export const GoalsMemoryView: React.FC<GoalsMemoryViewProps> = ({
  goals,
  preferences,
  contacts,
  recentDialogues,
  onCreateGoal,
  onToggleGoal,
  onDeleteGoal,
  onSaveRoutine,
  onCreateContact,
  onDeleteContact,
}) => {
  const [goalTitle, setGoalTitle] = useState('');
  const [goalCategory, setGoalCategory] =
    useState<UserGoal['category']>('health');
  const [routine, setRoutine] = useState(
    preferences?.dailyRoutineSummary || ''
  );
  const [wakeTarget, setWakeTarget] = useState(
    preferences?.wakeTargetTime || '06:30'
  );
  const [routineSaved, setRoutineSaved] = useState(false);

  const [contactName, setContactName] = useState('');
  const [relationship, setRelationship] = useState('Mother');
  const [phoneE164, setPhoneE164] = useState('');
  const [notifyAfter, setNotifyAfter] = useState(3);

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    await onCreateGoal({
      title: goalTitle.trim(),
      category: goalCategory,
      targetFrequency: 'daily',
      priority: 1,
    });
    setGoalTitle('');
  };

  const handleSaveRoutineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveRoutine(routine, wakeTarget);
    setRoutineSaved(true);
    setTimeout(() => setRoutineSaved(false), 2500);
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim() || !phoneE164.trim()) return;
    await onCreateContact({
      contactName: contactName.trim(),
      relationship: relationship.trim(),
      phoneE164: phoneE164.trim(),
      notifyAfterSnoozes: notifyAfter,
    });
    setContactName('');
    setPhoneE164('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Personal Goals & Routine */}
      <div className="lg:col-span-7 space-y-6">
        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-5">
          <div>
            <h1 className="font-display text-2xl font-semibold">
              Personal Goals
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Auntie weaves your active goals into morning wake-up dialogues.
            </p>
          </div>

          <form onSubmit={handleAddGoal} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              required
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              placeholder="Add a morning goal (e.g. 5K run, DSA practice)"
              className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <select
              value={goalCategory}
              onChange={(e) =>
                setGoalCategory(e.target.value as UserGoal['category'])
              }
              className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="health">Health</option>
              <option value="study">Study</option>
              <option value="career">Career</option>
              <option value="mindfulness">Mindfulness</option>
              <option value="family">Family</option>
            </select>
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl bg-[#1E3A5F] text-white text-sm font-medium flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Goal</span>
            </button>
          </form>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {goals.map((goal) => (
              <li
                key={goal.id}
                className="py-3.5 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onToggleGoal(goal)}
                  className="flex items-center gap-3 text-left min-h-[44px] flex-1"
                >
                  <span
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                      goal.isActive
                        ? 'bg-[#D97706] border-[#D97706] text-white'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {goal.isActive && <Check className="w-3.5 h-3.5" />}
                  </span>
                  <div>
                    <p
                      className={`text-sm font-medium ${
                        !goal.isActive ? 'line-through text-slate-400' : ''
                      }`}
                    >
                      {goal.title}
                    </p>
                    <p className="text-xs text-slate-500">
                      {goal.category} · {goal.targetFrequency} · {goal.streakDays} day streak
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${goal.title}`}
                  onClick={() => onDeleteGoal(goal.id)}
                  className="min-w-[44px] min-h-[44px] rounded-xl text-slate-400 hover:text-red-600 flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold">
            Daily Routine Memory
          </h2>
          <form onSubmit={handleSaveRoutineSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">
                  Wake Target
                </label>
                <input
                  type="time"
                  value={wakeTarget}
                  onChange={(e) => setWakeTarget(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-clock text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">
                  Routine Summary
                </label>
                <input
                  type="text"
                  value={routine}
                  onChange={(e) => setRoutine(e.target.value)}
                  placeholder="Describe your morning schedule..."
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-emerald-700 dark:text-emerald-400">
                {routineSaved ? 'Routine saved to Auntie memory.' : ''}
              </span>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-[#1E3A5F] text-white text-sm font-medium"
              >
                Save Routine
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Right: Accountability Contacts & Dialogue Memory */}
      <div className="lg:col-span-5 space-y-6">
        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-amber-600" />
            <h2 className="font-display text-lg font-semibold">
              Accountability Contacts
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Queue a WhatsApp wake-up alert if you repeatedly snooze past your threshold.
          </p>

          <form onSubmit={handleAddContact} className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Contact name"
                className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <input
                type="text"
                required
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                placeholder="Relationship"
                className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="tel"
                required
                value={phoneE164}
                onChange={(e) => setPhoneE164(e.target.value)}
                placeholder="+919876543210"
                className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-clock"
              />
              <select
                value={notifyAfter}
                onChange={(e) => setNotifyAfter(Number(e.target.value))}
                className="min-h-[42px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value={2}>After 2 snoozes</option>
                <option value={3}>After 3 snoozes</option>
                <option value={4}>After 4 snoozes</option>
              </select>
              <button
                type="submit"
                className="min-h-[42px] px-3.5 rounded-xl bg-[#D97706] text-white text-xs font-semibold shrink-0"
              >
                Add
              </button>
            </div>
          </form>

          {contacts.length > 0 && (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 pt-2">
              {contacts.map((c) => (
                <li
                  key={c.id}
                  className="py-2.5 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-medium">
                      {c.contactName} · {c.relationship}
                    </p>
                    <p className="text-slate-500 font-clock">
                      {c.phoneE164} · Alert at {c.notifyAfterSnoozes} snoozes
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteContact(c.id)}
                    className="min-w-[40px] min-h-[40px] text-slate-400 hover:text-red-600 flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-3">
          <h2 className="font-display text-lg font-semibold">
            Recent Dialogue Memory
          </h2>
          {recentDialogues.length === 0 ? (
            <p className="text-xs text-slate-500">
              No dialogues generated yet. Audition Auntie in the Voice tab or pre-cache an alarm.
            </p>
          ) : (
            <ul className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {recentDialogues.slice(0, 6).map((dlg) => (
                <li
                  key={dlg.id}
                  className="text-xs pb-3 border-b border-slate-100 dark:border-slate-800 last:border-0"
                >
                  <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                    “{dlg.dialogueText}”
                  </p>
                  <p className="text-slate-400 mt-1">
                    {dlg.language} · {dlg.personalityMode} · Snooze #{dlg.snoozeCount}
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
