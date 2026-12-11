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

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  isGuest?: boolean;
  role: 'user' | 'admin';
  onboardingCompleted: boolean;
  createdAt: string;
}

export interface UserPreferences {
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

export interface UserGoal {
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

export interface AlarmItem {
  id: string;
  userId: string;
  label: string;
  timeHhmm: string;
  daysOfWeek: number[];
  isEnabled: boolean;
  snoozeLimit: number;
  snoozeMinutes: number;
  personalityMode: PersonalityMode;
  language: SupportedLanguage;
  challengeType: ChallengeType;
  challengeTarget: string;
  customContext: string;
  spokenScript?: string | null;
  routineCategory?: RoutineCategory;
  durationMinutes?: number;
  completedDates?: string[];
  cachedDialogueId: string | null;
  cachedAudioAssetId: string | null;
  cachedDialogueText?: string | null;
  cachedAudioUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExtractedAlarmDraft {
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

export interface VoiceConfiguration {
  id: string;
  configVersion: string;
  provider: 'sarvam' | 'gemini-tts';
  modelId: string;
  speakerId: string;
  voicePersonaDescription: string;
  sampleRateHz: number;
  pace: number;
  isActive: boolean;
  lockedByAdmin: boolean;
  updatedBy: string;
  createdAt: string;
}

export interface GeneratedDialogue {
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
  createdAt: string;
}

export interface WakeupSession {
  id: string;
  userId: string;
  alarmId: string | null;
  scheduledFor: string;
  startedAt: string;
  completedAt: string | null;
  snoozeCount: number;
  finalStatus: 'ringing' | 'completed' | 'emergency_dismissed' | 'missed';
}

export interface AccountabilityContact {
  id: string;
  userId: string;
  contactName: string;
  relationship: string;
  phoneE164: string;
  notifyAfterSnoozes: number;
  isEnabled: boolean;
}

export interface AnalyticsSnapshot {
  summary: {
    totalSessions: number;
    completedSessions: number;
    totalSnoozes: number;
    cachedAudioFiles: number;
    cachedAudioBytes: number;
  };
  sessions: WakeupSession[];
  snoozes: Array<{
    id: string;
    snoozeNumber: number;
    auntieReactionText: string;
    snoozedAt: string;
  }>;
  challengeResults: Array<{
    id: string;
    challengeType: ChallengeType;
    targetSpec: string;
    passed: boolean;
    attempts: number;
    verificationSummary: string;
    completedAt: string;
  }>;
  dialogues: GeneratedDialogue[];
  notifications: Array<{
    id: string;
    channel: string;
    messageBody: string;
    deliveryStatus: string;
    createdAt: string;
  }>;
}
