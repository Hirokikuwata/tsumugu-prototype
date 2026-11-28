/**
 * Integration test of the core loop on a real SQLite database (Demo Mode):
 * teach -> remember -> grow -> revisit -> per-character isolation -> forget.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getCharacter } from "./characters";
import { buildChatContext, getOrCreateConversation } from "./context";
import { prisma } from "./db";
import { deliverDueEvents, fastForwardScheduledEvents } from "./events";
import { runLearning } from "./learning";
import { PERSONAS } from "./personas";
import { getJourney } from "./queries";
import { recordInteraction } from "./relationship";

const USER = "test-user";

async function say(characterId: string, text: string, reply = "なるほど！"): Promise<string> {
  const conv = await getOrCreateConversation(USER, characterId);
  await prisma.message.create({ data: { conversationId: conv.id, role: "user", content: text, origin: "user" } });
  await prisma.message.create({ data: { conversationId: conv.id, role: "assistant", content: reply, origin: "demo" } });
  await prisma.conversation.update({ where: { id: conv.id }, data: { pendingExtractionTurns: { increment: 1 } } });
  await recordInteraction(USER, characterId);
  return conv.id;
}

beforeAll(async () => {
  await prisma.user.create({ data: { id: USER } });
  for (const p of PERSONAS) {
    await prisma.character.create({
      data: {
        id: p.id,
        name: p.name,
        age: p.age,
        role: p.role,
        appearance: p.appearance,
        intro: p.intro,
        personality: JSON.stringify(p.personality),
        interests: JSON.stringify(p.interests),
        speakingStyle: p.speakingStyle,
        relationshipType: p.relationshipType,
        learningGoals: JSON.stringify(p.learningGoals),
        systemPrompt: p.systemPrompt,
        knowledgeDomain: p.knowledgeDomain,
        notebookName: p.notebookName,
        stageLabels: JSON.stringify(p.stageLabels),
        avatarColor: p.avatarColor,
        sortOrder: p.sortOrder,
      },
    });
  }
});

describe("teach -> grow -> revisit", () => {
  it("stores taught knowledge, shows it on the journey, and carries it over", async () => {
    const yuta = (await getCharacter("yuta"))!;
    const convId = await say("yuta", "肉じゃがは煮崩れしないように触りすぎない方がいいんだよ。");

    // Scenario 2: knowledge is saved as long-term memory.
    const items = await runLearning(USER, yuta, convId);
    expect(items.some((i) => i.kind === "knowledge")).toBe(true);
    const memories = await prisma.memory.findMany({ where: { userId: USER, characterId: "yuta", type: "knowledge_taught" } });
    expect(memories).toHaveLength(1);

    // Scenario 3: growth screen reflects it, and a follow-up is scheduled.
    let journey = (await getJourney(USER, "yuta"))!;
    expect(journey.knowledge[0]?.topic).toBe("肉じゃが");
    expect(journey.timeline.some((e) => e.title.includes("肉じゃが"))).toBe(true);
    expect(journey.upcoming).toHaveLength(1);
    expect(journey.relationship?.learnedKnowledgeCount).toBe(1);

    // Re-running learning on the same turns does not duplicate.
    expect(await runLearning(USER, yuta, convId)).toEqual([]);

    // Scenario 4: days later, the due follow-up is delivered and the notebook is organized.
    expect(await deliverDueEvents(USER, "yuta")).toHaveLength(0);
    await fastForwardScheduledEvents(USER, "yuta");
    const delivered = await deliverDueEvents(USER, "yuta");
    expect(delivered).toHaveLength(1);
    expect(await deliverDueEvents(USER, "yuta")).toHaveLength(0);
    journey = (await getJourney(USER, "yuta"))!;
    expect(journey.knowledge[0]?.status).toBe("organized");

    // The next request's system prompt carries the taught knowledge.
    const ctx = await buildChatContext({ userId: USER, profile: yuta, conversationId: convId, query: "こんにちは", previousInteractionAt: new Date(Date.now() - 3 * 86_400_000) });
    expect(ctx.systemPrompt).toContain("触りすぎない");
    expect(ctx.systemPrompt).toContain("料理ノートに整理済み");
    expect(ctx.systemPrompt).toContain("前回の会話から3日");
  });

  it("keeps characters' histories and memories separate (Scenario 5)", async () => {
    const makoto = (await getCharacter("makoto"))!;
    const convId = await say("makoto", "趣味は草野球です。", "いいねえ！");
    await runLearning(USER, makoto, convId);

    const yutaConv = await getOrCreateConversation(USER, "yuta");
    const ctx = await buildChatContext({ userId: USER, profile: makoto, conversationId: convId, query: "野球", previousInteractionAt: null });
    expect(ctx.systemPrompt).toContain("草野球");
    expect(ctx.systemPrompt).not.toContain("肉じゃが");
    expect(ctx.history.every((h) => !h.content.includes("肉じゃが"))).toBe(true);
    expect(yutaConv.id).not.toBe(convId);
  });

  it("stops using a memory once the user deletes it (Scenario 6)", async () => {
    const yuta = (await getCharacter("yuta"))!;
    const memory = await prisma.memory.findFirstOrThrow({ where: { userId: USER, characterId: "yuta", type: "knowledge_taught" } });
    const knowledge = await prisma.characterKnowledge.findMany({ where: { memoryId: memory.id } });

    // Same cascade as DELETE /api/memories/[id].
    await prisma.characterEvent.deleteMany({ where: { knowledgeId: { in: knowledge.map((k) => k.id) } } });
    await prisma.characterKnowledge.deleteMany({ where: { memoryId: memory.id } });
    await prisma.memory.delete({ where: { id: memory.id } });

    const conv = await getOrCreateConversation(USER, "yuta");
    const ctx = await buildChatContext({ userId: USER, profile: yuta, conversationId: conv.id, query: "肉じゃが", previousInteractionAt: null });
    expect(ctx.systemPrompt).not.toContain("触りすぎない（");
    expect(ctx.knowledge).toHaveLength(0);
  });
});
