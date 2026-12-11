import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  buildInitialVoiceConfiguration,
  VoiceConfigurationRecord,
} from '../config/voiceConfig.ts';

export type SupportedLanguage = 'tamil' | 'english' | 'tanglish' | 'hindi';
export type PersonalityMode = 'caring' | 'strict' | 'funny' | 'motivational';
export type ChallengeType = 'qr_scan' | 'photo_object' | 'movement' | 'speak_phrase';
export type RoutineCategory =
  | 'wake_up'
  | 'meals_water'
  | 'focus_work'
  | 'fitness'
  | 'medication'
  | 'wind_down';

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  isGuest?: boolean;
  role: 'user' | 'admin';
  onboardingCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserPreferenceRecord {
  id: string;
  userId: string;
  preferredLanguage: SupportedLanguage;
  defaultPersonalityMode: PersonalityMode;
  dailyRoutineSummary: string;
  wakeTargetTime: string;
  sleepTargetTime: string;
  consentAiMemory: boolean;
  consentVoiceRecording: boolean;
  updatedAt: string;
}

export interface UserGoalRecord {
  id: string;
  userId: string;
  title: string;
  category: 'health' | 'career' | 'study' | 'mindfulness' | 'family';
  targetFrequency: string;
  priority: number;
  isActive: boolean;
  streakDays: number;
  createdAt: string;
}

export interface AlarmRecord {
  id: string;
  userId: string;
  label: string;
  timeHhmm: string;
  daysOfWeek: number[]; // 0=Sun..6=Sat
  isEnabled: boolean;
  snoozeLimit: number;
  snoozeMinutes: number;
  personalityMode: PersonalityMode;
  language: SupportedLanguage;
  challengeType: ChallengeType;
  challengeTarget: string;
  customContext: string;
  spokenScript?: string;
  routineCategory?: RoutineCategory;
  durationMinutes?: number;
  completedDates?: string[];
  cachedDialogueId: string | null;
  cachedAudioAssetId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GeneratedDialogueRecord {
  id: string;
  userId: string;
  alarmId: string | null;
  language: SupportedLanguage;
  personalityMode: PersonalityMode;
  snoozeCount: number;
  dialogueText: string;
  spokenScript: string;
  emotionalCues: string[];
  referencedGoal: string;
  reasoningModel: string;
  dialogueHash: string;
  createdAt: string;
}

export interface AudioAssetRecord {
  id: string;
  userId: string;
  dialogueId: string | null;
  voiceConfigVersion: string;
  provider: string;
  modelId: string;
  speakerId: string;
  languageCode: string;
  cacheKey: string;
  mimeType: string;
  byteSize: number;
  storagePath: string;
  createdAt: string;
}

export interface WakeupSessionRecord {
  id: string;
  userId: string;
  alarmId: string | null;
  scheduledFor: string;
  startedAt: string;
  completedAt: string | null;
  snoozeCount: number;
  finalStatus: 'ringing' | 'completed' | 'emergency_dismissed' | 'missed';
}

export interface SnoozeHistoryRecord {
  id: string;
  sessionId: string;
  userId: string;
  alarmId: string | null;
  snoozeNumber: number;
  auntieReactionText: string;
  audioAssetId: string | null;
  snoozedAt: string;
}

export interface ChallengeResultRecord {
  id: string;
  sessionId: string;
  userId: string;
  challengeType: ChallengeType;
  targetSpec: string;
  passed: boolean;
  attempts: number;
  verificationSummary: string;
  completedAt: string;
}

export interface AccountabilityContactRecord {
  id: string;
  userId: string;
  contactName: string;
  relationship: string;
  phoneE164: string;
  notifyAfterSnoozes: number;
  isEnabled: boolean;
  createdAt: string;
}

export interface NotificationHistoryRecord {
  id: string;
  userId: string;
  contactId: string | null;
  channel: 'whatsapp' | 'push' | 'in_app';
  messageBody: string;
  deliveryStatus: 'queued' | 'sent' | 'failed';
  createdAt: string;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  planTier: 'standard' | 'family' | 'pro';
  status: 'active' | 'trialing' | 'cancelled';
  renewsAt: string | null;
}

export interface WakeupChallengeCatalogItem {
  id: string;
  challengeType: ChallengeType;
  title: string;
  description: string;
  accessibilityFallback: string;
}

export interface DatabaseState {
  users: UserRecord[];
  userPreferences: UserPreferenceRecord[];
  userGoals: UserGoalRecord[];
  alarms: AlarmRecord[];
  voiceConfiguration: VoiceConfigurationRecord[];
  generatedDialogues: GeneratedDialogueRecord[];
  audioAssets: AudioAssetRecord[];
  wakeupSessions: WakeupSessionRecord[];
  snoozeHistory: SnoozeHistoryRecord[];
  wakeupChallenges: WakeupChallengeCatalogItem[];
  challengeResults: ChallengeResultRecord[];
  accountabilityContacts: AccountabilityContactRecord[];
  notificationHistory: NotificationHistoryRecord[];
  subscriptions: SubscriptionRecord[];
  adminPasscodeHash: string | null;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const AUDIO_CACHE_DIR = path.join(DATA_DIR, 'audio_cache');
const DB_FILE_PATH = path.join(DATA_DIR, 'alarm_db.json');

function ensureDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(AUDIO_CACHE_DIR)) {
    fs.mkdirSync(AUDIO_CACHE_DIR, { recursive: true });
  }
}

