/**
 * Audio helpers shared by the browser (recording) and the server (TTS output).
 * Pure functions only, so they can be unit tested.
 */

export const TARGET_SAMPLE_RATE = 24_000;

/** Wrap 16-bit little-endian mono PCM in a WAV container. */
export function pcm16ToWav(pcm: Uint8Array, sampleRate: number): Uint8Array {
  const header = new ArrayBuffer(44);
  const v = new DataView(header);
  const writeStr = (offset: number, s: string): void => {
    for (let i = 0; i < s.length; i++) v.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  v.setUint32(4, 36 + pcm.byteLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  writeStr(36, "data");
  v.setUint32(40, pcm.byteLength, true);
  const out = new Uint8Array(44 + pcm.byteLength);
  out.set(new Uint8Array(header), 0);
  out.set(pcm, 44);
  return out;
}

export function floatToPcm16(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  const v = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    v.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return out;
}

export function pcmDurationSeconds(pcmBytes: number, sampleRate: number): number {
  return pcmBytes / 2 / sampleRate;
}

export interface QualityReport {
  durationSec: number;
  issues: string[];
}

const db = (x: number): number => (x > 0 ? 20 * Math.log10(x) : -120);

/**
 * Simple checks before uploading a recording: length, loudness, clipping and
 * background noise (quietest 10% of 50ms frames).
 */
export function analyzeRecording(samples: Float32Array, sampleRate: number, range: { minSec: number; maxSec: number }): QualityReport {
  const durationSec = samples.length / sampleRate;
  let sum = 0;
  let peak = 0;
  for (const s of samples) {
    sum += s * s;
    peak = Math.max(peak, Math.abs(s));
  }
  const rms = samples.length ? Math.sqrt(sum / samples.length) : 0;

  const frame = Math.max(1, Math.floor(sampleRate * 0.05));
  const frames: number[] = [];
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let fs = 0;
    for (let j = i; j < i + frame; j++) fs += (samples[j] ?? 0) ** 2;
    frames.push(Math.sqrt(fs / frame));
  }
  frames.sort((a, b) => a - b);
  const quiet = frames.slice(0, Math.max(1, Math.floor(frames.length * 0.1)));
  const noise = quiet.length ? quiet.reduce((a, b) => a + b, 0) / quiet.length : 0;

  const issues: string[] = [];
  if (durationSec < range.minSec) issues.push(`短すぎます（${Math.round(range.minSec)}秒以上話してください）`);
  if (durationSec > range.maxSec) issues.push(`長すぎます（${Math.round(range.maxSec)}秒以内にしてください）`);
  if (db(rms) < -40) issues.push("声が小さいようです。端末を口に近づけてください");
  if (peak >= 0.99) issues.push("音が割れています。端末を少し離してください");
  if (db(noise) > -45 && db(rms) - db(noise) < 15) issues.push("まわりの音が大きいようです。静かな場所で録り直してください");
  return { durationSec, issues };
}

/** Linear resampling to the target rate (good enough for speech). */
export function resample(samples: Float32Array, fromRate: number, toRate = TARGET_SAMPLE_RATE): Float32Array {
  if (fromRate === toRate) return samples;
  const ratio = fromRate / toRate;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    out[i] = (samples[i0] ?? 0) * (1 - frac) + (samples[i0 + 1] ?? samples[i0] ?? 0) * frac;
  }
  return out;
}

const SILENCE_RMS = 0.0056; // about -45 dB

/** Cut silence at both ends (keeping a little padding) using 20ms frames. */
export function trimSilence(samples: Float32Array, sampleRate: number, padSec = 0.15): Float32Array {
  const frame = Math.max(1, Math.floor(sampleRate * 0.02));
  let first = -1;
  let last = -1;
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let fs = 0;
    for (let j = i; j < i + frame; j++) fs += (samples[j] ?? 0) ** 2;
    if (Math.sqrt(fs / frame) > SILENCE_RMS) {
      if (first < 0) first = i;
      last = i + frame;
    }
  }
  if (first < 0) return new Float32Array(0);
  const pad = Math.floor(sampleRate * padSec);
  return samples.slice(Math.max(0, first - pad), Math.min(samples.length, last + pad));
}

/**
 * Build the voice sample from the interview answers: each answer is trimmed, very
 * short ones (a "yes", a skip) are dropped, and the rest are joined in order with a
 * short pause, up to `maxSec`. Returns an empty array when nothing usable is left.
 */
export function buildVoiceClip(segments: Float32Array[], sampleRate: number, { maxSec = 30, minSegmentSec = 1, gapSec = 0.3 } = {}): Float32Array {
  const max = Math.floor(maxSec * sampleRate);
  const gap = Math.floor(gapSec * sampleRate);
  const parts = segments.map((s) => trimSilence(s, sampleRate)).filter((s) => s.length >= minSegmentSec * sampleRate);
  const out = new Float32Array(Math.min(max, parts.reduce((n, p) => n + p.length + gap, 0)));
  let pos = 0;
  for (const p of parts) {
    if (pos >= max) break;
    const take = p.subarray(0, Math.min(p.length, max - pos));
    out.set(take, pos);
    pos += take.length + gap;
  }
  return out.subarray(0, Math.min(out.length, Math.max(0, pos - gap)));
}
