import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import express, { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import { dbStore, UserRecord } from './server/db/store.ts';
import {
  claimFirstAdminPasscode,
  createStarterRoutineAlarms,
  hashPassword,
  isAdminPasscodeConfigured,
  seedStarterWorkspaceForUser,
  signSessionToken,
  verifyAdminPasscode,
  verifyPassword,
  verifySessionToken,
} from './server/services/authService.ts';
import {
  extractCustomAlarmWithAI,
  generateAuntieDialogue,
  REASONING_MODEL,
} from './server/services/aiDialogueService.ts';
import { synthesizeAuntieSpeech } from './server/services/voiceService.ts';
import {
  computeTokenOverlap,
  verifyPhotoChallenge,
  verifySpokenPhraseAudio,
} from './server/services/challengeService.ts';
import { VoiceConfigurationRecord } from './server/config/voiceConfig.ts';

interface AuthedRequest extends Request {
  authUser?: UserRecord;
}

const PORT = Number(process.env.PORT) || 3000;

// Simple in-memory rate limiter per IP
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimiter(maxPerMinute: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > maxPerMinute) {
      return res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
      });
    }
    return next();
  };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    return res.status(401).json({ error: 'Session expired or invalid.' });
  }
  const user = dbStore.getState().users.find((u) => u.id === payload.userId);
  if (!user) {
    return res.status(401).json({ error: 'User account not found.' });
  }
  req.authUser = user;
  return next();
}

function sanitizeUser(user: UserRecord) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    isGuest: Boolean(user.isGuest),
    role: user.role,
    onboardingCompleted: user.onboardingCompleted,
    createdAt: user.createdAt,
  };
}

const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
  fullName: z.string().min(1).max(80),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const ProfileUpdateSchema = z.object({
  fullName: z.string().min(1).max(80).optional(),
  onboardingCompleted: z.boolean().optional(),
  preferredLanguage: z.enum(['tamil', 'english', 'tanglish', 'hindi']).optional(),
  defaultPersonalityMode: z
    .enum(['caring', 'strict', 'funny', 'motivational'])
    .optional(),
  dailyRoutineSummary: z.string().max(500).optional(),
  wakeTargetTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  sleepTargetTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  consentAiMemory: z.boolean().optional(),
  consentVoiceRecording: z.boolean().optional(),
});

const GoalCreateSchema = z.object({
  title: z.string().min(2).max(160),
  category: z.enum(['health', 'career', 'study', 'mindfulness', 'family']),
  targetFrequency: z.string().min(1).max(40).default('daily'),
  priority: z.number().int().min(1).max(5).default(2),
});

const AlarmUpsertSchema = z.object({
  label: z.string().min(1).max(80),
  timeHhmm: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1),
  isEnabled: z.boolean().default(true),
  snoozeLimit: z.number().int().min(0).max(10).default(3),
  snoozeMinutes: z.number().int().min(1).max(30).default(5),
  personalityMode: z
    .enum(['caring', 'strict', 'funny', 'motivational'])
    .default('caring'),
  language: z.enum(['tamil', 'english', 'tanglish', 'hindi']).default('english'),
  challengeType: z
    .enum(['qr_scan', 'photo_object', 'movement', 'speak_phrase'])
    .default('speak_phrase'),
  challengeTarget: z.string().min(1).max(120).default('I am awake and ready'),
  customContext: z.string().max(300).default(''),
  spokenScript: z.string().max(600).optional(),
  routineCategory: z
    .enum([
      'wake_up',
      'meals_water',
      'focus_work',
      'fitness',
      'medication',
      'wind_down',
    ])
    .default('wake_up'),
  durationMinutes: z.number().int().min(5).max(240).default(30),
});

const ExtractAlarmSchema = z.object({
  prompt: z.string().min(2).max(400),
  preferredLanguage: z.enum(['tamil', 'english']).optional(),
  personalityMode: z
    .enum(['caring', 'strict', 'funny', 'motivational'])
    .optional(),
  defaultTimeHhmm: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
});

const VoicePreviewSchema = z.object({
  language: z.enum(['tamil', 'english', 'tanglish', 'hindi']),
  personalityMode: z.enum(['caring', 'strict', 'funny', 'motivational']),
  snoozeCount: z.number().int().min(0).max(10).default(0),
  customContext: z.string().max(300).optional(),
  alarmLabel: z.string().max(80).optional(),
  currentTimeLabel: z.string().max(30).optional(),
  routineCategory: z
    .enum([
      'wake_up',
      'meals_water',
      'focus_work',
      'fitness',
      'medication',
      'wind_down',
    ])
    .optional(),
});