const DEFAULT_CHALLENGES: WakeupChallengeCatalogItem[] = [
  {
    id: 'chl-speak',
    challengeType: 'speak_phrase',
    title: 'Speak Wake-Up Phrase',
    description: 'Read Auntie’s morning affirmation aloud into your microphone.',
    accessibilityFallback: 'Type the exact phrase if you cannot speak aloud right now.',
  },
  {
    id: 'chl-photo',
    challengeType: 'photo_object',
    title: 'Photo Verification',
    description: 'Snap a live photo of your coffee mug, toothbrush, or sunlit window.',
    accessibilityFallback: 'Upload an image file directly from your device.',
  },
  {
    id: 'chl-qr',
    challengeType: 'qr_scan',
    title: 'Bathroom / Kitchen QR Scan',
    description: 'Walk away from bed and scan your printed wake-up QR token.',
    accessibilityFallback: 'Enter the 6-character code printed beneath your QR sheet.',
  },
  {
    id: 'chl-movement',
    challengeType: 'movement',
    title: 'Morning Movement Steps',
    description: 'Complete 15 brisk steps or steady rhythmic taps to prove you are upright.',
    accessibilityFallback: 'Tap the cadence pad 15 times at steady pace.',
  },
];

function createEmptyDb(): DatabaseState {
  return {
    users: [],
    userPreferences: [],
    userGoals: [],
    alarms: [],
    voiceConfiguration: [buildInitialVoiceConfiguration()],
    generatedDialogues: [],
    audioAssets: [],
    wakeupSessions: [],
    snoozeHistory: [],
    wakeupChallenges: DEFAULT_CHALLENGES,
    challengeResults: [],
    accountabilityContacts: [],
    notificationHistory: [],
    subscriptions: [],
    adminPasscodeHash: null,
  };
}

class RelationalStore {
  private state: DatabaseState;

  constructor() {
    ensureDirs();
    this.state = this.load();
  }

  private load(): DatabaseState {
    if (!fs.existsSync(DB_FILE_PATH)) {
      const initial = createEmptyDb();
      this.persist(initial);
      return initial;
    }
    try {
      const raw = fs.readFileSync(DB_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseState>;
      const base = createEmptyDb();
      const merged: DatabaseState = {
        ...base,
        ...parsed,
        voiceConfiguration:
          parsed.voiceConfiguration && parsed.voiceConfiguration.length > 0
            ? parsed.voiceConfiguration
            : base.voiceConfiguration,
        wakeupChallenges:
          parsed.wakeupChallenges && parsed.wakeupChallenges.length > 0
            ? parsed.wakeupChallenges
            : DEFAULT_CHALLENGES,
      };
      // Sync env voice provider if switching Sarvam on/off at boot while keeping versioned history
      const envVoice = buildInitialVoiceConfiguration();
      const active = merged.voiceConfiguration.find((v) => v.isActive);
      if (active && active.provider !== envVoice.provider && active.updatedBy === 'system-bootstrap') {
        active.isActive = false;
        const existingMatching = merged.voiceConfiguration.find(
          (v) => v.id === envVoice.id
        );
        if (existingMatching) {
          existingMatching.isActive = true;
        } else {
          merged.voiceConfiguration.push(envVoice);
        }
        this.persist(merged);
      }
      return merged;
    } catch {
      const fresh = createEmptyDb();
      this.persist(fresh);
      return fresh;
    }
  }

  private persist(nextState: DatabaseState = this.state): void {
    ensureDirs();
    const tmpPath = `${DB_FILE_PATH}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(nextState, null, 2), 'utf8');
    fs.renameSync(tmpPath, DB_FILE_PATH);
  }

  public getState(): DatabaseState {
    return this.state;
  }

  public save(): void {
    this.persist(this.state);
  }

  public getAudioCacheDir(): string {
    ensureDirs();
    return AUDIO_CACHE_DIR;
  }

  public getActiveVoiceConfig(): VoiceConfigurationRecord {
    const active = this.state.voiceConfiguration.find((v) => v.isActive);
    if (!active) {
      const fallback = buildInitialVoiceConfiguration();
      this.state.voiceConfiguration.push(fallback);
      this.save();
      return fallback;
    }
    return active;
  }
}

export const dbStore = new RelationalStore();
