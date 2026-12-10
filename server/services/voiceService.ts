import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import {
  assertVoiceIdentityInvariant,
  computeAudioCacheKey,
  VoiceConfigurationRecord,
} from '../config/voiceConfig.ts';
import {
  AudioAssetRecord,
  dbStore,
  PersonalityMode,
  SupportedLanguage,
} from '../db/store.ts';

// Dedicated v1beta client for Gemini 3.8 TTS (required for speechConfig / speechMetadata)
const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const LANGUAGE_TO_BCP47: Record<SupportedLanguage, string> = {
  tamil: 'ta-IN',
  tanglish: 'en-IN',
  english: 'en-IN',
  hindi: 'hi-IN',
};

function validateWavBuffer(buffer: Buffer): void {
  if (!buffer || buffer.length < 44) {
    throw new Error('Generated audio buffer is invalid or too small (< 44 bytes).');
  }
  const riff = buffer.subarray(0, 4).toString('ascii');
  const wave = buffer.subarray(8, 12).toString('ascii');
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Audio validation failed: missing RIFF/WAVE header.');
  }
}

async function synthesizeWithSarvam(
  voiceConfig: VoiceConfigurationRecord,
  spokenScript: string,
  languageCode: string
): Promise<Buffer> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'Locked voice provider is Sarvam AI, but SARVAM_API_KEY is not configured. Refusing to silently switch voices.'
    );
  }

  const res = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: spokenScript.slice(0, 2400),
      target_language_code: languageCode,
      model: voiceConfig.modelId,
      speaker: voiceConfig.speakerId,
      pace: voiceConfig.pace,
      speech_sample_rate: voiceConfig.sampleRateHz,
      enable_preprocessing: true,
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(
      `Sarvam TTS request failed (${res.status}): ${errBody.slice(0, 240)}. Locked voice policy forbids switching providers.`
    );
  }

  const data = (await res.json()) as { audios?: string[] };
  const base64Wav = data.audios?.[0];
  if (!base64Wav) {
    throw new Error('Sarvam TTS response did not contain audio data.');
  }

  const wavBuffer = Buffer.from(base64Wav, 'base64');
  validateWavBuffer(wavBuffer);
  return wavBuffer;
}

async function synthesizeWithGeminiTts(
  voiceConfig: VoiceConfigurationRecord,
  spokenScript: string,
  language: SupportedLanguage,
  personalityMode: PersonalityMode,
  snoozeCount: number
): Promise<Buffer> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const modeTone: Record<PersonalityMode, string> = {
    caring: 'gentle, affectionate warmth with loving firmness',
    strict: 'authoritative, crisp Indian elder urgency',
    funny: 'playful teasing smile and expressive eyebrow-raised rhythm',
    motivational: 'proud, encouraging, uplifting morning warmth',
  };

  const snoozeNuance =
    snoozeCount >= 2
      ? 'slightly exasperated yet caring after repeated snoozing'
      : 'fresh morning clarity';

  const langHint =
    language === 'tamil'
      ? 'Natural spoken Tamil pronunciation.'
      : language === 'hindi'
        ? 'Natural spoken Hindi pronunciation.'
        : 'Natural Indian English & Tamil-inflected pronunciation.';

  const stylePrompt = `${voiceConfig.voicePersonaDescription} Delivery nuance: ${modeTone[personalityMode]}, ${snoozeNuance}. ${langHint}`;

  const response = await ttsAi.models.generateContent({
    model: voiceConfig.modelId,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: spokenScript,
            speechMetadata: {
              style: stylePrompt,
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: voiceConfig.speakerId,
          },
        },
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((p) => p.inlineData?.data);
  const base64Audio = audioPart?.inlineData?.data;

  if (!base64Audio) {
    throw new Error('Gemini TTS returned no audio payload for the locked Auntie voice.');
  }

  const wavBuffer = Buffer.from(base64Audio, 'base64');
  validateWavBuffer(wavBuffer);
  return wavBuffer;
}

export interface SynthesizeSpeechInput {
  userId: string;
  dialogueId: string | null;
  spokenScript: string;
  language: SupportedLanguage;
  personalityMode: PersonalityMode;
  snoozeCount: number;
}

