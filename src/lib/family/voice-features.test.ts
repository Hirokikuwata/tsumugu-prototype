import { describe, expect, it } from "vitest";
import { extractVoiceFeatures, rankVoices, semitones, voiceDistance, type VoiceFeatures } from "./voice-features";

const RATE = 24_000;

/** A buzzy "voice": harmonics of f0, loudness pulsing `syllables` times a second. */
function voice(f0: number, sec: number, syllables = 5, glide = 0): Float32Array {
  const out = new Float32Array(Math.round(sec * RATE));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const f = f0 * 2 ** ((glide * Math.sin(2 * Math.PI * 0.7 * t)) / 12);
    phase += (2 * Math.PI * f) / RATE;
    let s = 0;
    for (let h = 1; h <= 8; h++) s += Math.sin(h * phase) / h;
    const env = 0.6 + 0.4 * Math.sin(2 * Math.PI * syllables * t);
    out[i] = 0.2 * s * env;
  }
  return out;
}

describe("voice features", () => {
  it("measures the pitch", () => {
    const low = extractVoiceFeatures(voice(120, 3), RATE)!;
    const high = extractVoiceFeatures(voice(220, 3), RATE)!;
    expect(low.pitch).toBeCloseTo(semitones(120), 0);
    expect(high.pitch).toBeCloseTo(semitones(220), 0);
  });

  it("sees a moving pitch as a wider range", () => {
    const flat = extractVoiceFeatures(voice(150, 3), RATE)!;
    const lively = extractVoiceFeatures(voice(150, 3, 5, 4), RATE)!;
    expect(lively.pitchRange).toBeGreaterThan(flat.pitchRange + 2);
  });

  it("roughly counts syllables", () => {
    const slow = extractVoiceFeatures(voice(150, 4, 3), RATE)!;
    const fast = extractVoiceFeatures(voice(150, 4, 7), RATE)!;
    expect(fast.rate).toBeGreaterThan(slow.rate);
  });

  it("returns null for silence", () => {
    expect(extractVoiceFeatures(new Float32Array(RATE * 2), RATE)).toBeNull();
  });

  it("ranks the closest voices first, mostly by pitch", () => {
    const f = (pitch: number): VoiceFeatures => ({ pitch, pitchRange: 3, brightness: 1500, rate: 5, voicedSec: 5 });
    const catalog = [
      { name: "low", features: f(2) },
      { name: "mid", features: f(8) },
      { name: "high", features: f(15) },
      { name: "higher", features: f(18) },
    ];
    expect(rankVoices(f(14), catalog, 2).map((v) => v.name)).toEqual(["high", "higher"]);
    expect(voiceDistance(f(5), f(5))).toBe(0);
  });
});
