import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import {
  dbStore,
  GeneratedDialogueRecord,
  PersonalityMode,
  RoutineCategory,
  SupportedLanguage,
} from '../db/store.ts';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const REASONING_MODEL =
  process.env.GEMINI_REASONING_MODEL || 'gemini-3.5-flash-lite';

const DialogueResponseSchema = z.object({
  dialogueText: z.string().min(12).max(900),
  spokenScript: z.string().min(12).max(900),
  emotionalCues: z.array(z.string()).min(1).max(5),
  referencedGoal: z.string(),
  wakeUpMotivationTip: z.string().min(4).max(200),
});

export interface GenerateDialogueInput {
  userId: string;
  alarmId: string | null;
  language: SupportedLanguage;
  personalityMode: PersonalityMode;
  snoozeCount: number;
  alarmLabel?: string;
  customContext?: string;
  currentTimeLabel?: string;
  routineCategory?: RoutineCategory;
}

const ROUTINE_GUIDANCE: Record<RoutineCategory, string> = {
  wake_up:
    'Morning wake-up block: get them out of bed, warm water, fresh air, and starting the morning strong.',
  meals_water:
    'Meal & hydration routine block: remind them to step away from screens, drink water, and eat nutritious food on time.',
  focus_work:
    'Focus & study sprint block: encourage putting distractions aside and settling into deep work.',
  fitness:
    'Movement & fitness block: push them to stretch, lace up shoes, and go for their walk or workout.',
  medication:
    'Health & medication routine block: gentle, caring check-in to take vitamins/medication with water right now.',
  wind_down:
    'Evening wind-down & sleep prep block: tell them to close screens, dim lights, and rest properly for tomorrow.',
};

const LANGUAGE_GUIDANCE: Record<SupportedLanguage, string> = {
  english:
    'Write in natural, warm Indian English (use natural Indian family idioms like "da", "kanna", "beta", "chalo", "arrey" sparingly and authentically without exaggeration).',
  tanglish:
    'Write in natural conversational Tanglish: primarily clean spoken English blended naturally with heartfelt Tamil family phrases transliterated phonetically in clear Latin script (e.g., "Ezhundhiri kanna", "Enna indha late-u", "Filter coffee aarudhu paaru", "Seekiram ready aagu") so pronunciation flows effortlessly.',
  tamil:
    'Write in natural spoken Tamil (தமிழ்) with respectful, affectionate yet firm everyday Chennai/Madurai family phrasing—not stiff literary Tamil. Keep English technical terms clear if needed.',
  hindi:
    'Write in natural conversational Hindi (हिन्दी) as spoken by a loving, strict North Indian auntie ("Utho beta", "Kitni baar snooze karoge?", "Chai thandi ho rahi hai").',
};

const PERSONALITY_GUIDANCE: Record<PersonalityMode, string> = {
  caring:
    'Warm, nurturing, genuinely concerned about health, breakfast, and peaceful morning energy, while still insisting they get out of bed.',
  strict:
    'No-nonsense Indian elder authority. Firm, brisk, reminds them of deadlines and goals, calls out laziness immediately without being cruel.',
  funny:
    'Witty, teasing, dramatic Indian auntie humor (comparing their blanket attachment to a daily serial, joking about neighbours already finishing their walk).',
  motivational:
    'Proud, inspiring coach-auntie energy, reminding them why their big personal goal matters today and cheering them out of bed.',
};

async function withExponentialBackoff<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      // Do not retry auth, invalid argument, or quota exhaustion errors
      if (
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('INVALID_ARGUMENT') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('429')
      ) {
        throw err;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt - 1)));
      }
    }
  }
  throw lastError;
}

function buildFallbackAuntieDialogue(
  input: GenerateDialogueInput,
  userName: string
): {
  dialogueText: string;
  spokenScript: string;
  emotionalCues: string[];
  referencedGoal: string;
  wakeUpMotivationTip: string;
} {
  const name = userName || 'kanna';
  const label = input.alarmLabel || 'Daily Routine';
  const time =
    input.currentTimeLabel ||
    new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  const snoozePrefix =
    input.snoozeCount >= 2
      ? `Already ${input.snoozeCount} snoozes! `
      : input.snoozeCount === 1
        ? 'One snooze done already! '
        : '';

  let text = '';
  if (input.language === 'tamil') {
    text = `${snoozePrefix}${name} கண்ணா, மணி ${time} ஆச்சு! ${label} நேரம் வந்தாச்சு, சீக்கிரம் எழுந்து வெதுவெதுப்பான தண்ணி குடிச்சுட்டு வேலையை ஆரம்பி.`;
  } else if (input.language === 'hindi') {
    text = `${snoozePrefix}${name} beta, ${time} baj gaye hain! ${label} ka time ho gaya hai, chalo utho aur paani peekar shuru karo.`;
  } else if (input.language === 'english') {
    text = `${snoozePrefix}${name}, it is ${time} right now! Time for ${label} — get moving, drink water, and keep your morning promise.`;
  } else {
    text = `${snoozePrefix}${name} kanna, ${time} aayiduchu! ${label} time — phone-ah paathuttu udane start pannu, filter coffee waits for no one!`;
  }

  return {
    dialogueText: text,
    spokenScript: text,
    emotionalCues: [input.personalityMode, 'consistent-auntie'],
    referencedGoal: input.customContext || label,
    wakeUpMotivationTip: 'Drink a glass of warm water and start immediately.',
  };
}

