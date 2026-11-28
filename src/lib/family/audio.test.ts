import { describe, expect, it } from "vitest";
import { analyzeRecording, floatToPcm16, pcm16ToWav, resample, buildVoiceClip, trimSilence } from "./audio";

const RATE = 24_000;
const tone = (sec: number, amp: number, noise = 0): Float32Array =>
  Float32Array.from({ length: Math.floor(sec * RATE) }, (_, i) => {
    const speaking = Math.floor(i / (RATE * 0.5)) % 2 === 0; // speech with pauses
    return (speaking ? amp * Math.sin((2 * Math.PI * 220 * i) / RATE) : 0) + noise * (Math.random() * 2 - 1);
  });

describe("wav", () => {
  it("writes a 24kHz mono 16-bit WAV with two seconds of PCM data", () => {
    const wav = pcm16ToWav(floatToPcm16(new Float32Array(RATE * 2)), RATE);
    const v = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(RATE);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(28, true)).toBe(RATE * 2);
    expect(v.getUint32(40, true)).toBe(RATE * 2 * 2);
    expect(wav.byteLength).toBe(44 + RATE * 2 * 2);
  });

  it("resamples 48kHz to 24kHz", () => {
    expect(resample(new Float32Array(48_000), 48_000).length).toBe(24_000);
  });
});

describe("analyzeRecording", () => {
  const range = { minSec: 10, maxSec: 30 };
  it("accepts clean speech of the right length", () => {
    expect(analyzeRecording(tone(15, 0.3), RATE, range).issues).toEqual([]);
  });
  it("flags short, quiet, clipped and noisy recordings", () => {
    expect(analyzeRecording(tone(3, 0.3), RATE, range).issues.join()).toContain("短すぎ");
    expect(analyzeRecording(tone(15, 0.005), RATE, range).issues.join()).toContain("小さい");
    expect(analyzeRecording(tone(15, 1.2), RATE, range).issues.join()).toContain("割れて");
    expect(analyzeRecording(tone(15, 0.05, 0.05), RATE, range).issues.join()).toContain("まわりの音");
  });
});

describe("voice clip from interview answers", () => {
  const rate = 1000;
  const tone = (sec: number, amp = 0.3): Float32Array => Float32Array.from({ length: Math.round(sec * rate) }, (_, i) => amp * Math.sin(i / 3));
  const withSilence = (inner: Float32Array, sec: number): Float32Array => {
    const pad = new Float32Array(Math.round(sec * rate));
    const out = new Float32Array(pad.length * 2 + inner.length);
    out.set(inner, pad.length);
    return out;
  };

  it("trims silence at both ends but keeps a little padding", () => {
    const trimmed = trimSilence(withSilence(tone(2), 3), rate);
    expect(trimmed.length / rate).toBeGreaterThan(2);
    expect(trimmed.length / rate).toBeLessThan(2.5);
    expect(trimSilence(new Float32Array(rate * 2), rate)).toHaveLength(0);
  });

  it("drops very short answers and joins the rest with a pause", () => {
    const clip = buildVoiceClip([withSilence(tone(4), 1), tone(0.5), withSilence(tone(5), 1)], rate);
    const sec = clip.length / rate;
    expect(sec).toBeGreaterThan(9);
    expect(sec).toBeLessThan(10.5);
  });

  it("stops at the maximum length", () => {
    const clip = buildVoiceClip([tone(20), tone(20)], rate, { maxSec: 30 });
    expect(clip.length).toBe(30 * rate);
  });

  it("is empty when nothing usable was recorded", () => {
    expect(buildVoiceClip([new Float32Array(rate * 3), tone(0.4)], rate)).toHaveLength(0);
  });
});