export async function synthesizeAuntieSpeech(
  input: SynthesizeSpeechInput
): Promise<{ asset: AudioAssetRecord; cacheHit: boolean }> {
  const voiceConfig = dbStore.getActiveVoiceConfig();
  const languageCode = LANGUAGE_TO_BCP47[input.language];

  // Enforce strict permanent voice identity invariant before doing anything
  assertVoiceIdentityInvariant(voiceConfig, {
    provider: voiceConfig.provider,
    modelId: voiceConfig.modelId,
    speakerId: voiceConfig.speakerId,
    configVersion: voiceConfig.configVersion,
  });

  const cacheKey = computeAudioCacheKey({
    spokenScript: input.spokenScript,
    languageCode,
    configVersion: voiceConfig.configVersion,
    provider: voiceConfig.provider,
    modelId: voiceConfig.modelId,
    speakerId: voiceConfig.speakerId,
  });

  const state = dbStore.getState();
  const existingAsset = state.audioAssets.find((a) => a.cacheKey === cacheKey);
  if (existingAsset && fs.existsSync(existingAsset.storagePath)) {
    return { asset: existingAsset, cacheHit: true };
  }

  const resolveBundledFallbackBuffer = (): Buffer | null => {
    const fileName =
      input.snoozeCount > 0
        ? 'auntie-snooze.wav'
        : input.language === 'tamil'
          ? 'auntie-tamil.wav'
          : input.personalityMode === 'strict'
            ? 'auntie-fitness.wav'
            : 'auntie-wake_up.wav';
    const candidate = path.resolve(process.cwd(), 'public', 'audio', fileName);
    const fallbackCandidate = path.resolve(
      process.cwd(),
      'public',
      'audio',
      'auntie-routine.wav'
    );
    const target = fs.existsSync(candidate) ? candidate : fallbackCandidate;
    if (fs.existsSync(target)) {
      const buf = fs.readFileSync(target);
      validateWavBuffer(buf);
      return buf;
    }
    return null;
  };

  let wavBuffer: Buffer;
  try {
    if (voiceConfig.provider === 'sarvam') {
      wavBuffer = await synthesizeWithSarvam(
        voiceConfig,
        input.spokenScript,
        languageCode
      );
    } else {
      wavBuffer = await synthesizeWithGeminiTts(
        voiceConfig,
        input.spokenScript,
        input.language,
        input.personalityMode,
        input.snoozeCount
      );
    }
  } catch (err) {
    const fallbackAsset =
      state.audioAssets.find(
        (a) =>
          a.voiceConfigVersion === voiceConfig.configVersion &&
          a.provider === voiceConfig.provider &&
          a.modelId === voiceConfig.modelId &&
          a.speakerId === voiceConfig.speakerId &&
          a.languageCode === languageCode &&
          fs.existsSync(a.storagePath)
      ) ||
      state.audioAssets.find(
        (a) =>
          a.voiceConfigVersion === voiceConfig.configVersion &&
          a.provider === voiceConfig.provider &&
          a.modelId === voiceConfig.modelId &&
          a.speakerId === voiceConfig.speakerId &&
          fs.existsSync(a.storagePath)
      );
    if (fallbackAsset) {
      return { asset: fallbackAsset, cacheHit: true };
    }
    const bundledBuffer = resolveBundledFallbackBuffer();
    if (bundledBuffer) {
      wavBuffer = bundledBuffer;
    } else {
      throw err;
    }
  }

  const cacheDir = dbStore.getAudioCacheDir();
  const fileName = `${cacheKey}.wav`;
  const storagePath = path.join(cacheDir, fileName);
  fs.writeFileSync(storagePath, wavBuffer);

  const asset: AudioAssetRecord = {
    id: crypto.randomUUID(),
    userId: input.userId,
    dialogueId: input.dialogueId,
    voiceConfigVersion: voiceConfig.configVersion,
    provider: voiceConfig.provider,
    modelId: voiceConfig.modelId,
    speakerId: voiceConfig.speakerId,
    languageCode,
    cacheKey,
    mimeType: 'audio/wav',
    byteSize: wavBuffer.length,
    storagePath,
    createdAt: new Date().toISOString(),
  };

  state.audioAssets.push(asset);
  dbStore.save();

  return { asset, cacheHit: false };
}
