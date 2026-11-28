import { afterEach, describe, expect, it, vi } from "vitest";
import { PREBUILT_VOICE_NAMES } from "@/config/family/prebuilt-voices";
import { setFamilyAdaptersForTest } from "./family/adapters";
import { MockVoiceProvider } from "./family/adapters/voice";
import type { VoiceRef } from "./family/types";
import { SentenceVoicer, type AudioClipEvent } from "./family/voice-pipeline";
import { BUILTIN_VOICES, builtinVoiceRef } from "./builtin-voices";

afterEach(() => {
  vi.unstubAllEnvs();
  setFamilyAdaptersForTest({});
});

describe("builtinVoiceRef", () => {
  it("gives every built-in character (and the reception) its own Gemini prebuilt voice", () => {
    const names = Object.values(BUILTIN_VOICES);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(PREBUILT_VOICE_NAMES).toContain(n);
    expect(Object.keys(BUILTIN_VOICES)).toEqual(expect.arrayContaining(["moderator", "yuta", "makoto", "keiko"]));
  });

  it("is off without Gemini TTS, so the browser voice is used", () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(builtinVoiceRef("yuta")).toBeNull();
  });

  it("returns the character's prebuilt voice when Gemini TTS is configured", () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    expect(builtinVoiceRef("makoto")).toMatchObject({ provider: "gemini", kind: "prebuilt", id: "Algenib" });
    expect(builtinVoiceRef("unknown")).toBeNull();
  });
});

describe("SentenceVoicer.feed", () => {
  it("synthesizes streamed text one complete sentence at a time, in order", async () => {
    // Family voices in one-on-one chat use sentence granularity.
    const provider = new MockVoiceProvider();
    const spoken: string[] = [];
    provider.synthesizeStream = async function* (input: { voice: VoiceRef; text: string }) {
      spoken.push(input.text);
      yield { pcm: new Uint8Array(480), sampleRate: 24_000 };
    };
    setFamilyAdaptersForTest({ voice: provider });
    const events: AudioClipEvent[] = [];
    const voice: VoiceRef = { provider: "gemini", kind: "prebuilt", id: "Puck", model: "m", createdAt: "", expiresAt: "" };
    const v = new SentenceVoicer(null, voice, (e) => events.push(e), Date.now(), "sentence");
    for (const piece of ["こんに", "ちは。元気", "ですか？また", "ね"]) v.feed(piece);
    v.flush();
    await v.finish("voice-user", "yuta").catch(() => undefined);
    expect(spoken).toEqual(["こんにちは。", "元気ですか？", "またね"]);
    expect(events.map((e) => [e.seq, e.text, e.data !== null])).toEqual([
      [0, "こんにちは。", true],
      [1, "元気ですか？", true],
      [2, "またね", true],
    ]);
  });

  it("synthesizes a built-in character's whole line in one request", async () => {
    const provider = new MockVoiceProvider();
    const spoken: string[] = [];
    provider.synthesizeStream = async function* (input: { voice: VoiceRef; text: string }) {
      spoken.push(input.text);
      yield { pcm: new Uint8Array(480), sampleRate: 24_000 };
    };
    setFamilyAdaptersForTest({ voice: provider });
    const voice: VoiceRef = { provider: "gemini", kind: "prebuilt", id: "Puck", model: "m", createdAt: "", expiresAt: "" };
    const v = SentenceVoicer.forVoice(voice, () => undefined, Date.now());
    for (const piece of ["こんに", "ちは。元気", "ですか？"]) v.feed(piece);
    v.flush();
    await v.finish("voice-user", "yuta").catch(() => undefined);
    expect(spoken).toEqual(["こんにちは。元気ですか？"]);
  });
});
