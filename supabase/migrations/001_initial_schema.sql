-- Production PostgreSQL / Supabase Migration: Smart Alarm Schema
-- Covers all 14 core relational tables, indexes, foreign keys, and Row Level Security.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. User Preferences
CREATE TABLE IF NOT EXISTS user_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  preferred_language TEXT NOT NULL DEFAULT 'tanglish' CHECK (preferred_language IN ('tamil', 'english', 'tanglish', 'hindi')),
  default_personality_mode TEXT NOT NULL DEFAULT 'caring' CHECK (default_personality_mode IN ('caring', 'strict', 'funny', 'motivational')),
  daily_routine_summary TEXT NOT NULL DEFAULT '',
  wake_target_time TEXT NOT NULL DEFAULT '06:30',
  sleep_target_time TEXT NOT NULL DEFAULT '22:30',
  consent_ai_memory BOOLEAN NOT NULL DEFAULT TRUE,
  consent_voice_recording BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. User Goals
CREATE TABLE IF NOT EXISTS user_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'health' CHECK (category IN ('health', 'career', 'study', 'mindfulness', 'family')),
  target_frequency TEXT NOT NULL DEFAULT 'daily',
  priority INTEGER NOT NULL DEFAULT 1 CHECK (priority BETWEEN 1 AND 5),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  streak_days INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_goals_user_active ON user_goals(user_id, is_active);

