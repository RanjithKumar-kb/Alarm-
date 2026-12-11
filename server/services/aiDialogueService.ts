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
  dialogueText: z.string().min(8).max(900),
  spokenScript: z.string().min(8).max(900),
  emotionalCues: z.array(z.string()).min(1).max(5),
  referencedGoal: z.string(),
  wakeUpMotivationTip: z.string().min(2).max(200),
});

const ExtractedAlarmSchema = z.object({
  label: z.string().min(2).max(80),
  customMessage: z.string().min(2).max(300),
  timeHhmm: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1),
  language: z.enum(['tamil', 'english']),
  routineCategory: z.enum([
    'wake_up',
    'meals_water',
    'focus_work',
    'fitness',
    'medication',
    'wind_down',
  ]),
  spokenAlarmMessage: z.string().min(8).max(600),
});

export interface ExtractCustomAlarmInput {
  prompt: string;
  preferredLanguage?: 'tamil' | 'english';
  personalityMode?: PersonalityMode;
  userName: string | null;
  isGuest: boolean;
  defaultTimeHhmm?: string;
}

export interface ExtractedCustomAlarmResult {
  label: string;
  customMessage: string;
  timeHhmm: string;
  daysOfWeek: number[];
  language: 'tamil' | 'english';
  personalityMode: PersonalityMode;
  routineCategory: RoutineCategory;
  spokenAlarmMessage: string;
  extractedBy: 'ai' | 'local';
}

export interface GenerateDialogueInput {
  userId: string;
  alarmId: string | null;
  language: SupportedLanguage;
  personalityMode: PersonalityMode;
  snoozeCount: number;
  alarmLabel?: string;
  customContext?: string;
  explicitSpokenScript?: string;
  currentTimeLabel?: string;
  routineCategory?: RoutineCategory;
}

const ROUTINE_GUIDANCE: Record<RoutineCategory, string> = {
  wake_up: 'Wake-up alarm cue focused specifically on the user request.',
  meals_water: 'Meal or hydration reminder focused specifically on the user request.',
  focus_work: 'Focus, work, meeting, or study reminder focused specifically on the user request.',
  fitness: 'Walk, exercise, or fitness reminder focused specifically on the user request.',
  medication: 'Medicine, tablet, or health reminder focused specifically on the user request.',
  wind_down: 'Evening or bedtime reminder focused specifically on the user request.',
};

const LANGUAGE_GUIDANCE: Record<SupportedLanguage, string> = {
  english:
    'Write strictly in clear, natural, warm Indian English. Easy to pronounce aloud.',
  tanglish:
    'Write in natural conversational Tanglish (English blended with clear phonetic Tamil phrases in Latin script).',
  tamil:
    'Write strictly in natural everyday spoken Tamil (தமிழ் script) that sounds clear, warm, and conversational when read aloud.',
  hindi:
    'Write strictly in natural conversational Hindi (हिन्दी script).',
};

const PERSONALITY_GUIDANCE: Record<PersonalityMode, string> = {
  caring: 'Warm, caring, gentle, and reassuring while still making sure the task gets done.',
  strict: 'Firm, direct, urgent, no-excuses tone that motivates immediate action without being rude.',
  funny: 'Light, playful, gently teasing humor that puts a smile on the face while reminding about the exact task.',
  motivational: 'Uplifting, encouraging, confident tone cheering them to start right away.',
};

function hasTamilScript(text: string): boolean {
  return /[\u0B80-\u0BFF]/.test(text);
}

