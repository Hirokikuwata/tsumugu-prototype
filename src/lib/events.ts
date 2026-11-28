/**
 * Event Engine: follow-ups scheduled during learning become due later and are
 * delivered the next time the user opens the chat (no background jobs needed).
 */
import type { CharacterEvent } from "@prisma/client";
import { prisma } from "./db";

export async function deliverDueEvents(userId: string, characterId: string, now: Date = new Date()): Promise<CharacterEvent[]> {
  const due = await prisma.characterEvent.findMany({
    where: { userId, characterId, status: "scheduled", dueAt: { lte: now } },
    orderBy: { dueAt: "asc" },
  });
  const delivered: CharacterEvent[] = [];
  for (const e of due) {
    // Conditional update makes delivery idempotent across concurrent requests.
    const res = await prisma.characterEvent.updateMany({ where: { id: e.id, status: "scheduled" }, data: { status: "done", occurredAt: now } });
    if (res.count === 0) continue;
    delivered.push(e);
    if (e.kind === "organized" && e.knowledgeId) {
      await prisma.characterKnowledge.updateMany({
        where: { id: e.knowledgeId, userId },
        data: { status: "organized", organizedAt: now },
      });
    }
  }
  return delivered;
}

/** Developer helper for verifying the revisit flow without waiting days. */
export async function fastForwardScheduledEvents(userId: string, characterId?: string): Promise<number> {
  const res = await prisma.characterEvent.updateMany({
    where: { userId, status: "scheduled", ...(characterId ? { characterId } : {}) },
    data: { dueAt: new Date(Date.now() - 1000) },
  });
  return res.count;
}

export function topicFromEvent(e: Pick<CharacterEvent, "title">): string {
  const m = /「(.+?)」/.exec(e.title);
  return m?.[1] ?? e.title;
}
