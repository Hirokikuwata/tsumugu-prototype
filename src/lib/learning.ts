/**
 * Learning pipeline: extract long-term memories from recent turns and turn the
 * user's contributions into character growth (knowledge, timeline, follow-ups).
 */
import { prisma } from "./db";
import { EXTRACTION_EXISTING_LIMIT, FOLLOW_UP_DELAY_DAYS } from "./constants";
import { complete, getModelName, isLiveMode } from "./llm";
import { demoExtract } from "./demo";
import { buildExtractionPrompt, parseExtraction, withCategory, type ExistingMemoryRef, type ExtractionResult } from "./memory/extraction";
import { isDuplicate, planMemoryWrites } from "./memory/operations";
import { selectExistingForExtraction } from "./memory/retrieve";
import { refreshContributions } from "./relationship";
import type { CharacterProfile, LearnedItem, MemorySource, MemoryType } from "./types";
import { logUsage } from "./usage";
import { parseJsonArray } from "./utils";

async function extract(
  userId: string,
  profile: CharacterProfile,
  transcript: { role: "user" | "assistant"; content: string }[],
  existingForPrompt: ExistingMemoryRef[],
  today: Date,
): Promise<ExtractionResult | null> {
  if (!isLiveMode()) return demoExtract(transcript.filter((t) => t.role === "user").map((t) => t.content));

  const started = Date.now();
  try {
    const { content, usage } = await complete({
      messages: [
        { role: "system", content: "You extract structured long-term memories. Output only valid JSON." },
        {
          role: "user",
          content: buildExtractionPrompt({
            characterName: profile.name,
            knowledgeDomain: profile.knowledgeDomain,
            existingMemories: existingForPrompt,
            transcript,
            today,
          }),
        },
      ],
      json: true,
      temperature: 0.2,
      maxTokens: 900,
      timeoutMs: 30_000,
    });
    const parsed = parseExtraction(content);
    await logUsage({
      userId,
      characterId: profile.id,
      purpose: "extraction",
      model: getModelName(),
      usage,
      latencyMs: Date.now() - started,
      success: parsed !== null,
      errorMessage: parsed ? undefined : "invalid extraction JSON",
    });
    return parsed;
  } catch (e) {
    await logUsage({
      userId,
      characterId: profile.id,
      purpose: "extraction",
      model: getModelName(),
      usage: null,
      latencyMs: Date.now() - started,
      success: false,
      errorMessage: e instanceof Error ? e.message : String(e),
    });
    console.error("[learning] extraction failed", e);
    return null;
  }
}