function defaultUpcomingTime(fallback?: string): string {
  if (fallback && /^([01]\d|2[0-3]):[0-5]\d$/.test(fallback)) {
    return fallback;
  }
  const d = new Date(Date.now() + 5 * 60_000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function format12HourLabel(hhmm: string, lang: 'tamil' | 'english'): string {
  const [h, m] = hhmm.split(':').map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const minStr = m === 0 ? '' : `:${String(m).padStart(2, '0')}`;
  if (lang === 'tamil') {
    const period =
      h < 12 ? 'காலை' : h < 16 ? 'மதியம்' : h < 20 ? 'மாலை' : 'இரவு';
    return `${period} ${h12}${minStr} மணி`;
  }
  const period = h >= 12 ? 'PM' : 'AM';
  return `${h12}${minStr} ${period}`;
}

function parseTimeFromPrompt(prompt: string, fallback?: string): { timeHhmm: string; stripped: string } {
  let stripped = prompt.trim();

  // Tamil time period keywords + optional hour[:min]
  const tamilTimeRe = /(அதிகாலை|காலை|மதியம்|பிற்பகல்|மாலை|இரவு|நள்ளிரவு)\s*(\d{1,2})(?::(\d{2}))?\s*(?:மணிக்கு|மணி|மணியளவில்)?/;
  const tamilMatch = stripped.match(tamilTimeRe);
  if (tamilMatch) {
    const period = tamilMatch[1];
    let hour = Number(tamilMatch[2]);
    const min = tamilMatch[3] ? Number(tamilMatch[3]) : 0;
    if (hour >= 0 && hour <= 23 && min >= 0 && min <= 59) {
      if ((period === 'மதியம்' || period === 'பிற்பகல்') && hour < 12) hour += 12;
      if ((period === 'மாலை' || period === 'இரவு') && hour < 12) hour += 12;
      if ((period === 'அதிகாலை' || period === 'காலை' || period === 'நள்ளிரவு') && hour === 12) hour = 0;
      stripped = stripped.replace(tamilMatch[0], ' ').trim();
      return {
        timeHhmm: `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
        stripped,
      };
    }
  }

  // English 12-hour format: "at 7:15 am", "7 pm", "6.30am"
  const ampmRe = /\b(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i;
  const ampmMatch = stripped.match(ampmRe);
  if (ampmMatch) {
    let hour = Number(ampmMatch[1]);
    const min = ampmMatch[2] ? Number(ampmMatch[2]) : 0;
    const isPm = ampmMatch[3].toLowerCase().startsWith('p');
    if (hour >= 1 && hour <= 12 && min >= 0 && min <= 59) {
      if (isPm && hour < 12) hour += 12;
      if (!isPm && hour === 12) hour = 0;
      stripped = stripped.replace(ampmMatch[0], ' ').trim();
      return {
        timeHhmm: `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
        stripped,
      };
    }
  }

  // 24-hour format: "at 18:30", "06:45"
  const h24Re = /\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/i;
  const h24Match = stripped.match(h24Re);
  if (h24Match) {
    const hour = Number(h24Match[1]);
    const min = Number(h24Match[2]);
    stripped = stripped.replace(h24Match[0], ' ').trim();
    return {
      timeHhmm: `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
      stripped,
    };
  }

  // Tamil bare "6 மணிக்கு"
  const tamilManiRe = /(\d{1,2})(?::(\d{2}))?\s*(?:மணிக்கு|மணி)/;
  const tamilManiMatch = stripped.match(tamilManiRe);
  if (tamilManiMatch) {
    const hour = Number(tamilManiMatch[1]);
    const min = tamilManiMatch[2] ? Number(tamilManiMatch[2]) : 0;
    if (hour >= 0 && hour <= 23 && min >= 0 && min <= 59) {
      stripped = stripped.replace(tamilManiMatch[0], ' ').trim();
      return {
        timeHhmm: `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
        stripped,
      };
    }
  }

  return { timeHhmm: defaultUpcomingTime(fallback), stripped };
}

function parseDaysFromPrompt(prompt: string): number[] {
  const lower = prompt.toLowerCase();
  if (/\bweekdays?\b/.test(lower)) return [1, 2, 3, 4, 5];
  if (/\bweekends?\b/.test(lower)) return [0, 6];
  const dayMap: Array<[RegExp, number]> = [
    [/\b(sun|sunday)\b|ஞாயிறு|ஞாயிற்று/, 0],
    [/\b(mon|monday)\b|திங்கள்|திங்கட்/, 1],
    [/\b(tue|tues|tuesday)\b|செவ்வாய்/, 2],
    [/\b(wed|wednesday)\b|புதன்/, 3],
    [/\b(thu|thur|thurs|thursday)\b|வியாழன்/, 4],
    [/\b(fri|friday)\b|வெள்ளி/, 5],
    [/\b(sat|saturday)\b|சனி/, 6],
  ];
  const matched = dayMap.filter(([re]) => re.test(lower)).map(([, idx]) => idx);
  if (matched.length > 0) return Array.from(new Set(matched)).sort();
  return [0, 1, 2, 3, 4, 5, 6];
}

function inferCategory(prompt: string): RoutineCategory {
  const lower = prompt.toLowerCase();
  if (/tablet|medicine|pill|vitamin|bp|sugar|doctor|மருந்து|மாத்திரை/.test(lower)) {
    return 'medication';
  }
  if (/walk|gym|run|jog|yoga|exercise|workout|stretch|நடை|உடற்பயிற்சி|யோகா/.test(lower)) {
    return 'fitness';
  }
  if (/lunch|dinner|breakfast|eat|food|water|milk|coffee|tea|drink|சாப்பிட|உணவு|தண்ணீர்|தண்ணி|காபி|பால்/.test(lower)) {
    return 'meals_water';
  }
  if (/sleep|bed|night|phone off|rest|தூங்க|இரவு/.test(lower)) {
    return 'wind_down';
  }
  if (/wake|morning|get up|alarm to wake|எழுந்திரு|எழுப்பு/.test(lower)) {
    return 'wake_up';
  }
  return 'focus_work';
}

function cleanTaskText(raw: string, lang: 'tamil' | 'english'): string {
  let task = raw
    .replace(/\b(please|set an alarm|set alarm|create alarm|remind me|alarm for|wake me up to|every\s*day|daily|tomorrow|today|every\s+weekday|weekdays|weekends)\b/gi, ' ')
    .replace(/(நாளை|இன்று|தினமும்|தினம்|எனக்கு|அலாரம்\s*வை|அலாரம்|நினைவூட்டு|நினைவுபடுத்து|சொல்லு)/g, ' ')
    .replace(/^\s*(to|for|about|that|on|at|,|-|:)+\s*/i, '')
    .replace(/\s*(,|-|:)+\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!task) {
    task = lang === 'tamil' ? 'உங்கள் முக்கிய வேலை' : 'your scheduled task';
  }
  return task.slice(0, 260);
}

/**
 * Removes unintended hardcoded personal/pet names if the user is in guest mode.
 */
export function enforceGuestNoName(text: string): string {
  return text
    .replace(/\b(karthik|priya|arjun|kanna|kannaa|beta|da|pa|machan|thambi|chellam)\b[!,.\s]*/gi, '')
    .replace(/(கார்த்திக்|கண்ணா|பாப்பா|தம்பி|டேய்)[!,.\s]*/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,.\s-]+/, '')
    .trim();
}

