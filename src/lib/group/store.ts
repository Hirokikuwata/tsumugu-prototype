import type { GroupMemory } from "@prisma/client";
import { EXTRACTION_EXISTING_LIMIT } from "../constants";
import { prisma } from "../db";
import { demoExtract } from "../demo";
import { complete, getModelName, isLiveMode } from "../llm";
import { buildExtractionPrompt, parseExtraction, withCategory, type ExtractionResult } from "../memory/extraction";
import { isDuplicate, planMemoryWrites } from "../memory/operations";
import { selectExistingForExtraction } from "../memory/retrieve";
import type { InvalidReason, LearnedItem, MemoryCategory, MemoryRecord, MemorySource, MemoryType } from "../types";
import { logUsage } from "../usage";
import { parseJsonArray } from "../utils";
import { toMemberKey } from "./members";
import type { GroupMember } from "./turns";

export function toGroupMemoryRecord(m: GroupMemory): MemoryRecord {
  return {
    id: m.id,
    type: m.type as MemoryType,
    category: m.category as MemoryCategory,
    // Group memories belong to the combination, not to one character.
    characterId: m.memberKey,
    content: m.content,
    keywords: parseJsonArray(m.keywords),
    source: m.source as MemorySource,
    isConfirmed: m.isConfirmed,
    importance: m.importance,
    createdAt: m.createdAt,
    eventAt: m.eventAt,
    invalidatedAt: m.invalidatedAt,
    invalidReason: m.invalidReason as InvalidReason | null,
  };
}

export async function listGroupMemories(userId: string, memberKey: string): Promise<MemoryRecord[]> {
  const rows = await prisma.groupMemory.findMany({ where: { userId, memberKey }, orderBy: { createdAt: "desc" } });
  return rows.map(toGroupMemoryRecord);
}

export async function getOrCreateGroupConversation(userId: string, memberIds: readonly string[]) {
  const memberKey = toMemberKey(memberIds);
  return prisma.groupConversation.upsert({
    where: { userId_memberKey: { userId, memberKey } },
    update: {},
    create: { userId, memberKey, memberIds: JSON.stringify([...memberIds].sort()) },
  });
}

async function extractGroup(
  userId: string,
  groupName: string,
  transcript: { role: "user" | "assistant"; content: string }[],
  existing: { ref: string; content: string; createdAt: Date }[],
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
          content: buildExtractionPrompt({ characterName: groupName, knowledgeDomain: "みんなでの雑談", existingMemories: existing, transcript, today }),
        },
      ],
      json: true,
      temperature: 0.2,
      maxTokens: 900,
      timeoutMs: 30_000,
    });
    const parsed = parseExtraction(content);
    await logUsage({ userId, purpose: "extraction", model: getModelName(), usage, latencyMs: Date.now() - started, success: parsed !== null });
    return parsed;
  } catch (e) {
    await logUsage({ userId, purpose: "extraction", model: getModelName(), usage: null, latencyMs: Date.now() - started, success: false, errorMessage: e instanceof Error ? e.message : String(e) });
    console.error("[group] extraction failed", e);
    return null;
  }
}

/** Extract memories from new group turns into this combination's own memory. */
export async function runGroupLearning(userId: string, conversationId: string, members: readonly GroupMember[]): Promise<LearnedItem[]> {
  const conversation = await prisma.groupConversation.findUnique({ where: { id: conversationId } });
  if (!conversation) return [];
  const messages = await prisma.groupMessage.findMany({
    where: { groupConversationId: conversationId, ...(conversation.lastExtractedAt ? { createdAt: { gt: conversation.lastExtractedAt } } : {}) },
    orderBy: { createdAt: "asc" },
    take: 30,
  });
  if (!messages.some((m) => m.role === "user")) return [];

  const names = new Map(members.map((m) => [m.id, m.name]));
  const groupName = `みんな（${members.map((m) => m.name).join("・")}）`;
  const transcript = messages.map((m) => ({
    role: m.role as "user" | "assistant",
    content: m.role === "user" ? m.content : `（${names.get(m.speakerId ?? "") ?? "だれか"}）${m.content}`,
  }));

  const currentRows = await prisma.groupMemory.findMany({ where: { userId, memberKey: conversation.memberKey, invalidatedAt: null } });
  const current = currentRows.map(toGroupMemoryRecord);
  const shown = selectExistingForExtraction(transcript.map((t) => t.content).join("\n"), current, EXTRACTION_EXISTING_LIMIT);
  const refs = new Map(shown.map((m, i) => [`m${i + 1}`, m.id]));
  const result = await extractGroup(
    userId,
    groupName,
    transcript,
    shown.map((m, i) => ({ ref: `m${i + 1}`, content: m.content, createdAt: m.createdAt })),
    messages.at(-1)?.createdAt ?? new Date(),
  );
  if (!result) return [];

  const now = new Date();
  const demoSource: MemorySource | undefined = isLiveMode() ? undefined : "demo_heuristic";
  const items: LearnedItem[] = [];
  const base = { userId, memberKey: conversation.memberKey };

  const plan = planMemoryWrites({ memories: result.memories.map(withCategory), invalidated: result.invalidated, refs, current });
  const retired = new Set([...plan.invalidations.map((i) => i.id), ...plan.creates.flatMap((c) => (c.replacesId ? [c.replacesId] : []))]);
  const existing = current.filter((m) => !retired.has(m.id)).map((m) => m.content);

  for (const { memory: m, eventAt, replacesId } of plan.creates) {
    existing.push(m.content);
    const confirmed = m.source === "user_message";
    await prisma.groupMemory.create({
      data: { ...base, type: m.type, category: m.category, content: m.content, keywords: JSON.stringify(m.keywords), source: demoSource ?? m.source, isConfirmed: confirmed, importance: m.importance, eventAt },
    });
    if (replacesId) {
      await prisma.groupMemory.updateMany({ where: { id: replacesId, userId, invalidatedAt: null }, data: { invalidatedAt: now, invalidReason: "superseded" } });
    }
    if (confirmed) items.push({ kind: "memory", label: m.content });
  }
  for (const inv of plan.invalidations) {
    await prisma.groupMemory.updateMany({ where: { id: inv.id, userId, invalidatedAt: null }, data: { invalidatedAt: now, invalidReason: inv.reason } });
  }

  const extras: { type: MemoryType; category: MemoryCategory; content: string; keywords: string[]; importance: number; kind?: LearnedItem["kind"] }[] = [
    ...result.knowledge.map((k) => ({ type: "knowledge_taught" as const, category: "taught" as const, content: `${k.topic}：${k.content}`, keywords: [k.topic, ...k.keywords], importance: k.importance, kind: "knowledge" as const })),
    ...result.nextTopics.map((t) => ({ type: "open_thread" as const, category: "future_topic" as const, content: t.title, keywords: [], importance: 0.7, kind: "next_topic" as const })),
    ...result.sharedMoments.map((s) => ({ type: "shared_experience" as const, category: "memory" as const, content: s.title, keywords: [], importance: 0.5 })),
  ];
  for (const x of extras) {
    if (isDuplicate(x.content, existing)) continue;
    existing.push(x.content);
    await prisma.groupMemory.create({
      data: { ...base, type: x.type, category: x.category, content: x.content, keywords: JSON.stringify(x.keywords), source: demoSource ?? "user_message", isConfirmed: true, importance: x.importance },
    });
    if (x.kind) items.push({ kind: x.kind, label: x.content });
  }

  await prisma.groupConversation.update({ where: { id: conversationId }, data: { lastExtractedAt: now, pendingExtractionTurns: 0 } });
  return items;
}
