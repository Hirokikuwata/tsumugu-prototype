/**
 * Simple voice features for matching a family member's recording to the closest
 * prebuilt voice. Pure functions (no DOM, no Node APIs), so the browser can measure
 * the recording itself and send only these numbers, and the catalog script can
 * measure the prebuilt samples the same way.
 */
import { resample } from "./audio";

export interface VoiceFeatures {
  /** Median pitch in semitones relative to 100 Hz (about +3 for 120 Hz, +14 for 220 Hz). */
  pitch: number;
  /** Spread of the pitch (interquartile range, semitones): how much the voice moves. */
  pitchRange: number;
  /** Median spectral centroid of voiced frames (Hz): darker ↔ brighter. */
  brightness: number;
  /** Loudness peaks per second of speech (a rough syllable rate). */
  rate: number;
  /** Seconds of voiced speech the numbers are based on. */
  voicedSec: number;
}

const PITCH_RATE = 8000;
const FRAME = 320; // 40 ms at 8 kHz
const HOP = 160; // 20 ms
const MIN_F0 = 60;
const MAX_F0 = 400;
const FFT_SIZE = 1024;

export const semitones = (hz: number): number => 12 * Math.log2(hz / 100);

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Pitch of one frame by normalised autocorrelation, or null when unvoiced. */
function framePitch(x: Float32Array, start: number): number | null {
  let mean = 0;
  for (let i = 0; i < FRAME; i++) mean += x[start + i] ?? 0;
  mean /= FRAME;
  const f = new Float32Array(FRAME);
  let energy = 0;
  for (let i = 0; i < FRAME; i++) {
    f[i] = (x[start + i] ?? 0) - mean;
    energy += f[i]! * f[i]!;
  }
  if (Math.sqrt(energy / FRAME) < 0.01) return null;

  const minLag = Math.floor(PITCH_RATE / MAX_F0);
  const maxLag = Math.ceil(PITCH_RATE / MIN_F0);
  const r = new Float32Array(maxLag + 2);
  let best = 0;
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let num = 0;
    let e1 = 0;
    let e2 = 0;
    for (let i = 0; i + lag < FRAME; i++) {
      num += f[i]! * f[i + lag]!;
      e1 += f[i]! * f[i]!;
      e2 += f[i + lag]! * f[i + lag]!;
    }
    r[lag] = e1 > 0 && e2 > 0 ? num / Math.sqrt(e1 * e2) : 0;
    if (lag <= maxLag) best = Math.max(best, r[lag]!);
  }
  if (best < 0.55) return null;
  // The shortest lag that is a local peak close to the best one (avoids octave errors).
  for (let lag = minLag + 1; lag <= maxLag; lag++) {
    const v = r[lag]!;
    if (v >= best * 0.9 && v >= r[lag - 1]! && v >= r[lag + 1]!) {
      const a = r[lag - 1]!;
      const c = r[lag + 1]!;
      const denom = a - 2 * v + c;
      const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
      return PITCH_RATE / (lag + Math.max(-0.5, Math.min(0.5, shift)));
    }
  }
  return null;
}

/** In-place iterative radix-2 FFT (re/im of length FFT_SIZE). */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const ar = re[i + k + len / 2]!;
        const ai = im[i + k + len / 2]!;
        const tr = ar * wr - ai * wi;
        const ti = ar * wi + ai * wr;
        re[i + k + len / 2] = re[i + k]! - tr;
        im[i + k + len / 2] = im[i + k]! - ti;
        re[i + k] = re[i + k]! + tr;
        im[i + k] = im[i + k]! + ti;
      }
    }
  }
}

function spectralCentroid(samples: Float32Array, sampleRate: number, center: number): number | null {
  const start = Math.round(center - FFT_SIZE / 2);
  if (start < 0 || start + FFT_SIZE > samples.length) return null;
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) re[i] = (samples[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
  fft(re, im);
  const lo = Math.ceil((80 * FFT_SIZE) / sampleRate);
  const hi = Math.min(FFT_SIZE / 2, Math.floor((8000 * FFT_SIZE) / sampleRate));
  let num = 0;
  let den = 0;
  for (let k = lo; k <= hi; k++) {
    const mag = Math.hypot(re[k]!, im[k]!);
    num += mag * ((k * sampleRate) / FFT_SIZE);
    den += mag;
  }
  return den > 0 ? num / den : null;
}

/** Null when there is too little voiced speech (under about half a second). */
export function extractVoiceFeatures(samples: Float32Array, sampleRate: number): VoiceFeatures | null {
  const x = resample(samples, sampleRate, PITCH_RATE);
  const pitches: number[] = [];
  const centroids: number[] = [];
  const envelope: number[] = [];

  for (let start = 0; start + FRAME <= x.length; start += HOP) {
    let e = 0;
    for (let i = 0; i < FRAME; i++) e += (x[start + i] ?? 0) ** 2;
    envelope.push(Math.sqrt(e / FRAME));
    const f0 = framePitch(x, start);
    if (f0 === null) continue;
    pitches.push(semitones(f0));
    const c = spectralCentroid(samples, sampleRate, ((start + FRAME / 2) / PITCH_RATE) * sampleRate);
    if (c !== null) centroids.push(c);
  }
  if (pitches.length < 25) return null;

  // Rough syllable rate: local loudness peaks (±60 ms) over the time spent speaking.
  const smooth = envelope.map((_, i) => ((envelope[i - 1] ?? envelope[i]!) + envelope[i]! * 2 + (envelope[i + 1] ?? envelope[i]!)) / 4);
  const loudest = Math.max(...smooth);
  const threshold = Math.max(0.01, loudest * 0.15);
  let peaks = 0;
  let speaking = 0;
  for (let i = 0; i < smooth.length; i++) {
    const v = smooth[i]!;
    if (v < threshold) continue;
    speaking++;
    let isPeak = true;
    for (let j = Math.max(0, i - 3); j <= Math.min(smooth.length - 1, i + 3); j++) if (j !== i && smooth[j]! > v) isPeak = false;
    if (isPeak) peaks++;
  }

  pitches.sort((a, b) => a - b);
  centroids.sort((a, b) => a - b);
  return {
    pitch: quantile(pitches, 0.5),
    pitchRange: quantile(pitches, 0.75) - quantile(pitches, 0.25),
    brightness: quantile(centroids, 0.5),
    rate: speaking > 0 ? peaks / (speaking * (HOP / PITCH_RATE)) : 0,
    voicedSec: (pitches.length * HOP) / PITCH_RATE,
  };
}

/**
 * How different two voices sound, mostly by pitch (the thing people notice first).
 * Brightness depends on the microphone, so it counts less.
 */
export function voiceDistance(a: VoiceFeatures, b: VoiceFeatures): number {
  const pitch = (a.pitch - b.pitch) / 2;
  const range = (a.pitchRange - b.pitchRange) / 3;
  const bright = a.brightness > 0 && b.brightness > 0 ? Math.log2(a.brightness / b.brightness) / 0.5 : 0;
  const rate = (a.rate - b.rate) / 1.5;
  return Math.sqrt(pitch ** 2 + range ** 2 + 0.4 * bright ** 2 + 0.3 * rate ** 2);
}

export function rankVoices<T extends { features: VoiceFeatures }>(target: VoiceFeatures, catalog: T[], n = 3): (T & { distance: number })[] {
  return catalog
    .map((v) => ({ ...v, distance: voiceDistance(target, v.features) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, n);
}
