/**
 * Phase 4: Gemini voice adapter (request shapes with a fake fetch), cascade TTS
 * ordering, latency/cost metrics, backchannel cache and voice-limit fallback.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "../db";
import { setFamilyAdaptersForTest } from "./adapters";
import { GeminiVoiceProvider, extractAudio, parseCreatedVoice, toPcmChunk } from "./adapters/gemini-voice";
import { MockVoiceProvider, VoiceLimitError, type AudioChunk } from "./adapters/voice";
import { pcm16ToWav } from "./audio";
import { createFamilyMember, createVoiceFor, recordConsent, uploadSetupFile } from "./setup";
import type { ChatStreamEvent } from "../types";
import type { VoiceRef } from "./types";
import { SentenceVoicer } from "./voice-pipeline";
import { cacheBackchannels, monthlyVoiceCost } from "./voice-service";

const USER = "voice-user";
const voiceRef: VoiceRef = { provider: "gemini", kind: "stored", id: "voice_abc", model: "gemini-3.8-flash-lite-tts", createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 1e10).toISOString() };

/** Provider that returns 0.5s of PCM per sentence, slower for earlier sentences. */
class SlowAudioProvider extends MockVoiceProvider {
  async *synthesizeStream(input: { text: string }): AsyncIterable<AudioChunk> {
    await new Promise((r) => setTimeout(r, input.text.length > 3 ? 30 : 1));
    yield { pcm: new Uint8Array(24_000), sampleRate: 24_000 };
  }
}

beforeAll(async () => {
  await prisma.user.create({ data: { id: USER } });
});
afterEach(() => {
  setFamilyAdaptersForTest({});
  vi.unstubAllGlobals();
});
afterAll(() => {
  delete process.env.GEMINI_API_KEY;
});

describe("Gemini response parsing", () => {
  it("reads voice ids and stateless keys from several shapes", () => {
    expect(parseCreatedVoice({ id: "voice_1", expire_time: "2027-01-01T00:00:00Z" })).toEqual({ id: "voice_1", key: undefined, expireTime: "2027-01-01T00:00:00Z" });
    expect(parseCreatedVoice({ replicated_voice: { key: "voicekey_2" } }).key).toBe("voicekey_2");
    expect(parseCreatedVoice({ name: "voices/voice_3" }).id).toBe("voice_3");
  });
  it("finds audio in REST steps and SDK output_audio", () => {
    expect(extractAudio({ steps: [{ type: "model_output", content: [{ type: "text", text: "x" }, { type: "audio", data: "QQ==", mime_type: "audio/L16;rate=24000" }] }] })).toEqual({ data: "QQ==", mimeType: "audio/L16;rate=24000" });
    expect(extractAudio({ output_audio: { data: "Qg==" } })?.data).toBe("Qg==");
    expect(extractAudio({})).toBeNull();
  });
  it("converts WAV and L16 to PCM chunks", () => {
    const wav = pcm16ToWav(new Uint8Array(100), 16_000);
    expect(toPcmChunk(wav, "audio/wav")).toMatchObject({ sampleRate: 16_000 });
    expect(toPcmChunk(wav, "audio/wav").pcm.length).toBe(100);
    expect(toPcmChunk(new Uint8Array(10), "audio/L16;codec=pcm;rate=24000").sampleRate).toBe(24_000);
  });
});

