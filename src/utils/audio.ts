export interface SoundEffects {
  tap(noteIndex: number): void;
  wrong(): void;
  miss(): void;
  dispose(): void;
}

const SCALE = [523.25, 587.33, 659.25, 698.46, 783.99, 880.0, 987.77, 1046.5];

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  const fallback = window as Window & { webkitAudioContext?: AudioContextCtor };
  return window.AudioContext ?? fallback.webkitAudioContext ?? null;
}

export function createSoundEffects(isMuted: () => boolean): SoundEffects {
  let audioCtx: AudioContext | null = null;

  const tone = (
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
  ): void => {
    if (isMuted()) return;
    try {
      const Ctor = getAudioContextCtor();
      if (!Ctor) return;
      if (!audioCtx) audioCtx = new Ctor();
      const context = audioCtx;
      if (context.state === "suspended") void context.resume();

      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      oscillator.frequency.value = freq;
      gain.gain.setValueAtTime(volume, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        context.currentTime + duration,
      );
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + duration);
    } catch {
      // Audio is optional; gameplay continues without it.
    }
  };

  return {
    tap(noteIndex: number): void {
      tone(SCALE[noteIndex % SCALE.length], 0.15, "triangle", 0.09);
    },
    wrong(): void {
      tone(190, 0.18, "sawtooth", 0.13);
      window.setTimeout(() => tone(120, 0.26, "sawtooth", 0.11), 110);
    },
    miss(): void {
      tone(150, 0.28, "square", 0.11);
      window.setTimeout(() => tone(96, 0.3, "square", 0.09), 130);
    },
    dispose(): void {
      if (!audioCtx) return;
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    },
  };
}