-- 4. Voice Configuration (Centrally controlled, immutable to ordinary users)
CREATE TABLE IF NOT EXISTS voice_configuration (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  config_version TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL CHECK (provider IN ('sarvam', 'gemini-tts')),
  model_id TEXT NOT NULL,
  speaker_id TEXT NOT NULL,
  voice_persona_description TEXT NOT NULL,
  sample_rate_hz INTEGER NOT NULL DEFAULT 24000,
  pace NUMERIC(3,2) NOT NULL DEFAULT 1.00,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  locked_by_admin BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_voice_configuration_single_active
  ON voice_configuration(is_active) WHERE is_active = TRUE;

-- 5. Alarms
CREATE TABLE IF NOT EXISTS alarms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  time_hhmm TEXT NOT NULL CHECK (time_hhmm ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  days_of_week SMALLINT[] NOT NULL DEFAULT '{1,2,3,4,5}',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  snooze_limit INTEGER NOT NULL DEFAULT 3 CHECK (snooze_limit BETWEEN 0 AND 10),
  snooze_minutes INTEGER NOT NULL DEFAULT 5 CHECK (snooze_minutes BETWEEN 1 AND 30),
  personality_mode TEXT NOT NULL DEFAULT 'caring' CHECK (personality_mode IN ('caring', 'strict', 'funny', 'motivational')),
  language TEXT NOT NULL DEFAULT 'tanglish' CHECK (language IN ('tamil', 'english', 'tanglish', 'hindi')),
  challenge_type TEXT NOT NULL DEFAULT 'speak_phrase' CHECK (challenge_type IN ('qr_scan', 'photo_object', 'movement', 'speak_phrase')),
  challenge_target TEXT NOT NULL DEFAULT 'Coffee mug',
  custom_context TEXT NOT NULL DEFAULT '',
  cached_dialogue_id UUID,
  cached_audio_asset_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_alarms_user_enabled ON alarms(user_id, is_enabled);

-- 6. Generated Dialogues
CREATE TABLE IF NOT EXISTS generated_dialogues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alarm_id UUID REFERENCES alarms(id) ON DELETE SET NULL,
  language TEXT NOT NULL,
  personality_mode TEXT NOT NULL,
  snooze_count INTEGER NOT NULL DEFAULT 0,
  dialogue_text TEXT NOT NULL,
  spoken_script TEXT NOT NULL,
  emotional_cues TEXT[] NOT NULL DEFAULT '{}',
  referenced_goal TEXT NOT NULL DEFAULT '',
  reasoning_model TEXT NOT NULL,
  dialogue_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dialogues_user_recent ON generated_dialogues(user_id, created_at DESC);

-- 7. Audio Assets
CREATE TABLE IF NOT EXISTS audio_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dialogue_id UUID REFERENCES generated_dialogues(id) ON DELETE SET NULL,
  voice_config_version TEXT NOT NULL,
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  speaker_id TEXT NOT NULL,
  language_code TEXT NOT NULL,
  cache_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL DEFAULT 'audio/wav',
  byte_size INTEGER NOT NULL,
  storage_path TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audio_assets_cache_key ON audio_assets(cache_key);

-- 8. Wakeup Sessions
CREATE TABLE IF NOT EXISTS wakeup_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alarm_id UUID REFERENCES alarms(id) ON DELETE SET NULL,
  scheduled_for TIMESTAMPTZ NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  snooze_count INTEGER NOT NULL DEFAULT 0,
  final_status TEXT NOT NULL DEFAULT 'ringing' CHECK (final_status IN ('ringing', 'completed', 'emergency_dismissed', 'missed'))
);
CREATE INDEX IF NOT EXISTS idx_wakeup_sessions_user_started ON wakeup_sessions(user_id, started_at DESC);

-- 9. Snooze History
CREATE TABLE IF NOT EXISTS snooze_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES wakeup_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alarm_id UUID REFERENCES alarms(id) ON DELETE SET NULL,
  snooze_number INTEGER NOT NULL,
  auntie_reaction_text TEXT NOT NULL,
  audio_asset_id UUID REFERENCES audio_assets(id) ON DELETE SET NULL,
  snoozed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Wakeup Challenges (Catalog)
CREATE TABLE IF NOT EXISTS wakeup_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_type TEXT NOT NULL UNIQUE CHECK (challenge_type IN ('qr_scan', 'photo_object', 'movement', 'speak_phrase')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  accessibility_fallback TEXT NOT NULL
);

-- 11. Challenge Results
CREATE TABLE IF NOT EXISTS challenge_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES wakeup_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge_type TEXT NOT NULL,
  target_spec TEXT NOT NULL,
  passed BOOLEAN NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  verification_summary TEXT NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Accountability Contacts
CREATE TABLE IF NOT EXISTS accountability_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_name TEXT NOT NULL,
  relationship TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  notify_after_snoozes INTEGER NOT NULL DEFAULT 3,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Notification History
CREATE TABLE IF NOT EXISTS notification_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES accountability_contacts(id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'push', 'in_app')),
  message_body TEXT NOT NULL,
  delivery_status TEXT NOT NULL DEFAULT 'queued' CHECK (delivery_status IN ('queued', 'sent', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. Subscriptions
CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  plan_tier TEXT NOT NULL DEFAULT 'standard' CHECK (plan_tier IN ('standard', 'family', 'pro')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trialing', 'cancelled')),
  renews_at TIMESTAMPTZ
);

-- Row Level Security Policies
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE alarms ENABLE ROW LEVEL SECURITY;
ALTER TABLE voice_configuration ENABLE ROW LEVEL SECURITY;
ALTER TABLE generated_dialogues ENABLE ROW LEVEL SECURITY;
ALTER TABLE audio_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE wakeup_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE snooze_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE challenge_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE accountability_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_self_access ON users FOR ALL USING (auth.uid() = id);
CREATE POLICY user_prefs_owner ON user_preferences FOR ALL USING (auth.uid() = user_id);
CREATE POLICY user_goals_owner ON user_goals FOR ALL USING (auth.uid() = user_id);
CREATE POLICY alarms_owner ON alarms FOR ALL USING (auth.uid() = user_id);
CREATE POLICY dialogues_owner ON generated_dialogues FOR ALL USING (auth.uid() = user_id);
CREATE POLICY audio_owner ON audio_assets FOR ALL USING (auth.uid() = user_id);
CREATE POLICY sessions_owner ON wakeup_sessions FOR ALL USING (auth.uid() = user_id);
CREATE POLICY snooze_owner ON snooze_history FOR ALL USING (auth.uid() = user_id);
CREATE POLICY challenge_results_owner ON challenge_results FOR ALL USING (auth.uid() = user_id);
CREATE POLICY contacts_owner ON accountability_contacts FOR ALL USING (auth.uid() = user_id);
CREATE POLICY notifications_owner ON notification_history FOR ALL USING (auth.uid() = user_id);
CREATE POLICY subscriptions_owner ON subscriptions FOR ALL USING (auth.uid() = user_id);

-- Voice configuration is readable by authenticated users, writable ONLY by service role / admin
CREATE POLICY voice_config_read_all ON voice_configuration FOR SELECT USING (TRUE);