export function buildCustomSpokenMessage(params: {
  customMessage: string;
  timeHhmm: string;
  language: SupportedLanguage;
  personalityMode: PersonalityMode;
  userName: string | null;
  isGuest: boolean;
  snoozeCount?: number;
}): string {
  const effectiveName = !params.isGuest && params.userName?.trim()
    ? params.userName.trim()
    : null;
  const task = params.customMessage.trim();
  const isTamil = params.language === 'tamil';
  const timeText = format12HourLabel(params.timeHhmm, isTamil ? 'tamil' : 'english');
  const snooze = params.snoozeCount || 0;

  if (isTamil) {
    const greeting = effectiveName
      ? `${effectiveName}, `
      : 'வணக்கம்! ';
    const snoozeLine =
      snooze >= 2
        ? `${snooze} முறை ஸ்னூஸ் செய்துவிட்டீர்கள்! உடனே கவனியுங்கள். `
        : snooze === 1
          ? 'ஒரு முறை ஸ்னூஸ் செய்துவிட்டீர்கள்! '
          : '';
    const ending =
      params.personalityMode === 'strict'
        ? 'தாமதிக்காமல் இப்போதே செய்யுங்கள்!'
        : params.personalityMode === 'funny'
          ? 'இனியும் தள்ளிப் போட வேண்டாம், சிரித்துக்கொண்டே இப்போதே ஆரம்பியுங்கள்!'
          : params.personalityMode === 'motivational'
            ? 'இப்போதே தொடங்குங்கள், சிறப்பாக செய்து முடிக்கலாம்!'
            : 'மறக்காமல் இப்போதே செய்யுங்கள்.';
    const raw = `${greeting}${snoozeLine}இப்போது நேரம் ${timeText}. ${task} — ${ending}`;
    return effectiveName ? raw : enforceGuestNoName(raw);
  }

  if (params.language === 'hindi') {
    const greeting = effectiveName ? `${effectiveName}, ` : 'नमस्ते! ';
    const snoozeLine =
      snooze > 0 ? `${snooze} बार स्नूज़ हो चुका है। ` : '';
    const raw = `${greeting}${snoozeLine}अभी ${params.timeHhmm} बज गए हैं। याद दिलाना है: ${task}। कृपया अभी शुरू करें।`;
    return effectiveName ? raw : enforceGuestNoName(raw);
  }

  const greeting = effectiveName ? `${effectiveName}, ` : 'Hello! ';
  const snoozeLine =
    snooze >= 2
      ? `You have already snoozed ${snooze} times. `
      : snooze === 1
        ? 'That was one snooze already. '
        : '';
  const ending =
    params.personalityMode === 'strict'
      ? 'No more delays — take care of this right now.'
      : params.personalityMode === 'funny'
        ? 'No hiding from this reminder — hop up and get it done!'
        : params.personalityMode === 'motivational'
          ? 'You have got this — start right now and feel great.'
          : 'Please take a moment to do this right now.';

  const raw = `${greeting}${snoozeLine}It is ${timeText}. Time to ${task}. ${ending}`;
  return effectiveName ? raw : enforceGuestNoName(raw);
}

