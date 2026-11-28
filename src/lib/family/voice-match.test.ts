/**
 * Match mode: the character speaks with the prebuilt voice closest to the family
 * member's; recordings are never uploaded, only a few numbers.
 */
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../db";
import { chooseVoice, createFamilyMember, matchVoice, recordConsent, saveInterview, uploadSetupFile } from "./setup";
import { SAMPLE_ANSWERS } from "./test-fixtures";
import { candidatesFrom, loadCatalog, type VoiceCatalog } from "./voice-catalog";
import { parseJson, voiceRefSchema } from "./types";
import type { VoiceFeatures } from "./voice-features";

const USER = "voice-match-user";
const f = (pitch: number): VoiceFeatures => ({ pitch, pitchRange: 3, brightness: 1500, rate: 5, voicedSec: 5 });
const catalog: VoiceCatalog = {
  model: "m",
  text: "t",
  createdAt: "2026-11-18T00:00:00Z",
  voices: [
    { name: "Charon", features: f(0), file: "Charon.wav" },
    { name: "Sulafat", features: f(12), file: "Sulafat.wav" },
    { name: "Leda", features: f(16), file: "Leda.wav" },
    { name: "Kore", features: f(10), file: "Kore.wav" },
    { name: "NotAVoice", features: f(12), file: "x.wav" },
  ],
};

beforeAll(async () => {
  process.env.FAMILY_VOICE_MODE = "match";
  await prisma.user.create({ data: { id: USER } });
});
afterAll(() => {
  process.env.FAMILY_VOICE_MODE = "replicate";
});

describe("voice catalog", () => {
  it("ranks known voices only, closest first", () => {
    const c = candidatesFrom(catalog, f(12));
    expect(c.map((v) => v.name)).toEqual(["Sulafat", "Kore", "Leda"]);
    expect(c[0]).toMatchObject({ trait: "あたたかい", sampleUrl: "/voice-samples/Sulafat.wav" });
  });

  it("loads the generated catalog, or nothing", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "catalog-"));
    expect(await loadCatalog(dir)).toBeNull();
    await writeFile(path.join(dir, "catalog.json"), JSON.stringify(catalog));
    expect((await loadCatalog(dir))?.voices).toHaveLength(5);
  });
});

describe("match mode setup", () => {
  it("never accepts recordings, and skips the consent recording", async () => {
    let m = await createFamilyMember(USER, "孫");
    m = await recordConsent(m, { isAdult: true, scopes: { voice: true, appearance: false, persona: true } });
    await expect(uploadSetupFile(m, "consent_audio", new Uint8Array([1]), "audio/wav")).rejects.toThrow("録音を送りません");
    await expect(uploadSetupFile(m, "source_audio", new Uint8Array([1]), "audio/wav")).rejects.toThrow("録音を送りません");

    // Without a chosen voice, the interview leads to the voice step (not the consent recording).
    m = await saveInterview(m, SAMPLE_ANSWERS, true);
    expect(m.setupStep).toBe("voice");
    m = await chooseVoice(m, "Sulafat");
    expect(m.setupStep).toBe("review");
    const voice = parseJson(m.voice, voiceRefSchema);
    expect(voice).toMatchObject({ provider: "gemini", kind: "prebuilt", id: "Sulafat" });
  });

  it("goes straight to review when the voice was chosen in the interview", async () => {
    let m = await createFamilyMember(USER, "娘");
    m = await recordConsent(m, { isAdult: true, scopes: { voice: true, appearance: false, persona: true } });
    m = await chooseVoice(m, "Kore");
    expect(m.setupStep).toBe("interview");
    m = await saveInterview(m, SAMPLE_ANSWERS, true);
    expect(m.setupStep).toBe("review");
  });

  it("only allows known voices and needs voice consent", async () => {
    let m = await createFamilyMember(USER, "息子");
    m = await recordConsent(m, { isAdult: true, scopes: { voice: false, appearance: false, persona: true } });
    await expect(chooseVoice(m, "Kore")).rejects.toThrow("同意");
    await expect(matchVoice(m, f(10))).rejects.toThrow("同意");
    let n = await createFamilyMember(USER, "孫");
    n = await recordConsent(n, { isAdult: true, scopes: { voice: true, appearance: false, persona: true } });
    await expect(chooseVoice(n, "NotAVoice")).rejects.toThrow("選べません");
  });
});