const AdminVoiceUpdateSchema = z.object({
  passcode: z.string().min(4).max(128),
  provider: z.enum(['sarvam', 'gemini-tts']),
  modelId: z.string().min(2).max(100),
  speakerId: z.string().min(2).max(100),
  pace: z.number().min(0.75).max(1.3).default(1.0),
  voicePersonaDescription: z.string().min(10).max(600),
});

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '10mb' }));

  // Allow Capacitor Android WebView origins (https://localhost / capacitor://localhost)
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    const allowedOrigins = new Set(
      [
        'https://localhost',
        'http://localhost',
        'capacitor://localhost',
        'http://127.0.0.1:3000',
        process.env.APP_URL?.trim(),
      ].filter(Boolean) as string[]
    );
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader(
        'Access-Control-Allow-Methods',
        'GET, POST, PATCH, PUT, DELETE, OPTIONS'
      );
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization'
      );
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  });

  app.get('/api/health', (_req, res) => {
    const activeVoice = dbStore.getActiveVoiceConfig();
    res.json({
      ok: true,
      reasoningModel: REASONING_MODEL,
      voiceConfigVersion: activeVoice.configVersion,
      voiceProvider: activeVoice.provider,
    });
  });

  // --- AUTHENTICATION ---
  app.post('/api/auth/register', rateLimiter(20), (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid registration details.' });
    }
    const email = parsed.data.email.trim().toLowerCase();
    const state = dbStore.getState();
    if (state.users.some((u) => u.email === email)) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const now = new Date().toISOString();
    const user: UserRecord = {
      id: crypto.randomUUID(),
      email,
      passwordHash: hashPassword(parsed.data.password),
      fullName: parsed.data.fullName.trim(),
      role: state.users.length === 0 ? 'admin' : 'user',
      onboardingCompleted: false,
      createdAt: now,
      updatedAt: now,
    };
    state.users.push(user);
    dbStore.save();
    seedStarterWorkspaceForUser(user.id, user.fullName, { isGuest: false });
    const token = signSessionToken(user);
    return res.status(201).json({ token, user: sanitizeUser(user) });
  });

  app.post('/api/auth/login', rateLimiter(25), (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Valid email and password are required.' });
    }
    const email = parsed.data.email.trim().toLowerCase();
    const user = dbStore.getState().users.find((u) => u.email === email);
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }
    const token = signSessionToken(user);
    return res.json({ token, user: sanitizeUser(user) });
  });

  app.post('/api/auth/guest', rateLimiter(25), (req, res) => {
    const preferredLanguage =
      req.body?.preferredLanguage === 'tamil' ? 'tamil' : 'english';
    const state = dbStore.getState();
    const guestEmail = 'guest.member@smartalarm.local';
    let user = state.users.find((u) => u.email === guestEmail);
    const now = new Date().toISOString();
    if (!user) {
      user = {
        id: crypto.randomUUID(),
        email: guestEmail,
        passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
        fullName: '',
        isGuest: true,
        role: state.users.length === 0 ? 'admin' : 'user',
        onboardingCompleted: true,
        createdAt: now,
        updatedAt: now,
      };
      state.users.push(user);
      dbStore.save();
      seedStarterWorkspaceForUser(user.id, '', {
        isGuest: true,
        preferredLanguage,
      });
    } else if (!user.isGuest || user.fullName !== '') {
      user.isGuest = true;
      user.fullName = '';
      user.updatedAt = now;
      dbStore.save();
    }
    const token = signSessionToken(user);
    return res.json({ token, user: sanitizeUser(user) });
  });

  app.post('/api/auth/demo', rateLimiter(20), (req, res) => {
    const nameInput =
      typeof req.body?.fullName === 'string' && req.body.fullName.trim()
        ? req.body.fullName.trim().slice(0, 60)
        : '';
    const isGuest = !nameInput;
    const state = dbStore.getState();
    const demoEmail = isGuest
      ? 'guest.member@smartalarm.local'
      : 'demo.member@smartalarm.local';
    let user = state.users.find((u) => u.email === demoEmail);
    const now = new Date().toISOString();
    if (!user) {
      user = {
        id: crypto.randomUUID(),
        email: demoEmail,
        passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
        fullName: nameInput,
        isGuest,
        role: state.users.length === 0 ? 'admin' : 'user',
        onboardingCompleted: true,
        createdAt: now,
        updatedAt: now,
      };
      state.users.push(user);
      dbStore.save();
      seedStarterWorkspaceForUser(user.id, user.fullName, { isGuest });
    } else if (isGuest) {
      user.isGuest = true;
      user.fullName = '';
      user.updatedAt = now;
      dbStore.save();
    }
    const token = signSessionToken(user);
    return res.json({ token, user: sanitizeUser(user) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    return res.json({ user: sanitizeUser(req.authUser!) });
  });

  // --- PROFILE & PREFERENCES ---
  app.get('/api/profile', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const state = dbStore.getState();
    const prefs = state.userPreferences.find((p) => p.userId === user.id) || null;
    const subscription =
      state.subscriptions.find((s) => s.userId === user.id) || null;
    return res.json({
      user: sanitizeUser(user),
      preferences: prefs,
      subscription,
    });
  });

  app.put('/api/profile', requireAuth, (req: AuthedRequest, res) => {
    const parsed = ProfileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid profile settings.' });
    }
    const user = req.authUser!;
    const state = dbStore.getState();
    const now = new Date().toISOString();

    if (parsed.data.fullName !== undefined) {
      user.fullName = parsed.data.fullName.trim();
    }
    if (parsed.data.onboardingCompleted !== undefined) {
      user.onboardingCompleted = parsed.data.onboardingCompleted;
    }
    user.updatedAt = now;

    let prefs = state.userPreferences.find((p) => p.userId === user.id);
    if (!prefs) {
      prefs = {
        id: crypto.randomUUID(),
        userId: user.id,
        preferredLanguage: 'english',
        defaultPersonalityMode: 'caring',
        dailyRoutineSummary: '',
        wakeTargetTime: '06:30',
        sleepTargetTime: '22:30',
        consentAiMemory: true,
        consentVoiceRecording: true,
        updatedAt: now,
      };
      state.userPreferences.push(prefs);
    }

    if (parsed.data.preferredLanguage !== undefined) {
      prefs.preferredLanguage = parsed.data.preferredLanguage;
    }
    if (parsed.data.defaultPersonalityMode !== undefined) {
      prefs.defaultPersonalityMode = parsed.data.defaultPersonalityMode;
    }
    if (parsed.data.dailyRoutineSummary !== undefined) {
      prefs.dailyRoutineSummary = parsed.data.dailyRoutineSummary;
    }
    if (parsed.data.wakeTargetTime !== undefined) {
      prefs.wakeTargetTime = parsed.data.wakeTargetTime;
    }
    if (parsed.data.sleepTargetTime !== undefined) {
      prefs.sleepTargetTime = parsed.data.sleepTargetTime;
    }
    if (parsed.data.consentAiMemory !== undefined) {
      prefs.consentAiMemory = parsed.data.consentAiMemory;
    }
    if (parsed.data.consentVoiceRecording !== undefined) {
      prefs.consentVoiceRecording = parsed.data.consentVoiceRecording;
    }
    prefs.updatedAt = now;

    dbStore.save();
    return res.json({ user: sanitizeUser(user), preferences: prefs });
  });

  // --- GOALS ---
  app.get('/api/goals', requireAuth, (req: AuthedRequest, res) => {
    const goals = dbStore
      .getState()
      .userGoals.filter((g) => g.userId === req.authUser!.id);
    return res.json({ goals });
  });

  app.post('/api/goals', requireAuth, (req: AuthedRequest, res) => {
    const parsed = GoalCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid goal fields.' });
    }
    const goal = {
      id: crypto.randomUUID(),
      userId: req.authUser!.id,
      title: parsed.data.title.trim(),
      category: parsed.data.category,
      targetFrequency: parsed.data.targetFrequency,
      priority: parsed.data.priority,
      isActive: true,
      streakDays: 0,
      createdAt: new Date().toISOString(),
    };
    dbStore.getState().userGoals.push(goal);
    dbStore.save();
    return res.status(201).json({ goal });
  });

  app.patch('/api/goals/:id', requireAuth, (req: AuthedRequest, res) => {
    const goal = dbStore
      .getState()
      .userGoals.find(
        (g) => g.id === req.params.id && g.userId === req.authUser!.id
      );
    if (!goal) {
      return res.status(404).json({ error: 'Goal not found.' });
    }
    if (typeof req.body?.isActive === 'boolean') {
      goal.isActive = req.body.isActive;
    }
    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      goal.title = req.body.title.trim().slice(0, 160);
    }
    dbStore.save();
    return res.json({ goal });
  });

  app.delete('/api/goals/:id', requireAuth, (req: AuthedRequest, res) => {
    const state = dbStore.getState();
    const before = state.userGoals.length;
    state.userGoals = state.userGoals.filter(
      (g) => !(g.id === req.params.id && g.userId === req.authUser!.id)
    );
    if (state.userGoals.length === before) {
      return res.status(404).json({ error: 'Goal not found.' });
    }
    dbStore.save();
    return res.json({ deleted: true });
  });

  // --- ALARMS ---
  app.get('/api/alarms', requireAuth, (req: AuthedRequest, res) => {
    const state = dbStore.getState();
    const alarms = state.alarms
      .filter((a) => a.userId === req.authUser!.id)
      .map((alarm) => {
        const dialogue = alarm.cachedDialogueId
          ? state.generatedDialogues.find((d) => d.id === alarm.cachedDialogueId) || null
          : null;
        const audio = alarm.cachedAudioAssetId
          ? state.audioAssets.find((a) => a.id === alarm.cachedAudioAssetId) || null
          : null;
        return {
          ...alarm,
          cachedDialogueText: dialogue?.dialogueText || alarm.spokenScript || null,
          cachedAudioUrl:
            audio && fs.existsSync(audio.storagePath)
              ? `/api/audio/${audio.id}`
              : null,
        };
      });
    return res.json({ alarms });
  });

  app.post(
    '/api/alarms/extract',
    requireAuth,
    rateLimiter(30),
    async (req: AuthedRequest, res) => {
      const parsed = ExtractAlarmSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ error: 'Please type a short alarm message in English or Tamil.' });
      }
      try {
        const user = req.authUser!;
        const isGuest = Boolean(user.isGuest) || !user.fullName.trim();
        const draft = await extractCustomAlarmWithAI({
          prompt: parsed.data.prompt,
          preferredLanguage: parsed.data.preferredLanguage,
          personalityMode: parsed.data.personalityMode,
          userName: isGuest ? null : user.fullName.trim(),
          isGuest,
          defaultTimeHhmm: parsed.data.defaultTimeHhmm,
        });
        return res.json({ draft });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Could not extract alarm details.';
        return res.status(502).json({ error: message });
      }
    }
  );

  app.post('/api/alarms', requireAuth, (req: AuthedRequest, res) => {
    const parsed = AlarmUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid alarm configuration.' });
    }
    const now = new Date().toISOString();
    const alarm = {
      id: crypto.randomUUID(),
      userId: req.authUser!.id,
      ...parsed.data,
      spokenScript: parsed.data.spokenScript?.trim() || undefined,
      completedDates: [],
      cachedDialogueId: null,
      cachedAudioAssetId: null,
      createdAt: now,
      updatedAt: now,
    };
    dbStore.getState().alarms.push(alarm);
    dbStore.save();
    return res.status(201).json({
      alarm: {
        ...alarm,
        cachedDialogueText: alarm.spokenScript || null,
        cachedAudioUrl: null,
      },
    });
  });

  app.post('/api/alarms/starter-routine', requireAuth, (req: AuthedRequest, res) => {
    const state = dbStore.getState();
    const existingTimes = new Set(
      state.alarms
        .filter((a) => a.userId === req.authUser!.id)
        .map((a) => a.timeHhmm)
    );
    const starter = createStarterRoutineAlarms(
      req.authUser!.id,
      req.authUser!.fullName
    ).filter((item) => !existingTimes.has(item.timeHhmm));

    if (starter.length > 0) {
      state.alarms.push(...starter);
      dbStore.save();
    }
    return res.json({ addedCount: starter.length });
  });

  app.post('/api/alarms/:id/check-in', requireAuth, (req: AuthedRequest, res) => {
    const alarm = dbStore
      .getState()
      .alarms.find(
        (a) => a.id === req.params.id && a.userId === req.authUser!.id
      );
    if (!alarm) {
      return res.status(404).json({ error: 'Routine block not found.' });
    }
    const dateKey =
      typeof req.body?.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.dateKey)
        ? req.body.dateKey
        : new Date().toISOString().slice(0, 10);

    const existing = Array.isArray(alarm.completedDates) ? alarm.completedDates : [];
    const alreadyDone = existing.includes(dateKey);
    alarm.completedDates = alreadyDone
      ? existing.filter((d) => d !== dateKey)
      : [...existing.slice(-29), dateKey];
    alarm.updatedAt = new Date().toISOString();
    dbStore.save();
    return res.json({ alarm, completed: !alreadyDone });
  });

  app.patch('/api/alarms/:id', requireAuth, (req: AuthedRequest, res) => {
    const alarm = dbStore
      .getState()
      .alarms.find(
        (a) => a.id === req.params.id && a.userId === req.authUser!.id
      );
    if (!alarm) {
      return res.status(404).json({ error: 'Alarm not found.' });
    }
    if (typeof req.body?.isEnabled === 'boolean' && Object.keys(req.body).length === 1) {
      alarm.isEnabled = req.body.isEnabled;
      alarm.updatedAt = new Date().toISOString();
      dbStore.save();
      return res.json({ alarm });
    }

    const parsed = AlarmUpsertSchema.safeParse({
      label: req.body?.label ?? alarm.label,
      timeHhmm: req.body?.timeHhmm ?? alarm.timeHhmm,
      daysOfWeek: req.body?.daysOfWeek ?? alarm.daysOfWeek,
      isEnabled: req.body?.isEnabled ?? alarm.isEnabled,
      snoozeLimit: req.body?.snoozeLimit ?? alarm.snoozeLimit,
      snoozeMinutes: req.body?.snoozeMinutes ?? alarm.snoozeMinutes,
      personalityMode: req.body?.personalityMode ?? alarm.personalityMode,
      language: req.body?.language ?? alarm.language,
      challengeType: req.body?.challengeType ?? alarm.challengeType,
      challengeTarget: req.body?.challengeTarget ?? alarm.challengeTarget,
      customContext: req.body?.customContext ?? alarm.customContext,
      spokenScript:
        req.body?.spokenScript !== undefined
          ? typeof req.body.spokenScript === 'string' && req.body.spokenScript.trim()
            ? req.body.spokenScript.trim()
            : undefined
          : alarm.spokenScript,
      routineCategory: req.body?.routineCategory ?? alarm.routineCategory ?? 'wake_up',
      durationMinutes: req.body?.durationMinutes ?? alarm.durationMinutes ?? 30,
    });

    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid alarm update values.' });
    }

    const invalidated =
      alarm.timeHhmm !== parsed.data.timeHhmm ||
      alarm.language !== parsed.data.language ||
      alarm.personalityMode !== parsed.data.personalityMode ||
      alarm.customContext !== parsed.data.customContext ||
      (alarm.spokenScript || '') !== (parsed.data.spokenScript || '') ||
      alarm.label !== parsed.data.label ||
      alarm.routineCategory !== parsed.data.routineCategory;

    Object.assign(alarm, parsed.data);
    if (invalidated) {
      alarm.cachedDialogueId = null;
      alarm.cachedAudioAssetId = null;
      // Clear stale explicit spokenScript if user edited message/time/language/tone without supplying a new script
      if (
        req.body?.spokenScript === undefined &&
        (req.body?.customContext !== undefined ||
          req.body?.label !== undefined ||
          req.body?.language !== undefined ||
          req.body?.personalityMode !== undefined)
      ) {
        alarm.spokenScript = undefined;
      }
    }
    alarm.updatedAt = new Date().toISOString();
    dbStore.save();
    return res.json({
      alarm: {
        ...alarm,
        cachedDialogueText: invalidated ? alarm.spokenScript || null : undefined,
        cachedAudioUrl: invalidated ? null : undefined,
      },
    });
  });

  app.delete('/api/alarms/:id', requireAuth, (req: AuthedRequest, res) => {
    const state = dbStore.getState();
    const before = state.alarms.length;
    state.alarms = state.alarms.filter(
      (a) => !(a.id === req.params.id && a.userId === req.authUser!.id)
    );
    if (state.alarms.length === before) {
      return res.status(404).json({ error: 'Alarm not found.' });
    }
    dbStore.save();
    return res.json({ deleted: true });
  });

  // Pre-generate dialogue + locked Auntie WAV audio before alarm time (offline playback pipeline)
  app.post(
    '/api/alarms/:id/prepare-audio',
    requireAuth,
    rateLimiter(15),
    async (req: AuthedRequest, res) => {
      try {
        const state = dbStore.getState();
        const alarm = state.alarms.find(
          (a) => a.id === req.params.id && a.userId === req.authUser!.id
        );
        if (!alarm) {
          return res.status(404).json({ error: 'Alarm not found.' });
        }

        // Reuse existing cached audio unless forceRegenerate is explicitly requested
        const force = Boolean(req.body?.forceRegenerate);
        if (!force && alarm.cachedDialogueId && alarm.cachedAudioAssetId) {
          const existingDlg = state.generatedDialogues.find(
            (d) => d.id === alarm.cachedDialogueId
          );
          const existingAsset = state.audioAssets.find(
            (a) => a.id === alarm.cachedAudioAssetId
          );
          if (existingDlg && existingAsset && fs.existsSync(existingAsset.storagePath)) {
            return res.json({
              dialogue: existingDlg,
              audioUrl: `/api/audio/${existingAsset.id}`,
              audioMode: 'ai-wav',
              asset: existingAsset,
              cacheHit: true,
            });
          }
        }

        const dialogue = await generateAuntieDialogue({
          userId: req.authUser!.id,
          alarmId: alarm.id,
          language: alarm.language,
          personalityMode: alarm.personalityMode,
          snoozeCount: 0,
          alarmLabel: alarm.label,
          customContext: alarm.customContext,
          explicitSpokenScript: force ? undefined : alarm.spokenScript,
          currentTimeLabel: alarm.timeHhmm,
          routineCategory: alarm.routineCategory || 'wake_up',
        });

        const { asset, cacheHit, audioMode } = await synthesizeAuntieSpeech({
          userId: req.authUser!.id,
          dialogueId: dialogue.id,
          spokenScript: dialogue.spokenScript,
          language: alarm.language,
          personalityMode: alarm.personalityMode,
          snoozeCount: 0,
        });

        alarm.cachedDialogueId = dialogue.id;
        alarm.cachedAudioAssetId = asset ? asset.id : null;
        alarm.spokenScript = dialogue.spokenScript;
        alarm.updatedAt = new Date().toISOString();
        dbStore.save();

        return res.json({
          dialogue,
          audioUrl: asset ? `/api/audio/${asset.id}` : null,
          audioMode,
          asset,
          cacheHit,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to prepare alarm audio.';
        return res.status(502).json({ error: message });
      }
    }
  );

  // --- PERMANENT VOICE IDENTITY & PREVIEW ---
  app.get('/api/voice/config', requireAuth, (_req, res) => {
    const active = dbStore.getActiveVoiceConfig();
    return res.json({
      voiceConfig: active,
      reasoningModel: REASONING_MODEL,
      adminPasscodeConfigured: isAdminPasscodeConfigured(),
      sarvamKeyConfigured: Boolean(process.env.SARVAM_API_KEY?.trim()),
    });
  });

  app.post('/api/voice/admin-claim', requireAuth, rateLimiter(10), (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (passcode.length < 4) {
      return res
        .status(400)
        .json({ error: 'Admin passcode must be at least 4 characters.' });
    }
    try {
      claimFirstAdminPasscode(passcode);
      return res.json({ claimed: true });
    } catch (err) {
      return res.status(409).json({
        error: err instanceof Error ? err.message : 'Cannot claim admin passcode.',
      });
    }
  });

  app.put('/api/voice/config', requireAuth, rateLimiter(10), (req: AuthedRequest, res) => {
    const parsed = AdminVoiceUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid voice configuration payload.' });
    }
    if (!verifyAdminPasscode(parsed.data.passcode)) {
      return res.status(403).json({
        error: 'Administrator authorization required to update locked voice identity.',
      });
    }
    if (parsed.data.provider === 'sarvam' && !process.env.SARVAM_API_KEY?.trim()) {
      return res.status(400).json({
        error: 'SARVAM_API_KEY is not configured in server secrets; cannot lock Sarvam provider.',
      });
    }

    const state = dbStore.getState();
    for (const cfg of state.voiceConfiguration) {
      cfg.isActive = false;
    }
    const nextMinor = state.voiceConfiguration.length + 1;
    const updated: VoiceConfigurationRecord = {
      id: `voice-cfg-v${nextMinor}`,
      configVersion: `1.${nextMinor}.0`,
      provider: parsed.data.provider,
      modelId: parsed.data.modelId,
      speakerId: parsed.data.speakerId,
      voicePersonaDescription: parsed.data.voicePersonaDescription,
      sampleRateHz: 24000,
      pace: parsed.data.pace,
      isActive: true,
      lockedByAdmin: true,
      updatedBy: req.authUser!.email,
      createdAt: new Date().toISOString(),
    };
    state.voiceConfiguration.push(updated);
    dbStore.save();
    return res.json({ voiceConfig: updated });
  });

  app.post(
    '/api/voice/preview',
    requireAuth,
    rateLimiter(20),
    async (req: AuthedRequest, res) => {
      const parsed = VoicePreviewSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid preview parameters.' });
      }
      try {
        const dialogue = await generateAuntieDialogue({
          userId: req.authUser!.id,
          alarmId: null,
          language: parsed.data.language,
          personalityMode: parsed.data.personalityMode,
          snoozeCount: parsed.data.snoozeCount,
          alarmLabel: parsed.data.alarmLabel || 'Voice Studio Audition',
          customContext: parsed.data.customContext,
          currentTimeLabel: parsed.data.currentTimeLabel,
          routineCategory: parsed.data.routineCategory,
        });

        const { asset, cacheHit, audioMode } = await synthesizeAuntieSpeech({
          userId: req.authUser!.id,
          dialogueId: dialogue.id,
          spokenScript: dialogue.spokenScript,
          language: parsed.data.language,
          personalityMode: parsed.data.personalityMode,
          snoozeCount: parsed.data.snoozeCount,
        });

        return res.json({
          dialogue,
          audioUrl: asset ? `/api/audio/${asset.id}` : null,
          audioMode,
          asset,
          cacheHit,
          voiceConfig: dbStore.getActiveVoiceConfig(),
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Voice generation failed.';
        return res.status(502).json({ error: message });
      }
    }
  );

  // Secure Audio Asset Streaming (path-confined + owner-checked)
  app.get('/api/audio/:assetId', requireAuth, (req: AuthedRequest, res) => {
    const asset = dbStore
      .getState()
      .audioAssets.find(
        (a) => a.id === req.params.assetId && a.userId === req.authUser!.id
      );
    if (!asset) {
      return res.status(404).json({ error: 'Audio asset not found.' });
    }
    const cacheRoot = path.resolve(dbStore.getAudioCacheDir());
    const resolvedFile = path.resolve(asset.storagePath);
    if (!resolvedFile.startsWith(cacheRoot + path.sep) || !fs.existsSync(resolvedFile)) {
      return res.status(404).json({ error: 'Cached audio file missing on disk.' });
    }
    const stat = fs.statSync(resolvedFile);
    res.setHeader('Content-Type', asset.mimeType || 'audio/wav');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    return fs.createReadStream(resolvedFile).pipe(res);
  });

  app.delete('/api/audio/cache', requireAuth, (req: AuthedRequest, res) => {
    const state = dbStore.getState();
    const userAssets = state.audioAssets.filter(
      (a) => a.userId === req.authUser!.id
    );
    const cacheRoot = path.resolve(dbStore.getAudioCacheDir());
    for (const asset of userAssets) {
      const resolved = path.resolve(asset.storagePath);
      if (resolved.startsWith(cacheRoot + path.sep) && fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    }
    state.audioAssets = state.audioAssets.filter(
      (a) => a.userId !== req.authUser!.id
    );
    for (const alarm of state.alarms) {
      if (alarm.userId === req.authUser!.id) {
        alarm.cachedAudioAssetId = null;
        alarm.cachedDialogueId = null;
      }
    }
    dbStore.save();
    return res.json({ clearedCount: userAssets.length });
  });

  // --- WAKEUP SESSIONS, SNOOZE ESCALATION & CHALLENGES ---
  app.post('/api/sessions/start', requireAuth, (req: AuthedRequest, res) => {
    const alarmId =
      typeof req.body?.alarmId === 'string' ? req.body.alarmId : null;
    const now = new Date().toISOString();
    const session = {
      id: crypto.randomUUID(),
      userId: req.authUser!.id,
      alarmId,
      scheduledFor: now,
      startedAt: now,
      completedAt: null,
      snoozeCount: 0,
      finalStatus: 'ringing' as const,
    };
    dbStore.getState().wakeupSessions.push(session);
    dbStore.save();
    return res.status(201).json({ session });
  });

  app.post(
    '/api/sessions/:id/snooze',
    requireAuth,
    rateLimiter(20),
    async (req: AuthedRequest, res) => {
      try {
        const state = dbStore.getState();
        const session = state.wakeupSessions.find(
          (s) => s.id === req.params.id && s.userId === req.authUser!.id
        );
        if (!session) {
          return res.status(404).json({ error: 'Wakeup session not found.' });
        }

        const alarm = session.alarmId
          ? state.alarms.find((a) => a.id === session.alarmId)
          : null;
        const prefs = state.userPreferences.find(
          (p) => p.userId === req.authUser!.id
        );

        session.snoozeCount += 1;
        const language = alarm?.language || prefs?.preferredLanguage || 'english';
        const mode =
          session.snoozeCount >= 2
            ? 'strict'
            : alarm?.personalityMode || prefs?.defaultPersonalityMode || 'caring';

        const dialogue = await generateAuntieDialogue({
          userId: req.authUser!.id,
          alarmId: alarm?.id || null,
          language,
          personalityMode: mode,
          snoozeCount: session.snoozeCount,
          alarmLabel: alarm?.label || 'Custom Alarm',
          customContext: alarm?.customContext,
          currentTimeLabel: alarm?.timeHhmm,
        });

        const { asset, audioMode } = await synthesizeAuntieSpeech({
          userId: req.authUser!.id,
          dialogueId: dialogue.id,
          spokenScript: dialogue.spokenScript,
          language,
          personalityMode: mode,
          snoozeCount: session.snoozeCount,
        });

        state.snoozeHistory.push({
          id: crypto.randomUUID(),
          sessionId: session.id,
          userId: req.authUser!.id,
          alarmId: alarm?.id || null,
          snoozeNumber: session.snoozeCount,
          auntieReactionText: dialogue.dialogueText,
          audioAssetId: asset ? asset.id : null,
          snoozedAt: new Date().toISOString(),
        });

        // Accountability alert trigger if snoozes exceed contact threshold
        const triggeredContacts = state.accountabilityContacts.filter(
          (c) =>
            c.userId === req.authUser!.id &&
            c.isEnabled &&
            session.snoozeCount >= c.notifyAfterSnoozes
        );

        const displayName = req.authUser!.isGuest || !req.authUser!.fullName.trim()
          ? 'Guest user'
          : req.authUser!.fullName.trim();

        for (const contact of triggeredContacts) {
          state.notificationHistory.push({
            id: crypto.randomUUID(),
            userId: req.authUser!.id,
            contactId: contact.id,
            channel: 'whatsapp',
            messageBody: `Accountability Alert: ${displayName} has snoozed "${alarm?.label || 'Custom Alarm'}" ${session.snoozeCount} times.`,
            deliveryStatus: 'queued',
            createdAt: new Date().toISOString(),
          });
        }

        dbStore.save();
        return res.json({
          session,
          dialogue,
          audioUrl: asset ? `/api/audio/${asset.id}` : null,
          audioMode,
          accountabilityAlertsQueued: triggeredContacts.length,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Snooze reaction failed.';
        return res.status(502).json({ error: message });
      }
    }
  );

  app.post(
    '/api/challenges/verify-photo',
    requireAuth,
    rateLimiter(15),
    async (req: AuthedRequest, res) => {
      const targetObject =
        typeof req.body?.targetObject === 'string'
          ? req.body.targetObject
          : 'Coffee mug';
      const imageBase64 =
        typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : '';
      const mimeType =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'image/jpeg';

      if (!imageBase64 || imageBase64.length < 100) {
        return res.status(400).json({ error: 'Captured image data is required.' });
      }

      try {
        const result = await verifyPhotoChallenge({
          targetObject,
          imageBase64,
          mimeType,
        });
        return res.json(result);
      } catch (err) {
        return res.status(502).json({
          error:
            err instanceof Error ? err.message : 'Photo verification failed.',
        });
      }
    }
  );

  app.post(
    '/api/challenges/verify-speech',
    requireAuth,
    rateLimiter(15),
    async (req: AuthedRequest, res) => {
      const expectedPhrase =
        typeof req.body?.expectedPhrase === 'string'
          ? req.body.expectedPhrase
          : 'I am awake and ready';
      const typedFallback =
        typeof req.body?.typedFallback === 'string'
          ? req.body.typedFallback
          : '';
      const audioBase64 =
        typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
      const mimeType =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/webm';

      if (typedFallback.trim()) {
        const score = computeTokenOverlap(expectedPhrase, typedFallback);
        const verified = score >= 0.7;
        return res.json({
          verified,
          transcript: typedFallback.trim(),
          similarityScore: Number(score.toFixed(2)),
          auntieFeedback: verified
            ? 'Good, typed cleanly and awake! Now stand up and stretch.'
            : `Not quite right—please enter the phrase accurately: "${expectedPhrase}".`,
        });
      }

      if (!audioBase64 || audioBase64.length < 100) {
        return res
          .status(400)
          .json({ error: 'Audio recording or typed accessibility input is required.' });
      }

      try {
        const result = await verifySpokenPhraseAudio({
          expectedPhrase,
          audioBase64,
          mimeType,
        });
        return res.json(result);
      } catch (err) {
        return res.status(502).json({
          error:
            err instanceof Error ? err.message : 'Speech verification failed.',
        });
      }
    }
  );

  app.post('/api/challenges/complete', requireAuth, (req: AuthedRequest, res) => {
    const schema = z.object({
      sessionId: z.string().min(1),
      challengeType: z.enum([
        'qr_scan',
        'photo_object',
        'movement',
        'speak_phrase',
      ]),
      targetSpec: z.string().min(1).max(300),
      passed: z.boolean(),
      attempts: z.number().int().min(1).max(50).default(1),
      verificationSummary: z.string().min(1).max(1000),
      emergencyDismissed: z.boolean().default(false),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid challenge result payload.' });
    }

    const state = dbStore.getState();
    const now = new Date().toISOString();
    let session = state.wakeupSessions.find(
      (s) => s.id === parsed.data.sessionId && s.userId === req.authUser!.id
    );
    if (!session) {
      session = {
        id: parsed.data.sessionId,
        userId: req.authUser!.id,
        alarmId: null,
        scheduledFor: now,
        startedAt: now,
        completedAt: now,
        snoozeCount: 0,
        finalStatus: parsed.data.emergencyDismissed
          ? 'emergency_dismissed'
          : 'completed',
      };
      state.wakeupSessions.push(session);
    }

    session.completedAt = now;
    session.finalStatus = parsed.data.emergencyDismissed
      ? 'emergency_dismissed'
      : 'completed';

    const challengeResult = {
      id: crypto.randomUUID(),
      sessionId: session.id,
      userId: req.authUser!.id,
      challengeType: parsed.data.challengeType,
      targetSpec: parsed.data.targetSpec,
      passed: parsed.data.passed,
      attempts: parsed.data.attempts,
      verificationSummary: parsed.data.verificationSummary,
      completedAt: now,
    };
    state.challengeResults.push(challengeResult);

    if (parsed.data.passed && !parsed.data.emergencyDismissed) {
      for (const goal of state.userGoals) {
        if (goal.userId === req.authUser!.id && goal.isActive) {
          goal.streakDays += 1;
        }
      }
    }

    dbStore.save();
    return res.json({ session, challengeResult });
  });

  // --- ACCOUNTABILITY CONTACTS ---
  app.get('/api/contacts', requireAuth, (req: AuthedRequest, res) => {
    const contacts = dbStore
      .getState()
      .accountabilityContacts.filter((c) => c.userId === req.authUser!.id);
    return res.json({ contacts });
  });

  app.post('/api/contacts', requireAuth, (req: AuthedRequest, res) => {
    const schema = z.object({
      contactName: z.string().min(1).max(80),
      relationship: z.string().min(1).max(40),
      phoneE164: z.string().min(7).max(20),
      notifyAfterSnoozes: z.number().int().min(1).max(10).default(3),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid accountability contact.' });
    }
    const contact = {
      id: crypto.randomUUID(),
      userId: req.authUser!.id,
      ...parsed.data,
      isEnabled: true,
      createdAt: new Date().toISOString(),
    };
    dbStore.getState().accountabilityContacts.push(contact);
    dbStore.save();
    return res.status(201).json({ contact });
  });

  app.delete('/api/contacts/:id', requireAuth, (req: AuthedRequest, res) => {
    const state = dbStore.getState();
    state.accountabilityContacts = state.accountabilityContacts.filter(
      (c) => !(c.id === req.params.id && c.userId === req.authUser!.id)
    );
    dbStore.save();
    return res.json({ deleted: true });
  });

  // --- ANALYTICS & MEMORY ---
  app.get('/api/analytics', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const state = dbStore.getState();
    const sessions = state.wakeupSessions
      .filter((s) => s.userId === userId)
      .slice(-30);
    const snoozes = state.snoozeHistory
      .filter((s) => s.userId === userId)
      .slice(-30);
    const challengeResults = state.challengeResults
      .filter((c) => c.userId === userId)
      .slice(-30);
    const dialogues = state.generatedDialogues
      .filter((d) => d.userId === userId)
      .slice(-20)
      .reverse();
    const audioAssets = state.audioAssets.filter((a) => a.userId === userId);
    const notifications = state.notificationHistory
      .filter((n) => n.userId === userId)
      .slice(-20)
      .reverse();

    const completedCount = sessions.filter(
      (s) => s.finalStatus === 'completed'
    ).length;
    const totalCacheBytes = audioAssets.reduce((sum, a) => sum + a.byteSize, 0);

    return res.json({
      summary: {
        totalSessions: sessions.length,
        completedSessions: completedCount,
        totalSnoozes: snoozes.length,
        cachedAudioFiles: audioAssets.length,
        cachedAudioBytes: totalCacheBytes,
      },
      sessions,
      snoozes,
      challengeResults,
      dialogues,
      notifications,
      challengeCatalog: state.wakeupChallenges,
    });
  });

  const httpServer = http.createServer(app);

  // Vite integration in development / static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) return next();
        const safeCode = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled in Cloud Run preview */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            'else return;'
          );
        res.setHeader('Content-Type', 'application/javascript');
        return res.send(safeCode);
      } catch {
        return next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart Alarm server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
