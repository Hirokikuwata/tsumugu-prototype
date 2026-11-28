/**
 * Phase 2: setup flow S1–S6 with mock adapters (no API keys).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listCharacters } from "../characters";
import { prisma } from "../db";
import { setFamilyAdaptersForTest } from "./adapters";
import { MockVoiceProvider } from "./adapters/voice";
import { createFamilyMember, generateDraft, getMember, nextStep, publish, recordConsent, saveInterview, skipStep, uploadSetupFile } from "./setup";
import { SAMPLE_ANSWERS } from "./test-fixtures";

const USER = "setup-user";
const wav = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0]);
const voice = new MockVoiceProvider();

beforeAll(async () => {
  process.env.FAMILY_BRIDGE_ENABLED = "true";
  setFamilyAdaptersForTest({ voice });
  await prisma.user.create({ data: { id: USER } });
});

afterAll(() => {
  delete process.env.FAMILY_BRIDGE_ENABLED;
  setFamilyAdaptersForTest({});
});

describe("setup guards", () => {
  it("requires adult confirmation and persona consent", async () => {
    const m = await createFamilyMember(USER, "孫");
    await expect(recordConsent(m, { isAdult: false, scopes: { voice: true, appearance: true, persona: true } })).rejects.toThrow("18歳以上");
    await expect(recordConsent(m, { isAdult: true, scopes: { voice: true, appearance: true, persona: false } })).rejects.toThrow("人となり");
  });

  it("rejects uploads and interview before consent", async () => {
    const m = await createFamilyMember(USER, "孫");
    await expect(uploadSetupFile(m, "consent_audio", wav, "audio/wav")).rejects.toThrow("同意");
    await expect(saveInterview(m, SAMPLE_ANSWERS, true)).rejects.toThrow("同意");
  });

  it("needs the consent recording before the voice sample, and scope for each upload", async () => {
    const m = await createFamilyMember(USER, "娘");
    const consented = await recordConsent(m, { isAdult: true, scopes: { voice: true, appearance: false, persona: true } });
    expect(consented.setupStep).toBe("interview");
    await expect(uploadSetupFile(consented, "source_audio", wav, "audio/wav")).rejects.toThrow("同意文");
    await expect(uploadSetupFile(consented, "photo", new Uint8Array([1]), "image/png")).rejects.toThrow("見た目");
  });

  it("puts the interview first and skips steps whose consent was not given", () => {
    const all = { voice: true, appearance: true, persona: true };
    expect(nextStep("consent", { voice: false, appearance: false, persona: true })).toBe("interview");
    expect(nextStep("consent", all)).toBe("interview");
    expect(nextStep("interview", all)).toBe("consent_audio");
    expect(nextStep("interview", { voice: false, appearance: false, persona: true })).toBe("review");
    expect(nextStep("voice", { voice: true, appearance: false, persona: true })).toBe("review");
  });

  it("skips what the interview already collected", () => {
    const all = { voice: true, appearance: true, persona: true };
    expect(nextStep("interview", all, { consent_audio: true, voice: true, photo: true, interview: true })).toBe("review");
    expect(nextStep("interview", all, { consent_audio: true, voice: false, photo: true, interview: true })).toBe("voice");
    expect(nextStep("interview", all, { consent_audio: true, voice: true, photo: false, interview: true })).toBe("photo");
  });

  it("sends members from the old order (recordings first) to the interview", () => {
    const all = { voice: true, appearance: true, persona: true };
    expect(nextStep("photo", all, { interview: false })).toBe("interview");
    expect(nextStep("photo", all, { interview: true })).toBe("review");
  });
});

describe("full setup with mocks", () => {
  it("runs consent → interview (with recordings and photos) → draft → publish", async () => {
    let m = await createFamilyMember(USER, "孫");
    m = await recordConsent(m, { isAdult: true, scopes: { voice: true, appearance: true, persona: true } });
    expect(m.setupStep).toBe("interview");
    // Everything is taken during the interview; the step does not move until it ends.
    m = await uploadSetupFile(m, "consent_audio", wav, "audio/wav");
    m = await uploadSetupFile(m, "photo", new Uint8Array([1]), "image/png");
    m = await uploadSetupFile(m, "photo", new Uint8Array([2]), "image/jpeg");
    m = await uploadSetupFile(m, "source_audio", wav, "audio/wav");
    expect(m.setupStep).toBe("interview");
    m = await saveInterview(m, SAMPLE_ANSWERS, true);
    expect(m.setupStep).toBe("review");

    const result = await generateDraft(m);
    expect(result.voice).toBe("created");
    expect(result.avatar).toBe("estimated");
    expect(voice.created).toHaveLength(1);
    // Biometric source material is gone once the voice and avatar exist.
    expect(await prisma.storedFile.count({ where: { familyMemberId: m.id } })).toBe(0);
    expect((await prisma.consent.findFirst({ where: { familyMemberId: m.id } }))?.consentAudioId).toBeNull();
    const actions = (await prisma.auditLog.findMany({ where: { familyMemberId: m.id } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["source_audio_deleted", "photo_deleted"]));

    // Not visible to the user until published.
    expect((await listCharacters(USER)).some((c) => c.kind === "family")).toBe(false);
    const published = await publish(await getMember(USER, m.id));
    expect(published.status).toBe("active");
    const family = (await listCharacters(USER)).filter((c) => c.kind === "family");
    expect(family.map((c) => c.name)).toEqual(["村のたかし"]);
    expect(family[0]?.systemPrompt).toContain("AIのたかしだよ");
    expect(family[0]?.notebookName).toBe("たかしノート");
  });

  it("requires the name used by the user before finishing the interview", async () => {
    let m = await createFamilyMember(USER, "息子");
    m = await recordConsent(m, { isAdult: true, scopes: { voice: false, appearance: false, persona: true } });
    await expect(saveInterview(m, [{ questionId: "callsUserAs", answer: "母さん" }], true)).rejects.toThrow("呼ばれているか");
    m = await saveInterview(m, [{ questionId: "callsUserAs", answer: "母さん" }], false);
    expect(m.setupStep).toBe("interview");
  });
});

describe("fallback steps after the interview", () => {
  it("asks only for what the interview could not take, in order", async () => {
    let m = await createFamilyMember(USER, "孫");
    m = await recordConsent(m, { isAdult: true, scopes: { voice: true, appearance: true, persona: true } });
    m = await uploadSetupFile(m, "consent_audio", wav, "audio/wav");
    m = await saveInterview(m, SAMPLE_ANSWERS, true);
    expect(m.setupStep).toBe("voice");
    m = await uploadSetupFile(m, "source_audio", wav, "audio/wav");
    expect(m.setupStep).toBe("photo");
    m = await uploadSetupFile(m, "photo", new Uint8Array([1]), "image/png");
    expect(m.setupStep).toBe("photo");
    m = await uploadSetupFile(m, "photo", new Uint8Array([2]), "image/png");
    expect(m.setupStep).toBe("review");
  });
});

describe("skipping the voice", () => {
  it("skips the voice step and deletes the recordings taken for it", async () => {
    let m = await createFamilyMember(USER, "孫");
    m = await recordConsent(m, { isAdult: true, scopes: { voice: true, appearance: false, persona: true } });
    m = await uploadSetupFile(m, "consent_audio", wav, "audio/wav");
    m = await saveInterview(m, SAMPLE_ANSWERS, true);
    expect(m.setupStep).toBe("voice");
    m = await skipStep(m, "voice");
    expect(m.setupStep).toBe("review");
    expect(await prisma.storedFile.count({ where: { familyMemberId: m.id } })).toBe(0);
    expect((await prisma.consent.findFirst({ where: { familyMemberId: m.id, withdrawnAt: null } }))?.consentAudioId).toBeNull();
  });

  it("skipping the consent recording skips the voice too", async () => {
    let m = await createFamilyMember(USER, "娘");
    m = await recordConsent(m, { isAdult: true, scopes: { voice: true, appearance: true, persona: true } });
    m = await saveInterview(m, SAMPLE_ANSWERS, true);
    expect(m.setupStep).toBe("consent_audio");
    m = await skipStep(m, "consent_audio");
    expect(m.setupStep).toBe("photo");
  });

  it("only skips the current, optional step", async () => {
    let m = await createFamilyMember(USER, "息子");
    m = await recordConsent(m, { isAdult: true, scopes: { voice: true, appearance: false, persona: true } });
    await expect(skipStep(m, "voice")).rejects.toThrow("飛ばせません");
    await expect(skipStep(m, "interview")).rejects.toThrow("飛ばせません");
  });
});