export function extractCustomAlarmFallback(
  input: ExtractCustomAlarmInput
): ExtractedCustomAlarmResult {
  const detectedLang: 'tamil' | 'english' = hasTamilScript(input.prompt)
    ? 'tamil'
    : input.preferredLanguage === 'tamil'
      ? 'tamil'
      : 'english';
  const mode: PersonalityMode = input.personalityMode || 'caring';
  const { timeHhmm, stripped } = parseTimeFromPrompt(
    input.prompt,
    input.defaultTimeHhmm
  );
  const daysOfWeek = parseDaysFromPrompt(input.prompt);
  const routineCategory = inferCategory(input.prompt);
  const customMessage = cleanTaskText(stripped, detectedLang);
  const label =
    customMessage.length > 52
      ? `${customMessage.slice(0, 49).trim()}...`
      : customMessage.charAt(0).toUpperCase() + customMessage.slice(1);

  const spokenAlarmMessage = buildCustomSpokenMessage({
    customMessage,
    timeHhmm,
    language: detectedLang,
    personalityMode: mode,
    userName: input.userName,
    isGuest: input.isGuest,
    snoozeCount: 0,
  });

  return {
    label,
    customMessage,
    timeHhmm,
    daysOfWeek,
    language: detectedLang,
    personalityMode: mode,
    routineCategory,
    spokenAlarmMessage,
    extractedBy: 'local',
  };
}

async function withExponentialBackoff<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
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

