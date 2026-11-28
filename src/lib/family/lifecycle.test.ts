/**
 * Phase 6: updates, pause, partial withdrawal and full deletion (including the
 * provider-side voice, checked at the HTTP level).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { FamilyMember } from "@prisma/client";
import { getCharacter, listCharacters } from "../characters";
import { getOrCreateConversation } from "../context";
import { prisma } from "../db";
import { setFamilyAdaptersForTest } from "./adapters";
import { MockVoiceProvider } from "./adapters/voice";
import { createFamilyReply } from "./bridge";
import { saveFile } from "./files";
import { decideUpdate, deleteFamilyMember, proposeUpdate, setPaused, takeFarewells, updatePromptDue, voiceRenewalDue, withdrawScopes } from "./lifecycle";
import { parsePersona } from "./persona";
import { activeConsent, createFamilyMember, generateDraft, getMember, publish, recordConsent, saveInterview, skipStep, uploadSetupFile } from "./setup";
import { SAMPLE_ANSWERS } from "./test-fixtures";
import type { VoiceRef } from "./types";
import { usableVoice } from "./voice-service";

const USER = "lifecycle-user";

async function publishedMember(opts: { voice?: VoiceRef } = {}): Promise<FamilyMember> {
  let m = await createFamilyMember(USER, "孫");
  m = await recordConsent(m, { isAdult: true, scopes: { voice: true, appearance: true, persona: true } });
  m = await uploadSetupFile(m, "consent_audio", new Uint8Array([1]), "audio/wav");
  m = await uploadSetupFile(m, "source_audio", new Uint8Array([2]), "audio/wav");
  m = await saveInterview(m, SAMPLE_ANSWERS, true);
  m = await skipStep(m, "photo"); // no photos: the default avatar is used
  m = (await generateDraft(m)).member;
  if (opts.voice) m = await prisma.familyMember.update({ where: { id: m.id }, data: { voice: JSON.stringify(opts.voice) } });
  return publish(m);
}

beforeAll(async () => {
  process.env.FAMILY_BRIDGE_ENABLED = "true";
  await prisma.user.create({ data: { id: USER } });
});
afterEach(() => {
  setFamilyAdaptersForTest({});
  vi.unstubAllGlobals();
  delete process.env.GEMINI_API_KEY;
});
afterAll(() => {
  delete process.env.FAMILY_BRIDGE_ENABLED;
});

describe("updates", () => {
  it("applies an update only after approval, and updates the character", async () => {
    setFamilyAdaptersForTest({ voice: new MockVoiceProvider() });
    const m = await publishedMember();
    const u = await proposeUpdate(m, "春から設計事務所で働きはじめた");
    expect(parsePersona((await getMember(USER, m.id)).persona)?.recentNews?.text).not.toContain("設計事務所");
    const updated = await decideUpdate(m, u.id, "approve");
    expect(parsePersona(updated.persona)?.recentNews?.text).toContain("設計事務所");
    expect((await getCharacter(m.characterId!, USER))?.systemPrompt).toContain("設計事務所");
    expect(await prisma.personaUpdate.count({ where: { familyMemberId: m.id } })).toBe(0);
  });

  it("discards a rejected update", async () => {
    setFamilyAdaptersForTest({ voice: new MockVoiceProvider() });
    const m = await publishedMember();
    const u = await proposeUpdate(m, "引っ越した");
    await decideUpdate(m, u.id, "reject");
    expect(parsePersona((await getMember(USER, m.id)).persona)?.recentNews?.text).not.toContain("引っ越した");
  });

  it("prompts gently once the interval has passed, and warns before the voice expires", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const base = { lastUpdateAt: null, publishedAt: new Date("2026-11-20T00:00:00Z"), voice: null } as unknown as FamilyMember;
    expect(updatePromptDue(base, now)).toBe(true);
    expect(updatePromptDue({ ...base, lastUpdateAt: new Date("2026-11-29T00:00:00Z") }, now)).toBe(false);
    const soon = JSON.stringify({ provider: "mock", kind: "stored", id: "v", model: "m", createdAt: "2026-01-01T00:00:00Z", expiresAt: "2026-12-20T00:00:00Z" });
    expect(voiceRenewalDue({ ...base, voice: soon }, now)).toBe(true);
  });
});

describe("pause", () => {
  it("hides the character from the user without deleting it", async () => {
    setFamilyAdaptersForTest({ voice: new MockVoiceProvider() });
    const m = await publishedMember();
    await setPaused(m, true);
    expect(await getCharacter(m.characterId!, USER)).toBeNull();
    expect((await listCharacters(USER)).map((c) => c.id)).not.toContain(m.characterId);
    await setPaused(await getMember(USER, m.id), false);
    expect(await getCharacter(m.characterId!, USER)).not.toBeNull();
  });
});

describe("partial withdrawal", () => {
  it("removes only the voice and falls back to the default voice", async () => {
    const mock = new MockVoiceProvider();
    setFamilyAdaptersForTest({ voice: mock });
    const m = await publishedMember();
    const voiceId = JSON.parse(m.voice!).id as string;
    const after = await withdrawScopes(m, { voice: true });
    expect(mock.deleted).toContain(voiceId);
    expect(after.voice).toBeNull();
    expect(await usableVoice(after)).toBeNull();
    const consent = await activeConsent(m.id);
    expect(consent).toMatchObject({ voice: false, appearance: true, persona: true });
    expect(after.avatar).toBe(m.avatar); // the look is untouched
    expect((await prisma.auditLog.findFirst({ where: { familyMemberId: m.id, action: "consent_withdrawn" } }))?.scopes).toBe("voice");
  });
});

describe("full deletion", () => {
  const geminiVoice: VoiceRef = { provider: "gemini", kind: "stored", id: "voice_delete_me", model: "gemini-3.8-flash-lite-tts", createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 1e10).toISOString() };

  it("deletes everything, including the stored voice via the Gemini API", async () => {
    setFamilyAdaptersForTest({ voice: new MockVoiceProvider() });
    const m = await publishedMember({ voice: geminiVoice });
    setFamilyAdaptersForTest({}); // deletion must reach the provider that owns the voice
    process.env.GEMINI_API_KEY = "test-key";
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${url}`);
      return new Response(null, { status: 200 });
    });

    await saveFile({ familyMemberId: m.id, kind: "photo", data: new Uint8Array([1]), mimeType: "image/png" });
    await createFamilyReply(m, { text: "元気だよ" });
    await prisma.bridgeMessage.create({ data: { userId: USER, familyMemberId: m.id, direction: "user_to_family", summaryText: "下書き" } });
    await proposeUpdate(m, "近況");
    await getOrCreateConversation(USER, m.characterId!);

    await deleteFamilyMember(await getMember(USER, m.id));

    expect(calls).toContain("DELETE https://generativelanguage.googleapis.com/v1beta/voices/voice_delete_me");
    expect(await prisma.storedFile.count({ where: { familyMemberId: m.id } })).toBe(0);
    expect(await prisma.bridgeMessage.count({ where: { familyMemberId: m.id } })).toBe(0);
    expect(await prisma.personaUpdate.count({ where: { familyMemberId: m.id } })).toBe(0);
    expect(await prisma.character.findUnique({ where: { id: m.characterId! } })).toBeNull();
    expect(await prisma.conversation.count({ where: { characterId: m.characterId! } })).toBe(0);
    const row = await prisma.familyMember.findUnique({ where: { id: m.id } });
    expect(row).toMatchObject({ status: "deleted", persona: null, voice: null, avatar: null, interview: "[]" });
    expect(await activeConsent(m.id)).toBeNull();

    const logs = await prisma.auditLog.findMany({ where: { familyMemberId: m.id, action: "family_member_deleted" } });
    expect(logs).toHaveLength(1);
    expect(Object.keys(logs[0]!).sort()).toEqual(["action", "actor", "createdAt", "familyMemberId", "id", "scopes"]);

    // The user is told once, calmly, and the name is then forgotten.
    const notes = await takeFarewells(USER);
    expect(notes.join()).toContain("村のたかしは、村から引っ越していきました");
    expect(notes.join()).not.toMatch(/なぜ|どうして|寂し/);
    expect(await takeFarewells(USER)).toEqual([]);
    expect((await prisma.familyMember.findUnique({ where: { id: m.id } }))?.calledAs).toBe("");
  });

  it("keeps everything when the provider cannot delete the voice, so it can be retried", async () => {
    setFamilyAdaptersForTest({ voice: new MockVoiceProvider() });
    const m = await publishedMember({ voice: geminiVoice });
    setFamilyAdaptersForTest({});
    process.env.GEMINI_API_KEY = "test-key";
    vi.stubGlobal("fetch", async () => new Response("unavailable", { status: 503 }));
    await expect(deleteFamilyMember(await getMember(USER, m.id))).rejects.toThrow("声の削除に失敗");
    expect((await prisma.familyMember.findUnique({ where: { id: m.id } }))?.status).toBe("active");
  });
});
