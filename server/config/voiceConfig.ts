import crypto from 'node:crypto';

export type VoiceProvider = 'sarvam' | 'gemini-tts';

export interface VoiceConfigurationRecord {
  id: string;
  configVersion: string;
  provider: VoiceProvider;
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

export const PERMANENT_AUNTIE_VOICE_STYLE =
  'Mature late-50s South Indian Auntie with warm yet firm family authority, natural Indian English and Tamil-inflected cadence, clear unhurried articulation, affectionate concern blended with playful strictness, conversational breathing rhythm, never robotic.';

export function buildInitialVoiceConfiguration(): VoiceConfigurationRecord {
  const configuredProvider =
    process.env.VOICE_PROVIDER === 'sarvam' && process.env.SARVAM_API_KEY
      ? 'sarvam'
      : 'gemini-tts';

  if (configuredProvider === 'sarvam') {
    return {
      id: 'voice-cfg-v1-sarvam',
      configVersion: '1.0.0',
      provider: 'sarvam',
      modelId: process.env.SARVAM_AUNTIE_MODEL || 'bulbul:v4-flash',
      speakerId: process.env.SARVAM_AUNTIE_SPEAKER_ID || 'ishita_enhi_companion',
      voicePersonaDescription: PERMANENT_AUNTIE_VOICE_STYLE,
      sampleRateHz: 24000,
      pace: 1.0,
      isActive: true,
      lockedByAdmin: true,
      updatedBy: 'system-bootstrap',
      createdAt: new Date().toISOString(),
    };
  }

  return {
    id: 'voice-cfg-v1-gemini',
    configVersion: '1.0.0',
    provider: 'gemini-tts',
    modelId: 'gemini-3.8-flash-tts',
    speakerId: 'Kore',
    voicePersonaDescription: PERMANENT_AUNTIE_VOICE_STYLE,
    sampleRateHz: 24000,
    pace: 1.0,
    isActive: true,
    lockedByAdmin: true,
    updatedBy: 'system-bootstrap',
    createdAt: new Date().toISOString(),
  };
}

/**
 * Enforces the core voice consistency invariant:
 * A speech synthesis call must use the exact active locked voice configuration.
 * It must never mutate speakerId, provider, or modelId per mood, language, or request.
 */
export function assertVoiceIdentityInvariant(
  activeConfig: VoiceConfigurationRecord,
  requested: {
    provider: VoiceProvider;
    modelId: string;
    speakerId: string;
    configVersion: string;
  }
): void {
  if (!activeConfig.isActive) {
    throw new Error('Voice consistency invariant violated: no active voice configuration.');
  }
  if (
    requested.provider !== activeConfig.provider ||
    requested.modelId !== activeConfig.modelId ||
    requested.speakerId !== activeConfig.speakerId ||
    requested.configVersion !== activeConfig.configVersion
  ) {
    throw new Error(
      `Voice consistency invariant violated: attempted (${requested.provider}/${requested.modelId}/${requested.speakerId}@${requested.configVersion}) while locked config is (${activeConfig.provider}/${activeConfig.modelId}/${activeConfig.speakerId}@${activeConfig.configVersion}).`
    );
  }
}

export function computeAudioCacheKey(params: {
  spokenScript: string;
  languageCode: string;
  configVersion: string;
  provider: VoiceProvider;
  modelId: string;
  speakerId: string;
}): string {
  const normalized = params.spokenScript.trim().replace(/\s+/g, ' ');
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        spokenScript: normalized,
        languageCode: params.languageCode,
        configVersion: params.configVersion,
        provider: params.provider,
        modelId: params.modelId,
        speakerId: params.speakerId,
      })
    )
    .digest('hex');
}
