/**
 * Integration test of the update write path (replace / invalidate) on SQLite with a
 * mocked LLM, including the chat context that is built afterwards.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

const llm = vi.hoisted(() => ({ respond: (_prompt: string): string => "{}" }));

vi.mock("./llm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./llm")>();
  return {
    ...actual,
    isLiveMode: () => true,
    getModelName: () => "mock",
    complete: async (opts: { messages: { content: string }[] }) => ({
      content: llm.respond(opts.messages.at(-1)?.content ?? ""),
      usage: null,
    }),
  };
});

import { buildChatContext, getOrCreateConversation } from "./context";
import { prisma } from "./db";
import { runLearning } from "./learning";
import { PERSONAS } from "./personas";

const USER = "update-user";
const yuta = PERSONAS[0]!;

function refOf(prompt: string, content: string): string {
  const match = new RegExp(`\\[(m\\d+)\\] ${content}`).exec(prompt);
  if (!match?.[1]) throw new Error(`ref for ${content} not found in prompt`);
  return match[1];
}

async function say(text: string): Promise<string> {
  const conv = await getOrCreateConversation(USER, yuta.id);
  await prisma.message.create({ data: { conversationId: conv.id, role: "user", content: text, origin: "user" } });
  await prisma.message.create({ data: { conversationId: conv.id, role: "assistant", content: "そうなんですね", origin: "live" } });
  return conv.id;
}

beforeAll(async () => {
  await prisma.user.create({ data: { id: USER } });
  await prisma.character.upsert({
    where: { id: yuta.id },
    update: {},
    create: {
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
  await prisma.memory.createMany({
    data: [
      { userId: USER, characterId: yuta.id, type: "user_fact", category: "hobby", content: "猫を飼っている", source: "user_message", isConfirmed: true },
      { userId: USER, characterId: yuta.id, type: "open_thread", category: "future_topic", content: "11月10日ごろ京都へ旅行する予定", source: "user_message", isConfirmed: true, eventAt: new Date(2026, 10, 10) },
      { userId: USER, characterId: yuta.id, type: "user_fact", category: "hobby", content: "書道を習っている", source: "user_edit", isConfirmed: true },
    ],
  });
});

describe("update write path", () => {
  it("replaces, resolves and protects memories, then builds context without outdated ones", async () => {
    llm.respond = (prompt) =>
      JSON.stringify({
        memories: [
          { type: "user_fact", category: "hobby", content: "飼っていた猫が10月に亡くなった", keywords: ["猫"], source: "user_message", importance: 0.8, replaces: refOf(prompt, "猫を飼っている") },
        ],
        invalidated: [
          { ref: refOf(prompt, "11月10日ごろ京都へ旅行する予定"), reason: "resolved" },
          { ref: refOf(prompt, "書道を習っている"), reason: "contradicted" },
        ],
      });

    const convId = await say("実は猫が10月に亡くなってね。京都旅行は楽しかったよ。");
    await runLearning(USER, yuta, convId);

    const rows = await prisma.memory.findMany({ where: { userId: USER } });
    const byContent = (c: string) => rows.find((r) => r.content === c)!;
    const newCat = byContent("飼っていた猫が10月に亡くなった");
    expect(byContent("猫を飼っている")).toMatchObject({ invalidReason: "superseded", supersededById: newCat.id });
    expect(byContent("11月10日ごろ京都へ旅行する予定").invalidReason).toBe("resolved");
    expect(byContent("書道を習っている").invalidatedAt).toBeNull();

    const ctx = await buildChatContext({ userId: USER, profile: yuta, conversationId: convId, query: "猫の動画を見た", previousInteractionAt: null });
    expect(ctx.systemPrompt).toContain("飼っていた猫が10月に亡くなった");
    expect(ctx.systemPrompt).not.toContain("- [趣味] 猫を飼っている");
    expect(ctx.systemPrompt).not.toContain("予定の日が過ぎた話題");
  });

  it("offers a past-due plan as a follow-up topic", async () => {
    await prisma.memory.create({
      data: { userId: USER, characterId: yuta.id, type: "open_thread", category: "future_topic", content: "11月15日に孫の運動会がある", source: "user_message", isConfirmed: true, eventAt: new Date(Date.now() - 86_400_000) },
    });
    const conv = await getOrCreateConversation(USER, yuta.id);
    const ctx = await buildChatContext({ userId: USER, profile: yuta, conversationId: conv.id, query: "こんにちは", previousInteractionAt: null });
    expect(ctx.systemPrompt).toContain("# 予定の日が過ぎた話題");
    expect(ctx.systemPrompt).toContain("11月15日に孫の運動会がある");
  });
});