export async function runLearning(userId: string, profile: CharacterProfile, conversationId: string): Promise<LearnedItem[]> {
  const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
  if (!conversation) return [];

  const messages = await prisma.message.findMany({
    where: {
      conversationId,
      role: { in: ["user", "assistant"] },
      ...(conversation.lastExtractedAt ? { createdAt: { gt: conversation.lastExtractedAt } } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: 24,
  });
  if (!messages.some((m) => m.role === "user")) return [];

  const markDone = (): Promise<unknown> =>
    prisma.conversation.update({ where: { id: conversationId }, data: { lastExtractedAt: new Date(), pendingExtractionTurns: 0 } });

  // Invalidated memories are history only: they are neither shown to the LLM nor
  // used for duplicate checks, so a fact can become true again later.
  const currentRows = await prisma.memory.findMany({
    where: { userId, characterId: profile.id, invalidatedAt: null },
    select: { id: true, type: true, content: true, keywords: true, importance: true, source: true, isConfirmed: true, createdAt: true },
  });
  const current = currentRows.map((m) => ({ ...m, type: m.type as MemoryType, source: m.source as MemorySource, keywords: parseJsonArray(m.keywords) }));
  const transcript = messages.map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
  const lastUserMessageId = [...messages].reverse().find((m) => m.role === "user")?.id ?? null;
  // Show the LLM the memories most related to this transcript, with short refs it can
  // use to update or invalidate them.
  const shown = selectExistingForExtraction(transcript.map((t) => t.content).join("\n"), current, EXTRACTION_EXISTING_LIMIT);
  const refs = new Map(shown.map((m, i) => [`m${i + 1}`, m.id]));
  const existingForPrompt = shown.map((m, i) => ({ ref: `m${i + 1}`, content: m.content, createdAt: m.createdAt }));

  const result = await extract(userId, profile, transcript, existingForPrompt, messages.at(-1)?.createdAt ?? new Date());
  if (!result) {
    // Keep pending turns so extraction is retried on the next trigger.
    return [];
  }

  const now = new Date();
  const items: LearnedItem[] = [];
  const memorySource = isLiveMode() ? undefined : "demo_heuristic";

  const plan = planMemoryWrites({ memories: result.memories.map(withCategory), invalidated: result.invalidated, refs, current });
  const retiredIds = new Set([...plan.invalidations.map((i) => i.id), ...plan.creates.flatMap((c) => (c.replacesId ? [c.replacesId] : []))]);
  // Contents that stay valid; used to deduplicate knowledge, topics and moments below.
  const existing = current.filter((m) => !retiredIds.has(m.id)).map((m) => m.content);

  for (const { memory: m, eventAt, replacesId } of plan.creates) {
    existing.push(m.content);
    const confirmed = m.source === "user_message";
    const created = await prisma.memory.create({
      data: {
        userId,
        characterId: profile.id,
        type: m.type,
        category: m.category,
        content: m.content,
        keywords: JSON.stringify(m.keywords),
        source: memorySource ?? m.source,
        isConfirmed: confirmed,
        importance: m.importance,
        eventAt,
        sourceMessageId: lastUserMessageId,
      },
    });
    if (replacesId) {
      // Conditional update: never touch a memory the user edited in the meantime.
      await prisma.memory.updateMany({
        where: { id: replacesId, userId, invalidatedAt: null, source: { not: "user_edit" } },
        data: { invalidatedAt: now, invalidReason: "superseded", supersededById: created.id },
      });
    }
    if (confirmed) items.push({ kind: "memory", label: m.content });
  }

  for (const inv of plan.invalidations) {
    await prisma.memory.updateMany({
      where: { id: inv.id, userId, invalidatedAt: null, source: { not: "user_edit" } },
      data: { invalidatedAt: now, invalidReason: inv.reason },
    });
  }

  if (plan.reinforcedIds.length > 0) {
    await prisma.memory.updateMany({ where: { id: { in: plan.reinforcedIds }, userId }, data: { evidenceCount: { increment: 1 } } });
  }

  for (const k of result.knowledge) {
    if (isDuplicate(k.content, existing)) continue;
    existing.push(k.content);
    const memory = await prisma.memory.create({
      data: {
        userId,
        characterId: profile.id,
        type: "knowledge_taught",
        category: "taught",
        content: k.content,
        keywords: JSON.stringify([k.topic, ...k.keywords]),
        source: memorySource ?? "user_message",
        isConfirmed: true,
        importance: k.importance,
        sourceMessageId: lastUserMessageId,
      },
    });
    const knowledge = await prisma.characterKnowledge.create({
      data: { userId, characterId: profile.id, memoryId: memory.id, topic: k.topic, content: k.content },
    });
    await prisma.characterEvent.createMany({
      data: [
        {
          userId,
          characterId: profile.id,
          kind: "taught",
          title: `「${k.topic}」について教えてもらった`,
          detail: k.content,
          status: "done",
          knowledgeId: knowledge.id,
          occurredAt: now,
        },
        {
          userId,
          characterId: profile.id,
          kind: "organized",
          title: `教わった「${k.topic}」のことを${profile.notebookName}に整理した`,
          detail: k.content,
          status: "scheduled",
          knowledgeId: knowledge.id,
          dueAt: new Date(now.getTime() + FOLLOW_UP_DELAY_DAYS * 86_400_000),
        },
      ],
    });
    items.push({ kind: "knowledge", label: `${k.topic}：${k.content}` });
  }

  for (const t of result.nextTopics) {
    if (isDuplicate(t.title, existing)) continue;
    existing.push(t.title);
    await prisma.memory.create({
      data: {
        userId,
        characterId: profile.id,
        type: "open_thread",
        category: "future_topic",
        content: t.title,
        keywords: "[]",
        source: memorySource ?? "user_message",
        isConfirmed: true,
        importance: 0.7,
        sourceMessageId: lastUserMessageId,
      },
    });
    await prisma.characterEvent.create({
      data: { userId, characterId: profile.id, kind: "next_topic", title: t.title, status: "done", occurredAt: now },
    });
    items.push({ kind: "next_topic", label: t.title });
  }

  for (const s of result.sharedMoments) {
    if (isDuplicate(s.title, existing)) continue;
    existing.push(s.title);
    await prisma.memory.create({
      data: {
        userId,
        characterId: profile.id,
        type: "shared_experience",
        category: "memory",
        content: s.title,
        keywords: "[]",
        source: memorySource ?? "user_message",
        isConfirmed: true,
        importance: 0.5,
        sourceMessageId: lastUserMessageId,
      },
    });
    await prisma.characterEvent.create({
      data: { userId, characterId: profile.id, kind: "shared", title: s.title, status: "done", occurredAt: now },
    });
  }

  for (const s of result.storyEvents) {
    await prisma.characterEvent.create({
      data: { userId, characterId: profile.id, kind: "story", title: s.title, status: "done", isFictional: true, occurredAt: now },
    });
  }

  await markDone();
  await refreshContributions(userId, profile.id);
  return items;
}