export async function extractCustomAlarmWithAI(
  input: ExtractCustomAlarmInput
): Promise<ExtractedCustomAlarmResult> {
  const fallback = extractCustomAlarmFallback(input);
  if (!process.env.GEMINI_API_KEY) {
    return fallback;
  }

  const effectiveName =
    !input.isGuest && input.userName?.trim() ? input.userName.trim() : null;
  const targetLang: 'tamil' | 'english' = hasTamilScript(input.prompt)
    ? 'tamil'
    : input.preferredLanguage === 'tamil'
      ? 'tamil'
      : 'english';
  const mode: PersonalityMode = input.personalityMode || 'caring';

  const nameRule = effectiveName
    ? `The user IS signed in and their name is "${effectiveName}". You MUST mention "${effectiveName}" naturally inside spokenAlarmMessage.`
    : `The user is NOT signed in (GUEST mode). You MUST NOT include ANY personal name, nickname, or pet name (no Karthik, Priya, Arjun, kanna, beta, da, pa, thambi, dear friend's name, etc.) anywhere in label, customMessage, or spokenAlarmMessage. Start neutrally (e.g., "Hello! It is..." or "வணக்கம்! இப்போது நேரம்...").`;

  const langRule =
    targetLang === 'tamil'
      ? 'Output label, customMessage, and spokenAlarmMessage in clear, natural spoken Tamil (தமிழ் script). If the user typed Tamil meaning in English letters and chose Tamil, write natural spoken Tamil script.'
      : 'Output label, customMessage, and spokenAlarmMessage in clear, natural Indian English.';

  const systemInstruction = `You extract structured alarm instructions from a user's free-form message and write a unique custom voice alarm script specifically for what they asked.
Rules:
1. Extract the EXACT reminder/task from the user's message — do NOT substitute generic morning wake-up advice like warm water or coffee unless the user actually wrote that.
2. ${nameRule}
3. ${langRule}
4. Tone for spokenAlarmMessage: ${PERSONALITY_GUIDANCE[mode]}
5. Keep spokenAlarmMessage to 1 to 3 crisp spoken sentences (14–42 words), with natural punctuation and NO emojis, NO markdown, NO stage directions.
6. If no time is specified in the prompt, use defaultTimeHhmm ("${fallback.timeHhmm}"). Format timeHhmm strictly as 24-hour "HH:MM".
7. daysOfWeek uses 0=Sunday .. 6=Saturday. If unspecified, use [0,1,2,3,4,5,6].`;

  try {
    const response = await withExponentialBackoff(() =>
      ai.models.generateContent({
        model: REASONING_MODEL,
        contents: JSON.stringify({
          userPrompt: input.prompt.trim(),
          preferredLanguage: targetLang,
          personalityMode: mode,
          isGuest: input.isGuest,
          userName: effectiveName,
          defaultTimeHhmm: fallback.timeHhmm,
        }),
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              label: {
                type: Type.STRING,
                description: 'Short concise alarm title describing the extracted task.',
              },
              customMessage: {
                type: Type.STRING,
                description: 'The exact extracted task/reminder the user wants to be alarmed about.',
              },
              timeHhmm: {
                type: Type.STRING,
                description: '24-hour alarm time formatted as HH:MM.',
              },
              daysOfWeek: {
                type: Type.ARRAY,
                items: { type: Type.INTEGER },
                description: 'Day indices 0 (Sun) through 6 (Sat).',
              },
              language: {
                type: Type.STRING,
                enum: ['tamil', 'english'],
              },
              routineCategory: {
                type: Type.STRING,
                enum: [
                  'wake_up',
                  'meals_water',
                  'focus_work',
                  'fitness',
                  'medication',
                  'wind_down',
                ],
              },
              spokenAlarmMessage: {
                type: Type.STRING,
                description: 'Exact voice script to read aloud when the alarm rings.',
              },
            },
            required: [
              'label',
              'customMessage',
              'timeHhmm',
              'daysOfWeek',
              'language',
              'routineCategory',
              'spokenAlarmMessage',
            ],
          },
        },
      })
    );

    const parsed = ExtractedAlarmSchema.parse(JSON.parse((response.text ?? '{}').trim()));
    let spoken = parsed.spokenAlarmMessage.trim();
    if (!effectiveName) {
      spoken = enforceGuestNoName(spoken);
    } else if (!spoken.toLowerCase().includes(effectiveName.toLowerCase())) {
      spoken = `${effectiveName}, ${spoken}`;
    }

    return {
      label: parsed.label.trim(),
      customMessage: parsed.customMessage.trim(),
      timeHhmm: parsed.timeHhmm,
      daysOfWeek: Array.from(new Set(parsed.daysOfWeek)).sort(),
      language: parsed.language,
      personalityMode: mode,
      routineCategory: parsed.routineCategory,
      spokenAlarmMessage: spoken,
      extractedBy: 'ai',
    };
  } catch {
    return fallback;
  }
}

