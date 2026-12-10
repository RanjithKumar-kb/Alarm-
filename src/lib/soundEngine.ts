// Shared Web Audio unlock & fallback playback engine for reliable alarm ringing
// across desktop, mobile Safari/Chrome, and embedded iframe previews.

let sharedAudioCtx: AudioContext | null = null;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

export function getSharedAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

let audioUnlocked = false;
let unlockPromise: Promise<boolean> | null = null;

/**
 * Call inside user interactions (button clicks, pointerdown, keydown)
 * so scheduled background alarms can play audio when actual phone time arrives.
 * Never blocks indefinitely if the browser defers AudioContext.resume() on mobile.
 */
export async function unlockAudioEngine(): Promise<boolean> {
  if (audioUnlocked && sharedAudioCtx && sharedAudioCtx.state === 'running') {
    return true;
  }
  if (unlockPromise) {
    return unlockPromise;
  }

  unlockPromise = (async () => {
    try {
      const ctx = getSharedAudioContext();
      if (!ctx) return false;
      if (ctx.state === 'suspended') {
        await Promise.race([
          ctx.resume().catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 120)),
        ]);
      }
      if (ctx.state === 'running') {
        // 1-sample silent tick unlocks Web Audio on iOS Safari & Chrome autoplay policies
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
        audioUnlocked = true;
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      unlockPromise = null;
    }
  })();

  return unlockPromise;
}

/**
 * Plays a gentle two-note morning chime via the shared AudioContext.
 * Used as an immediate audible cue while Auntie's WAV is loading or if voice failed.
 */
export function playMorningChime(): boolean {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    if (ctx.state !== 'running') return false;

    const now = ctx.currentTime;
    const notes = [523.25, 659.25];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.22;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 1.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 1.1);
    });
    return true;
  } catch {
    return false;
  }
}

export interface WebAudioPlaybackHandle {
  stop: () => void;
}

/**
 * Fallback playback using decoded PCM in Web Audio API if HTMLAudioElement.play()
 * is blocked by strict media-element autoplay rules.
 */
export async function playWavViaWebAudio(
  blobUrl: string,
  loop = true
): Promise<WebAudioPlaybackHandle> {
  const ctx = getSharedAudioContext();
  if (!ctx) {
    throw new Error('Web Audio API is unavailable in this browser.');
  }
  if (ctx.state === 'suspended') {
    await Promise.race([
      ctx.resume().catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 140)),
    ]);
  }
  if (ctx.state !== 'running') {
    throw new Error('AudioContext is suspended awaiting user interaction.');
  }

  const res = await fetch(blobUrl);
  const arrayBuffer = await res.arrayBuffer();
  const audioBuffer = await ctx.decodeAudioData(arrayBuffer);

  const source = ctx.createBufferSource();
  source.buffer = audioBuffer;
  source.loop = loop;
  source.connect(ctx.destination);
  source.start(0);

  return {
    stop: () => {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Already stopped
      }
    },
  };
}

/**
 * On-device SpeechSynthesis fallback (Android WebView native bridge or Web Speech API)
 * when running standalone/offline on a phone without cached server WAV files.
 */
export function speakOfflineDialogue(
  text: string,
  language: 'tamil' | 'english' | 'tanglish' | 'hindi'
): { supported: boolean; stop: () => void } {
  if (typeof window === 'undefined') {
    return { supported: false, stop: () => {} };
  }

  const langTag =
    language === 'tamil'
      ? 'ta-IN'
      : language === 'hindi'
        ? 'hi-IN'
        : 'en-IN';

  const androidBridge = (
    window as unknown as {
      AndroidNativeTts?: {
        speak?: (msg: string, lang: string) => void;
        stop?: () => void;
      };
    }
  ).AndroidNativeTts;

  if (androidBridge?.speak) {
    try {
      androidBridge.speak(text, langTag);
      return {
        supported: true,
        stop: () => {
          try {
            androidBridge.stop?.();
          } catch {
            // Ignore stop error
          }
        },
      };
    } catch {
      // Fall through to Web Speech API
    }
  }

  if (
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return { supported: false, stop: () => {} };
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = langTag;
    utterance.rate = 0.96;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang.toLowerCase() === langTag.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(langTag.slice(0, 2))) ||
      voices.find((v) => v.lang.toLowerCase().includes('in'));
    if (preferred) {
      utterance.voice = preferred;
    }

    window.speechSynthesis.speak(utterance);
    return {
      supported: true,
      stop: () => {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore cancel error
        }
      },
    };
  } catch {
    return { supported: false, stop: () => {} };
  }
}