describe("GeminiVoiceProvider requests", () => {
  it("creates, synthesizes with and deletes a stored voice", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const calls: { url: string; method: string; body: Record<string, unknown> | null; key: string | null }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", body: init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null, key: new Headers(init.headers).get("x-goog-api-key") });
      if (url.endsWith("/voices")) return Response.json({ id: "voice_xyz", expire_time: "2027-11-18T00:00:00Z" });
      if (url.endsWith("/interactions")) return Response.json({ steps: [{ type: "model_output", content: [{ type: "audio", data: Buffer.from(new Uint8Array(48)).toString("base64"), mime_type: "audio/L16;rate=24000" }] }] });
      return new Response(null, { status: 200 });
    });
    const p = new GeminiVoiceProvider("stored");
    const ref = await p.createReplicatedVoice({ sourceAudio: new Uint8Array([1]), sourceMimeType: "audio/wav", consentAudio: new Uint8Array([2]), consentMimeType: "audio/wav", locale: "ja-JP", displayName: "村のたかし", model: "gemini-3.8-flash-lite-tts" });
    expect(ref).toMatchObject({ provider: "gemini", kind: "stored", id: "voice_xyz", expiresAt: "2027-11-18T00:00:00Z" });
    const create = calls[0]!;
    expect(create.key).toBe("test-key");
    expect(create.body).toMatchObject({ store: true, voice: { type: "replicated", model: "gemini-3.8-flash-lite-tts", replicated: { source_audio: { mime_type: "audio/wav" }, consent_audio: { mime_type: "audio/wav" } } } });

    const chunks = [];
    for await (const c of p.synthesizeStream({ voice: ref, text: "こんにちは" })) chunks.push(c);
    expect(chunks[0]?.pcm.length).toBe(48);
    expect(calls[1]?.body).toMatchObject({ model: "gemini-3.8-flash-lite-tts", response_format: { type: "audio" }, generation_config: { speech_config: [{ voice: "voice_xyz" }] } });

    await p.deleteVoice(ref);
    expect(calls[2]).toMatchObject({ method: "DELETE" });
    expect(calls[2]?.url).toMatch(/\/voices\/voice_xyz$/);
  });

  it("maps the voice limit to VoiceLimitError", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: { message: "Maximum number of voices (200) reached" } }), { status: 400 }));
    await expect(
      new GeminiVoiceProvider().createReplicatedVoice({ sourceAudio: new Uint8Array(), sourceMimeType: "audio/wav", consentAudio: new Uint8Array(), consentMimeType: "audio/wav", locale: "ja-JP", displayName: "x", model: "m" }),
    ).rejects.toBeInstanceOf(VoiceLimitError);
  });
});

describe("voice limit fallback", () => {
  it("keeps the default voice and the recordings when the limit is reached", async () => {
    const limited = new MockVoiceProvider();
    limited.createReplicatedVoice = async () => {
      throw new VoiceLimitError();
    };
    setFamilyAdaptersForTest({ voice: limited });
    let m = await createFamilyMember(USER, "孫");
    m = await recordConsent(m, { isAdult: true, scopes: { voice: true, appearance: false, persona: true } });
    m = await uploadSetupFile(m, "consent_audio", new Uint8Array([1]), "audio/wav");
    m = await uploadSetupFile(m, "source_audio", new Uint8Array([2]), "audio/wav");
    const r = await createVoiceFor(m);
    expect(r).toEqual({ voice: null, status: "limit_reached" });
  });
});

describe("cascade TTS", () => {
  it("sends clips in sentence order and records latency and seconds", async () => {
    setFamilyAdaptersForTest({ voice: new SlowAudioProvider() });
    const member = await prisma.familyMember.create({ data: { userId: USER, relation: "孫" } });
    const events: ChatStreamEvent[] = [];
    const v = new SentenceVoicer(member, { ...voiceRef, provider: "mock" }, (e) => events.push(e), Date.now());
    v.push("じいじ、こんにちは。");
    v.push("うん。");
    await v.finish(USER, "family-x");
    expect(events.map((e) => (e.type === "audio" ? e.seq : -1))).toEqual([0, 1]);
    const metric = await prisma.voiceTurnMetric.findFirst({ where: { userId: USER } });
    expect(metric?.synthesizedSeconds).toBeCloseTo(1, 3);
    expect(metric?.firstAudioMs).not.toBeNull();
    expect(metric?.totalMs).toBeGreaterThanOrEqual(metric?.firstAudioMs ?? 0);
    const cost = await monthlyVoiceCost(USER);
    expect(cost.turns).toBe(1);
    expect(cost.estimatedUsd).toBeGreaterThan(0);
  });

  it("sends data=null when synthesis fails so the client uses the default voice", async () => {
    const failing = new MockVoiceProvider();
    failing.synthesizeStream = async function* () {
      throw new Error("boom");
    };
    setFamilyAdaptersForTest({ voice: failing });
    const member = await prisma.familyMember.create({ data: { userId: USER, relation: "孫" } });
    const events: ChatStreamEvent[] = [];
    const v = new SentenceVoicer(member, voiceRef, (e) => events.push(e), Date.now());
    v.push("こんにちは。");
    await v.finish(USER, "family-x");
    expect(events[0]).toMatchObject({ type: "audio", seq: 0, data: null });
  });

  it("caches backchannels when a voice exists", async () => {
    setFamilyAdaptersForTest({ voice: new SlowAudioProvider() });
    let m = await createFamilyMember(USER, "孫");
    m = await recordConsent(m, { isAdult: true, scopes: { voice: true, appearance: false, persona: true } });
    m = await prisma.familyMember.update({ where: { id: m.id }, data: { voice: JSON.stringify({ ...voiceRef, provider: "mock" }) } });
    expect(await cacheBackchannels(m)).toBeGreaterThan(0);
    expect(await prisma.storedFile.count({ where: { familyMemberId: m.id, kind: "backchannel" } })).toBeGreaterThan(0);
  });
});