export async function generateAuntieDialogue(
  input: GenerateDialogueInput
): Promise<GeneratedDialogueRecord> {
  const state = dbStore.getState();
  const user = state.users.find((u) => u.id === input.userId);
  if (!user) {
    throw new Error('User not found.');
  }

  const prefs = state.userPreferences.find((p) => p.userId === input.userId);
  const activeGoals = state.userGoals.filter((g) => g.userId === input.userId && g.isActive);
  const recentDialogues = state.generatedDialogues
    .filter((d) => d.userId === input.userId)
    .slice(-8)
    .map((d) => d.dialogueText);

  const recentSessions = state.wakeupSessions
    .filter((s) => s.userId === input.userId)
    .slice(-5);

  const avgSnoozes =
    recentSessions.length > 0
      ? (
          recentSessions.reduce((sum, s) => sum + s.snoozeCount, 0) /
          recentSessions.length
        ).toFixed(1)
      : '0';

  const snoozeEscalation =
    input.snoozeCount === 0
      ? 'Initial ring (first wake-up call).'
      : input.snoozeCount === 1
        ? 'Snooze #1: user hit snooze once. Gently tease or nudge them.'
        : input.snoozeCount === 2
          ? 'Snooze #2: user snoozed TWICE! Escalate firmness noticeably.'
          : `Snooze #${input.snoozeCount}: serial snoozer alert! Auntie is exasperated, dramatic, and refuses to let them sleep any longer.`;

  const routineContext =
    input.routineCategory && ROUTINE_GUIDANCE[input.routineCategory]
      ? ROUTINE_GUIDANCE[input.routineCategory]
      : ROUTINE_GUIDANCE.wake_up;

  const systemInstruction = `You are a single, consistent Indian Auntie voice persona guiding a family member through their daily routine on actual phone time.
Important rules:
1. Keep the exact same warm-yet-strict Indian Auntie identity across all modes, times of day, and languages—only your dialogue phrasing and emotional delivery shift.
2. ${PERSONALITY_GUIDANCE[input.personalityMode]}
3. ${LANGUAGE_GUIDANCE[input.language]}
4. Routine block purpose: ${routineContext}
5. Keep the message between 2 and 4 punchy spoken sentences (roughly 25–55 words) so it plays cleanly as an audio alarm/routine cue.
6. NEVER repeat opening phrases or exact lines from the recent dialogue history provided.
7. Produce both:
   - dialogueText: clean readable text for the screen.
   - spokenScript: clean text optimized for natural Text-to-Speech cadence (proper commas/pauses, clear spelling of Indian names and English words, no markdown, no emojis, no stage brackets).`;

  const promptPayload = {
    userName: user.fullName,
    actualPhoneTime: input.currentTimeLabel || new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    routineBlockLabel: input.alarmLabel || 'Daily Routine Reminder',
    routineCategory: input.routineCategory || 'wake_up',
    customContext: input.customContext || '',
    dailyRoutine: prefs?.consentAiMemory ? prefs.dailyRoutineSummary : '',
    activeGoals: prefs?.consentAiMemory
      ? activeGoals.map((g) => `${g.title} (${g.category}, streak ${g.streakDays}d)`)
      : [],
    historicalAverageSnoozes: avgSnoozes,
    snoozeStatus: snoozeEscalation,
    avoidRepeatingRecentLines: prefs?.consentAiMemory ? recentDialogues : [],
  };

  let validated: z.infer<typeof DialogueResponseSchema>;
  let modelUsed = REASONING_MODEL;

  if (!process.env.GEMINI_API_KEY) {
    validated = buildFallbackAuntieDialogue(input, user.fullName);
    modelUsed = 'local-auntie-fallback';
  } else {
    try {
      const response = await withExponentialBackoff(() =>
        ai.models.generateContent({
          model: REASONING_MODEL,
          contents: `Generate a fresh, personalized Auntie wake-up dialogue using this user context:\n${JSON.stringify(
            promptPayload,
            null,
            2
          )}`,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                dialogueText: {
                  type: Type.STRING,
                  description: 'Displayable wake-up dialogue in the requested language and mode.',
                },
                spokenScript: {
                  type: Type.STRING,
                  description: 'Clean TTS-ready script with natural punctuation pauses, zero emojis or markdown.',
                },
                emotionalCues: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '1 to 3 concise emotional delivery descriptors (e.g. warm, firm, teasing).',
                },
                referencedGoal: {
                  type: Type.STRING,
                  description: 'The personal goal or routine woven into this message, or empty string.',
                },
                wakeUpMotivationTip: {
                  type: Type.STRING,
                  description: 'One short actionable immediate step (e.g. Drink a glass of warm water).',
                },
              },
              required: [
                'dialogueText',
                'spokenScript',
                'emotionalCues',
                'referencedGoal',
                'wakeUpMotivationTip',
              ],
            },
          },
        })
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Gemini returned an empty dialogue response.');
      }

      const parsedJson = JSON.parse(rawText);
      validated = DialogueResponseSchema.parse(parsedJson);
    } catch {
      validated = buildFallbackAuntieDialogue(input, user.fullName);
      modelUsed = 'local-auntie-fallback';
    }
  }

  const dialogueHash = crypto
    .createHash('sha256')
    .update(validated.spokenScript.trim())
    .digest('hex');

  const record: GeneratedDialogueRecord = {
    id: crypto.randomUUID(),
    userId: input.userId,
    alarmId: input.alarmId,
    language: input.language,
    personalityMode: input.personalityMode,
    snoozeCount: input.snoozeCount,
    dialogueText: validated.dialogueText.trim(),
    spokenScript: validated.spokenScript.trim(),
    emotionalCues: validated.emotionalCues,
    referencedGoal: validated.referencedGoal,
    reasoningModel: modelUsed,
    dialogueHash,
    createdAt: new Date().toISOString(),
  };

  state.generatedDialogues.push(record);
  if (state.generatedDialogues.length > 500) {
    state.generatedDialogues = state.generatedDialogues.slice(-500);
  }
  dbStore.save();

  return record;
}
