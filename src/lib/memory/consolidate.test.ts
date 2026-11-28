/**
 * Integration test of sleep-time consolidation on SQLite with a mocked LLM:
 * portrait and episodes are built, injected into the chat context, and dropped /
 * rebuilt when the user deletes a memory they came from.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ portrait: 0, episode: 0 }));

vi.mock("../llm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../llm")>();
  return {
    ...actual,
    isLiveMode: () => true,
    getModelName: () => "mock",
    complete: async (opts: { messages: { content: string }[] }) => {
      const prompt = opts.messages.at(-1)?.content ?? "";
      if (prompt.includes("人物像")) {
        calls.portrait++;
        // Echo the facts so the test can see exactly what the portrait was built from.
        const facts = prompt
          .split("# 情報\n")[1]!
          .split("\n")
          .map((l) => l.replace(/^- /, "").replace(/（.+に聞いた）$/, ""));
        return { content: `${facts.join("。")}。`, usage: null };
      }
      calls.episode++;
      const firstUser = /ユーザー: (.+)/.exec(prompt)?.[1] ?? "";
      return { content: JSON.stringify({ segments: [{ title: "畑の話", summary: firstUser, keywords: ["家庭菜園"] }] }), usage: null };
    },
  };
});

import { buildChatContext, getOrCreateConversation } from "../context";
import { prisma } from "../db";
import { PERSONAS } from "../personas";
import { afterMemoryChanged, getPortrait, refreshPortraitIfNeeded, summarizeEndedSessions } from "./consolidate";

const USER = "consolidate-user";
const yuta = PERSONAS[0]!;
let createdCharacter = false;

beforeAll(async () => {
  await prisma.user.create({ data: { id: USER } });
  // Leave the shared test DB as we found it: other files create the built-in characters.
  if (await prisma.character.findUnique({ where: { id: yuta.id } })) return;
  createdCharacter = true;
  await prisma.character.create({
    data: {
      id: yuta.id,
      name: yuta.name,
      age: yuta.age,
      role: yuta.role,
      appearance: yuta.appearance,
      intro: yuta.intro,
      personality: JSON.stringify(yuta.personality),
      interests: JSON.stringify(yuta.interests),
      speakingStyle: yuta.speakingStyle,
      relationshipType: yuta.relationshipType,
      learningGoals: JSON.stringify(yuta.learningGoals),
      systemPrompt: yuta.systemPrompt,
      knowledgeDomain: yuta.knowledgeDomain,
      notebookName: yuta.notebookName,
      stageLabels: JSON.stringify(yuta.stageLabels),
      avatarColor: yuta.avatarColor,
      sortOrder: yuta.sortOrder,
    },
  });
});

afterAll(async () => {
  await prisma.user.delete({ where: { id: USER } });
  if (createdCharacter) await prisma.character.delete({ where: { id: yuta.id } });
});

describe("consolidation", () => {
  it("builds a portrait, injects it, and rebuilds it without a deleted memory", async () => {
    const mk = (content: string) =>
      prisma.memory.create({ data: { userId: USER, characterId: yuta.id, type: "user_fact", category: "background", content, source: "user_message", isConfirmed: true } });
    await mk("名前は佐藤ハナ");
    const secret = await mk("持病で月に一度通院している");
    await prisma.memory.create({
      data: { userId: USER, characterId: yuta.id, type: "user_fact", category: "background", content: "一人暮らしかもしれない", source: "ai_inference", isConfirmed: false },
    });

    expect(await refreshPortraitIfNeeded(USER, yuta)).toBe(true);
    const portrait = await getPortrait(USER, yuta.id);
    expect(portrait?.content).toContain("名前は佐藤ハナ");
    expect(portrait?.content).toContain("通院");
    // Unconfirmed inferences never feed the portrait.
    expect(portrait?.content).not.toContain("一人暮らし");
    // Nothing changed: no second LLM call.
    expect(await refreshPortraitIfNeeded(USER, yuta)).toBe(false);
    expect(calls.portrait).toBe(1);

    const conv = await getOrCreateConversation(USER, yuta.id);
    const ctx = await buildChatContext({ userId: USER, profile: yuta, conversationId: conv.id, query: "こんにちは", previousInteractionAt: null });
    expect(ctx.systemPrompt).toContain("# ユーザーの人物像");

    await prisma.memory.delete({ where: { id: secret.id } });
    await afterMemoryChanged(USER, secret, { dropDerived: true });
    const afterDelete = await buildChatContext({ userId: USER, profile: yuta, conversationId: conv.id, query: "こんにちは", previousInteractionAt: null });
    expect(afterDelete.systemPrompt).not.toContain("通院");

    await vi.waitFor(async () => expect(await getPortrait(USER, yuta.id)).not.toBeNull());
    const rebuilt = await getPortrait(USER, yuta.id);
    expect(rebuilt?.content).toContain("名前は佐藤ハナ");
    expect(rebuilt?.content).not.toContain("通院");
  });

  it("does not use a portrait whose source memory was invalidated", async () => {
    const portrait = await getPortrait(USER, yuta.id);
    const [sourceId] = portrait!.sourceMemoryIds;
    await prisma.memory.update({ where: { id: sourceId }, data: { invalidatedAt: new Date(), invalidReason: "contradicted" } });
    const conv = await getOrCreateConversation(USER, yuta.id);
    const ctx = await buildChatContext({ userId: USER, profile: yuta, conversationId: conv.id, query: "こんにちは", previousInteractionAt: null });
    expect(ctx.systemPrompt).not.toContain("# ユーザーの人物像");
  });

  it("summarizes ended sessions once and drops the episode when its memory is deleted", async () => {
    const conv = await getOrCreateConversation(USER, yuta.id);
    const base = Date.now() - 3 * 3_600_000;
    const add = (role: string, content: string, minutes: number) =>
      prisma.message.create({ data: { conversationId: conv.id, role, content, origin: "user", createdAt: new Date(base + minutes * 60_000) } });
    await add("user", "家庭菜園でトマトを育てています", 0);
    await add("assistant", "いいですね", 1);
    const source = await add("user", "毎朝水やりをしています", 2);

    expect(await summarizeEndedSessions(USER, yuta, conv.id)).toBe(1);
    expect(await summarizeEndedSessions(USER, yuta, conv.id)).toBe(0);
    expect(calls.episode).toBe(1);

    const ctx = await buildChatContext({ userId: USER, profile: yuta, conversationId: conv.id, query: "トマト", previousInteractionAt: null });
    expect(ctx.systemPrompt).toContain("# これまでの会話のあらまし");
    expect(ctx.systemPrompt).toContain("【畑の話】家庭菜園でトマトを育てています");

    const memory = await prisma.memory.create({
      data: { userId: USER, characterId: yuta.id, type: "user_fact", category: "hobby", content: "家庭菜園でトマトを育てている", source: "user_message", isConfirmed: true, sourceMessageId: source.id },
    });
    await prisma.memory.delete({ where: { id: memory.id } });
    await afterMemoryChanged(USER, memory, { dropDerived: true });
    const after = await buildChatContext({ userId: USER, profile: yuta, conversationId: conv.id, query: "トマト", previousInteractionAt: null });
    expect(after.systemPrompt).not.toContain("これまでの会話のあらまし");
  });
});
