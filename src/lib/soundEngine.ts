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

/**
 * Call synchronously inside user interactions (button clicks, pointerdown, keydown)
 * so scheduled background alarms can play audio when actual phone time arrives.
 */
export async function unlockAudioEngine(): Promise<boolean> {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    // 1-sample silent tick unlocks Web Audio on iOS Safari & Chrome autoplay policies
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
    return ctx.state === 'running';
  } catch {
    return false;
  }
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
    await ctx.resume();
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
