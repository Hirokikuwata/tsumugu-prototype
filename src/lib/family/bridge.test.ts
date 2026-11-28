/**
 * Phase 5: bridge messages in both directions, enforced on the server.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FamilyMember } from "@prisma/client";
import { getCharacter } from "../characters";
import { getOrCreateConversation } from "../context";
import { prisma } from "../db";
import { setFamilyAdaptersForTest } from "./adapters";
import { MockVoiceProvider } from "./adapters/voice";
import { announceReplies, assertDeliverable, classifyConsent, createFamilyReply, decide, familyInbox, handleUserTurn, proposeBridge, takeAsk, userInbox } from "./bridge";
import { getFamilyChatContext, type FamilyChatContext } from "./chat";
import { familyOpeningMessages } from "./opening";
import { createFamilyMember, generateDraft, publish, recordConsent, saveInterview } from "./setup";
import { SAMPLE_ANSWERS } from "./test-fixtures";

const USER = "bridge-user";
let member: FamilyMember;
let family: FamilyChatContext;

async function teach(content: string, importance = 0.85) {
  return prisma.memory.create({
    data: { userId: USER, characterId: member.characterId!, type: "knowledge_taught", category: "taught", content, source: "user_message", isConfirmed: true, importance },
  });
}

async function userSays(text: string): Promise<void> {
  const conv = await getOrCreateConversation(USER, member.characterId!);
  await prisma.message.create({ data: { conversationId: conv.id, role: "user", content: text, origin: "user" } });
}

beforeAll(async () => {
  process.env.FAMILY_BRIDGE_ENABLED = "true";
  setFamilyAdaptersForTest({ voice: new MockVoiceProvider() });
  await prisma.user.create({ data: { id: USER } });
  let m = await createFamilyMember(USER, "孫");
  m = await recordConsent(m, { isAdult: true, scopes: { voice: false, appearance: false, persona: true } });
  m = await saveInterview(m, SAMPLE_ANSWERS, true);
  m = (await generateDraft(m)).member;
  member = await publish(m);
  family = (await getFamilyChatContext(USER, (await getCharacter(member.characterId!, USER))!))!;
});

afterAll(() => {
  delete process.env.FAMILY_BRIDGE_ENABLED;
  setFamilyAdaptersForTest({});
});

describe("classifyConsent", () => {
  it.each(["いいよ", "うん、伝えて", "はい", "ぜひ教えてあげて", "もちろん"])("%s → yes", (t) => expect(classifyConsent(t)).toBe("yes"));
  it.each(["いや、やめて", "伝えないで", "それは内緒", "だめだよ", "恥ずかしいからいいよ"])("%s → no", (t) => expect(classifyConsent(t)).toBe("no"));
  it.each(["今日は雨だね", "肉じゃがは煮込みすぎないのがコツ"])("%s → undecided", (t) => expect(classifyConsent(t)).toBeNull());
});

describe("first appearance", () => {
  it("introduces itself as an AI exactly once", async () => {
    const conv = await getOrCreateConversation(USER, member.characterId!);
    const first = await familyOpeningMessages(family, conv.id);
    expect(first[0]?.content).toContain("AIのたかしだけど");
    family = (await getFamilyChatContext(USER, (await getCharacter(member.characterId!, USER))!))!;
    expect(await familyOpeningMessages(family, conv.id)).toEqual([]);
  });
});

describe("user → family", () => {
  it("asks once, and only an explicit yes sends the message", async () => {
    await teach("肉じゃがはにんじんを先に入れる");
    const draft = await proposeBridge(member);
    expect(draft?.status).toBe("draft");
    expect(await proposeBridge(member)).toBeNull(); // one at a time

    // Drafts are invisible to the family and cannot be delivered.
    expect((await familyInbox(member)).map((m) => m.id)).not.toContain(draft!.id);
    expect(() => assertDeliverable(draft!)).toThrow("許可");

    const ask = await takeAsk(family);
    expect(ask?.line).toContain("「肉じゃがはにんじんを先に入れる」って、本物のたかしにも伝えていい？");
    expect(await takeAsk(family)).toBeNull(); // not asked twice

    expect(await handleUserTurn(family, "そういえば今日は寒いね")).toBeNull();
    const d = await handleUserTurn(family, "いいよ、伝えて");
    expect(d?.decision).toBe("yes");
    const inbox = await familyInbox(member);
    expect(inbox.map((m) => m.summaryText)).toContain("肉じゃがはにんじんを先に入れる");
    const sent = await prisma.bridgeMessage.findUnique({ where: { id: draft!.id } });
    expect(sent).toMatchObject({ approvedByUser: true, status: "delivered" });
  });

  it("deletes a refused draft at once and never offers it again", async () => {
    const memory = await teach("味噌汁は沸騰させない");
    const draft = (await proposeBridge(member))!;
    await takeAsk(family);
    await decide(USER, draft.id, "no");
    expect(await prisma.bridgeMessage.findUnique({ where: { id: draft.id } })).toBeNull();
    expect((await prisma.memory.findUnique({ where: { id: memory.id } }))?.bridgeState).toBe("declined");
    expect(await proposeBridge(member)).toBeNull();
  });

  it("rejects decisions on other users' or already-sent messages", async () => {
    await teach("釣りは朝が一番");
    const draft = (await proposeBridge(member))!;
    await expect(decide("someone-else", draft.id, "yes")).rejects.toThrow("見つかりません");
    await decide(USER, draft.id, "yes");
    await expect(decide(USER, draft.id, "yes")).rejects.toThrow("見つかりません");
  });

  it("drops an unanswered ask quietly after a few turns", async () => {
    await teach("将棋は角を大事にする");
    const draft = (await proposeBridge(member))!;
    await takeAsk(family);
    for (const t of ["へえ", "そうそう", "それでね"]) {
      await userSays(t);
      await handleUserTurn(family, t);
    }
    expect(await prisma.bridgeMessage.findUnique({ where: { id: draft.id } })).toBeNull();
    expect(await proposeBridge(member)).toBeNull();
  });
});

describe("family → user", () => {
  it("delivers the real recorded voice unchanged and labels it as real", async () => {
    const target = (await familyInbox(member))[0]!;
    const reply = await createFamilyReply(member, { replyToId: target.id, audio: { data: new Uint8Array([1, 2, 3]), mimeType: "audio/wav" } });
    expect(reply).toMatchObject({ isRealVoice: true, direction: "family_to_user" });

    const conv = await getOrCreateConversation(USER, member.characterId!);
    const announced = await announceReplies(family, conv.id);
    expect(announced.map((m) => m.content).join()).toContain("本物のたかしの声で聞ける");

    const inbox = await userInbox(USER, member);
    expect(inbox[0]).toMatchObject({ id: reply.id, hasAudio: true, isRealVoice: true, text: null });
    // Once delivered it is not announced again.
    expect(await announceReplies(family, conv.id)).toEqual([]);
  });

  it("refuses an empty reply", async () => {
    await expect(createFamilyReply(member, { text: "  " })).rejects.toThrow("返事");
  });
});
