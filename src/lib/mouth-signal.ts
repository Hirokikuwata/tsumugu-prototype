/**
 * Mouth state that follows the playing voice. The volume is sampled every animation
 * frame, but listeners are notified only when the mouth opens or closes, so the
 * avatar re-renders a few times per second instead of the whole screen at 60 fps.
 */

/** Volume (0–1) above which the mouth is drawn open. */
export const MOUTH_OPEN_THRESHOLD = 0.15;

export interface MouthSignal {
  /** 1 while the mouth is open, 0 while closed. */
  get: () => number;
  subscribe: (listener: () => void) => () => void;
}

export interface WritableMouthSignal extends MouthSignal {
  /** Feed the current volume (0–1). */
  set: (volume: number) => void;
}

/** Output volume (0–1) from analyser time-domain bytes (128 = silence). */
export function volumeFromSamples(data: Uint8Array): number {
  if (data.length === 0) return 0;
  let sum = 0;
  for (const v of data) sum += ((v - 128) / 128) ** 2;
  return Math.min(1, Math.sqrt(sum / data.length) * 5);
}

export function createMouthSignal(): WritableMouthSignal {
  let open = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => open,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: (volume) => {
      const next = volume > MOUTH_OPEN_THRESHOLD ? 1 : 0;
      if (next === open) return;
      open = next;
      for (const l of listeners) l();
    },
  };
}