export async function generateAuntieDialogue(
  input: GenerateDialogueInput
): Promise<GeneratedDialogueRecord> {
  const state = dbStore.getState();
  const user = state.users.find((u) => u.id === input.userId);
  if (!user) {
    throw new Error('User not found.');
  }

  const isGuest = Boolean(user.isGuest) || !user.fullName.trim();
  const effectiveName = isGuest ? null : user.fullName.trim();

  // If the user explicitly provided an extracted/edited spoken script for an initial ring, preserve it verbatim
  if (input.snoozeCount === 0 && input.explicitSpokenScript?.trim()) {
    let script = input.explicitSpokenScript.trim();
    if (isGuest) {
      script = enforceGuestNoName(script);
    } else if (
      effectiveName &&
      !script.toLowerCase().includes(effectiveName.toLowerCase())
    ) {
      script = `${effectiveName}, ${script}`;
    }

    const dialogueHash = crypto
      .createHash('sha256')
      .update(script)
      .digest('hex');

    const record: GeneratedDialogueRecord = {
      id: crypto.randomUUID(),
      userId: input.userId,
      alarmId: input.alarmId,
      language: input.language,
      personalityMode: input.personalityMode,
      snoozeCount: 0,
      dialogueText: script,
      spokenScript: script,
      emotionalCues: [input.personalityMode, 'custom-alarm'],
      referencedGoal: input.customContext || input.alarmLabel || '',
      reasoningModel: 'custom-script',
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

  const prefs = state.userPreferences.find((p) => p.userId === input.userId);
  const customTask = (input.customContext || input.alarmLabel || '').trim();
  const timeLabel =
    input.currentTimeLabel ||
    new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

  const buildFallback = () => {
    const text = buildCustomSpokenMessage({
      customMessage:
        customTask ||
        (input.language === 'tamil'
          ? 'உங்கள் அலாரம் நேரம்'
          : 'check your reminder'),
      timeHhmm: /^([01]\d|2[0-3]):[0-5]\d$/.test(timeLabel)
        ? timeLabel
        : defaultUpcomingTime(),
      language: input.language,
      personalityMode: input.personalityMode,
      userName: effectiveName,
      isGuest,
      snoozeCount: input.snoozeCount,
    });
    return {
      dialogueText: text,
      spokenScript: text,
      emotionalCues: [input.personalityMode, 'custom-alarm'],
      referencedGoal: customTask,
      wakeUpMotivationTip: customTask || 'Start now.',
    };
  };

  const recentDialogues = state.generatedDialogues
    .filter((d) => d.userId === input.userId)
    .slice(-6)
    .map((d) => d.dialogueText);

  const snoozeEscalation =
    input.snoozeCount === 0
      ? 'Initial ring (first alarm call).'
      : input.snoozeCount === 1
        ? 'Snooze #1: user snoozed once. Gently push them to do the exact task now.'
        : input.snoozeCount === 2
          ? 'Snooze #2: user snoozed twice. Escalate urgency around the exact task.'
          : `Snooze #${input.snoozeCount}: repeated snoozing. Firm, urgent nudge to complete the exact task immediately.`;

  const routineContext =
    input.routineCategory && ROUTINE_GUIDANCE[input.routineCategory]
      ? ROUTINE_GUIDANCE[input.routineCategory]
      : ROUTINE_GUIDANCE.focus_work;

  const nameInstruction = effectiveName
    ? `The user IS signed in as "${effectiveName}". You MUST explicitly address "${effectiveName}" by name in both dialogueText and spokenScript.`
    : `The user is NOT signed in (GUEST MODE). NEVER call or mention ANY personal name, nickname, or pet name (no Karthik, Priya, kanna, beta, da, pa, thambi, etc.). Start politely without any name (e.g., "Hello! It is..." or "வணக்கம்!").`;

  const systemInstruction = `You are a single, consistent warm Indian Auntie voice delivering a CUSTOM alarm message requested by the user.
Important rules:
1. ${nameInstruction}
2. Focus DIRECTLY and SPECIFICALLY on the user's custom alarm message/title below. Do NOT give generic boilerplate about warm water, filter coffee, or morning walk unless the user's custom message asks for it.
3. Tone: ${PERSONALITY_GUIDANCE[input.personalityMode]}
4. Language: ${LANGUAGE_GUIDANCE[input.language]}
5. Context: ${routineContext}
6. Keep the message concise (1 to 3 crisp spoken sentences, 15–45 words).
7. Do NOT repeat lines from recentDialogues.
8. spokenScript must have clean punctuation with NO emojis, NO markdown, and NO bracketed stage notes.`;

  const promptPayload = {
    isGuest,
    userName: effectiveName,
    alarmTime: timeLabel,
    alarmTitle: input.alarmLabel || 'Custom Alarm',
    customAlarmMessage: customTask,
    snoozeStatus: snoozeEscalation,
    avoidRepeatingRecentLines: !isGuest && prefs?.consentAiMemory ? recentDialogues : [],
  };

  let validated: z.infer<typeof DialogueResponseSchema>;
  let modelUsed = REASONING_MODEL;

  if (!process.env.GEMINI_API_KEY) {
    validated = buildFallback();
    modelUsed = 'local-custom-builder';
  } else {
    try {
      const response = await withExponentialBackoff(() =>
        ai.models.generateContent({
          model: REASONING_MODEL,
          contents: `Write a unique spoken voice alarm strictly about this custom reminder:\n${JSON.stringify(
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
                dialogueText: { type: Type.STRING },
                spokenScript: { type: Type.STRING },
                emotionalCues: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                referencedGoal: { type: Type.STRING },
                wakeUpMotivationTip: { type: Type.STRING },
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
        throw new Error('Empty response');
      }
      validated = DialogueResponseSchema.parse(JSON.parse(rawText));
      if (isGuest) {
        validated.dialogueText = enforceGuestNoName(validated.dialogueText);
        validated.spokenScript = enforceGuestNoName(validated.spokenScript);
      } else if (effectiveName) {
        if (!validated.dialogueText.toLowerCase().includes(effectiveName.toLowerCase())) {
          validated.dialogueText = `${effectiveName}, ${validated.dialogueText}`;
        }
        if (!validated.spokenScript.toLowerCase().includes(effectiveName.toLowerCase())) {
          validated.spokenScript = `${effectiveName}, ${validated.spokenScript}`;
        }
      }
    } catch {
      validated = buildFallback();
      modelUsed = 'local-custom-builder';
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
