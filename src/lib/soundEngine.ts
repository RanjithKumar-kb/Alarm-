// Shared Web Audio unlock & custom speech playback engine for reliable alarm ringing
// across desktop, mobile Safari/Chrome, Capacitor Android APK, and iframe previews.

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
 * Plays a gentle two-note chime via the shared AudioContext.
 * Used as a soft alert pulse before/between custom alarm voice repeats.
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

function getLangTag(
  text: string,
  language: 'tamil' | 'english' | 'tanglish' | 'hindi'
): string {
  if (/[\u0B80-\u0BFF]/.test(text) || language === 'tamil') {
    return 'ta-IN';
  }
  if (/[\u0900-\u097F]/.test(text) || language === 'hindi') {
    return 'hi-IN';
  }
  return 'en-IN';
}

function pickPreferredVoice(
  voices: SpeechSynthesisVoice[],
  langTag: string
): SpeechSynthesisVoice | undefined {
  const lowerTag = langTag.toLowerCase();
  const baseLang = lowerTag.slice(0, 2);
  const femaleHint = /female|woman|valluvar|pallavi|vani|shruti|neerja|heera|veena|aditi|raveena|sangeeta|lekha|priya|google.*(tamil|india|hindi)|samantha|karen/i;

  const exact = voices.filter((v) => v.lang.toLowerCase() === lowerTag);
  const byBase = voices.filter((v) => v.lang.toLowerCase().startsWith(baseLang));
  const india = voices.filter((v) => v.lang.toLowerCase().includes('-in'));

  return (
    exact.find((v) => femaleHint.test(v.name)) ||
    exact[0] ||
    byBase.find((v) => femaleHint.test(v.name)) ||
    byBase[0] ||
    india.find((v) => femaleHint.test(v.name)) ||
    india[0]
  );
}

interface AndroidNativeTtsBridge {
  speak?: (msg: string, lang: string) => void;
  stop?: () => void;
}

function getAndroidBridge(): AndroidNativeTtsBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { AndroidNativeTts?: AndroidNativeTtsBridge })
    .AndroidNativeTts;
}

/**
 * Speaks the exact custom alarm script using Android WebView native TTS bridge
 * (inside APK builds) or browser Web Speech API, preferring female ta-IN / en-IN voices.
 */
export function speakOfflineDialogue(
  text: string,
  language: 'tamil' | 'english' | 'tanglish' | 'hindi',
  options?: { onStart?: () => void; onEnd?: () => void }
): { supported: boolean; stop: () => void } {
  const cleanText = text.trim();
  if (typeof window === 'undefined' || !cleanText) {
    return { supported: false, stop: () => {} };
  }

  const langTag = getLangTag(cleanText, language);
  const androidBridge = getAndroidBridge();

  if (androidBridge?.speak) {
    let cancelled = false;
    const estMs = Math.max(3600, Math.min(18000, cleanText.length * 95));
    try {
      options?.onStart?.();
      androidBridge.speak(cleanText, langTag);
      const timer = window.setTimeout(() => {
        if (!cancelled) {
          options?.onEnd?.();
        }
      }, estMs);
      return {
        supported: true,
        stop: () => {
          cancelled = true;
          window.clearTimeout(timer);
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

  let stopped = false;
  let voicesListener: (() => void) | null = null;
  let retryTimeout: number | null = null;

  const speakNow = () => {
    if (stopped) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = langTag;
      utterance.rate = 0.94;
      utterance.pitch = 1.04;

      const voices = window.speechSynthesis.getVoices();
      const preferred = pickPreferredVoice(voices, langTag);
      if (preferred) {
        utterance.voice = preferred;
      }

      utterance.onstart = () => {
        if (!stopped) options?.onStart?.();
      };
      utterance.onend = () => {
        if (!stopped) options?.onEnd?.();
      };
      utterance.onerror = () => {
        if (!stopped) options?.onEnd?.();
      };

      window.speechSynthesis.speak(utterance);
    } catch {
      if (!stopped) options?.onEnd?.();
    }
  };

  try {
    const initialVoices = window.speechSynthesis.getVoices();
    if (initialVoices.length === 0 && 'addEventListener' in window.speechSynthesis) {
      let triggered = false;
      const runOnce = () => {
        if (triggered || stopped) return;
        triggered = true;
        if (voicesListener) {
          window.speechSynthesis.removeEventListener('voiceschanged', voicesListener);
          voicesListener = null;
        }
        if (retryTimeout !== null) {
          window.clearTimeout(retryTimeout);
          retryTimeout = null;
        }
        speakNow();
      };
      voicesListener = runOnce;
      window.speechSynthesis.addEventListener('voiceschanged', voicesListener);
      retryTimeout = window.setTimeout(runOnce, 300);
    } else {
      speakNow();
    }

    return {
      supported: true,
      stop: () => {
        stopped = true;
        if (voicesListener) {
          window.speechSynthesis.removeEventListener('voiceschanged', voicesListener);
          voicesListener = null;
        }
        if (retryTimeout !== null) {
          window.clearTimeout(retryTimeout);
          retryTimeout = null;
        }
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

/**
 * Repeats the exact custom spoken message in a loop with a soft morning chime
 * between cycles until stop() is called.
 */
export function startCustomSpeechAlarmLoop(
  text: string,
  language: 'tamil' | 'english' | 'tanglish' | 'hindi',
  onStatus?: (speaking: boolean) => void
): { supported: boolean; stop: () => void } {
  let stopped = false;
  let activeHandle: { supported: boolean; stop: () => void } | null = null;
  let pauseTimer: number | null = null;

  const scheduleNext = (delayMs: number) => {
    if (stopped) return;
    pauseTimer = window.setTimeout(() => {
      if (stopped) return;
      playMorningChime();
      pauseTimer = window.setTimeout(() => {
        if (!stopped) runCycle();
      }, 650);
    }, delayMs);
  };

  const runCycle = () => {
    if (stopped) return;
    activeHandle = speakOfflineDialogue(text, language, {
      onStart: () => {
        if (!stopped) onStatus?.(true);
      },
      onEnd: () => {
        if (!stopped) {
          onStatus?.(false);
          scheduleNext(2200);
        }
      },
    });

    if (activeHandle.supported) {
      onStatus?.(true);
    } else {
      onStatus?.(false);
      // Still gently chime if browser exposes no speech synthesis engine
      pauseTimer = window.setTimeout(() => {
        if (!stopped) {
          playMorningChime();
          scheduleNext(2400);
        }
      }, 400);
    }
  };

  playMorningChime();
  const initialSupported = Boolean(
    getAndroidBridge()?.speak ||
      (typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        typeof SpeechSynthesisUtterance !== 'undefined')
  );
  pauseTimer = window.setTimeout(runCycle, 450);

  return {
    supported: initialSupported,
    stop: () => {
      stopped = true;
      onStatus?.(false);
      if (pauseTimer !== null) {
        window.clearTimeout(pauseTimer);
        pauseTimer = null;
      }
      if (activeHandle) {
        activeHandle.stop();
        activeHandle = null;
      }
    },
  };
}
