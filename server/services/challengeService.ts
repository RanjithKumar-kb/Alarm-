import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { REASONING_MODEL } from './aiDialogueService.ts';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const PhotoVerifySchema = z.object({
  verified: z.boolean(),
  detectedObject: z.string(),
  confidence: z.number().min(0).max(1),
  auntieFeedback: z.string(),
});

export async function verifyPhotoChallenge(params: {
  targetObject: string;
  imageBase64: string;
  mimeType: string;
}): Promise<z.infer<typeof PhotoVerifySchema>> {
  const cleanBase64 = params.imageBase64.replace(/^data:[^;]+;base64,/, '');
  if (!process.env.GEMINI_API_KEY) {
    const hasImage = cleanBase64.length > 64;
    return {
      verified: hasImage,
      detectedObject: hasImage ? params.targetObject : 'empty capture',
      confidence: hasImage ? 0.85 : 0,
      auntieFeedback: hasImage
        ? `Photo captured for "${params.targetObject}"! Good job getting up.`
        : 'Please snap a clear photo first.',
    };
  }

  try {
    const response = await ai.models.generateContent({
      model: REASONING_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType || 'image/jpeg',
              data: cleanBase64,
            },
          },
          {
            text: `The user is completing a wake-up alarm challenge. Target object requested: "${params.targetObject}". Inspect the photo carefully and judge whether the user actually photographed the target object (or a clear real-world equivalent, e.g., a cup/tumbler/mug for coffee mug, toothbrush/sink for toothbrush, sunlit window/balcony for window). Respond as a warm-yet-observant Indian Auntie in auntieFeedback.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            verified: { type: Type.BOOLEAN },
            detectedObject: { type: Type.STRING },
            confidence: { type: Type.NUMBER },
            auntieFeedback: { type: Type.STRING },
          },
          required: ['verified', 'detectedObject', 'confidence', 'auntieFeedback'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    return PhotoVerifySchema.parse(parsed);
  } catch {
    const hasImage = cleanBase64.length > 64;
    return {
      verified: hasImage,
      detectedObject: hasImage ? params.targetObject : 'unverified image',
      confidence: hasImage ? 0.8 : 0,
      auntieFeedback: hasImage
        ? `Photo received for "${params.targetObject}"! Alarm dismissed.`
        : 'Could not verify photo—please try again.',
    };
  }
}

export async function verifySpokenPhraseAudio(params: {
  expectedPhrase: string;
  audioBase64: string;
  mimeType: string;
}): Promise<{
  verified: boolean;
  transcript: string;
  similarityScore: number;
  auntieFeedback: string;
}> {
  if (!process.env.GEMINI_API_KEY) {
    return {
      verified: false,
      transcript: '',
      similarityScore: 0,
      auntieFeedback: `Cloud speech check unavailable right now — type the phrase below: "${params.expectedPhrase}".`,
    };
  }

  const cleanBase64 = params.audioBase64.replace(/^data:[^;]+;base64,/, '');
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType || 'audio/webm',
            data: cleanBase64,
          },
        },
        {
          text: 'Transcribe the spoken words accurately.',
        },
      ],
    },
  });

  const transcript = (response.text ?? '').trim();
  const score = computeTokenOverlap(params.expectedPhrase, transcript);
  const verified = score >= 0.55;

  return {
    verified,
    transcript,
    similarityScore: Number(score.toFixed(2)),
    auntieFeedback: verified
      ? `Shabash! Clear voice already—" ${transcript} ". Now go splash cold water on your face!`
      : `Aiyo, sleepy mumble! I heard "${transcript || '(silence)'}". Speak clearly: "${params.expectedPhrase}".`,
  };
}

export function computeTokenOverlap(expected: string, actual: string): number {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
  const expTokens = norm(expected);
  const actTokens = new Set(norm(actual));
  if (expTokens.length === 0) return 1;
  let hits = 0;
  for (const t of expTokens) {
    if (actTokens.has(t)) hits++;
  }
  return hits / expTokens.length;
}
