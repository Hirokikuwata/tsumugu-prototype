import type { Relationship } from "@prisma/client";
import { prisma } from "./db";
import type { CharacterProfile, RelationshipStage, RelationshipState } from "./types";
import { daysBetween } from "./utils";

interface StageInput {
  interactionCount: number;
  learnedKnowledgeCount: number;
  sharedEventsCount: number;
  firstInteractionAt: Date;
  lastInteractionAt: Date;
}

/**
 * Stage depends on contributions (knowledge taught, shared moments) and on the
 * relationship lasting across days — message volume alone cannot reach "close".
 */
export function computeStage(s: StageInput): RelationshipStage {
  const score = s.interactionCount + s.learnedKnowledgeCount * 4 + s.sharedEventsCount * 3;
  const spanDays = daysBetween(s.firstInteractionAt, s.lastInteractionAt);
  const contributions = s.learnedKnowledgeCount + s.sharedEventsCount;
  if (score >= 40 && spanDays >= 2 && contributions >= 4) return "close";
  if (score >= 12 && contributions >= 1) return "familiar";
  return "new";
}

export function toRelationshipState(r: Relationship): RelationshipState {
  return {
    stage: r.stage as RelationshipStage,
    interactionCount: r.interactionCount,
    firstInteractionAt: r.firstInteractionAt.toISOString(),
    learnedKnowledgeCount: r.learnedKnowledgeCount,
  };
}

/** Natural-language description shown in the UI instead of raw numbers. */
export function describeRelationship(profile: CharacterProfile, r: RelationshipState | null, now: Date = new Date()): string {
  if (!r || r.interactionCount === 0) return `まだお話ししたことはありません`;
  const days = daysBetween(new Date(r.firstInteractionAt), now);
  const since = days === 0 ? "今日出会ったばかり" : `出会って${days}日`;
  const parts = [since];
  if (r.learnedKnowledgeCount > 0) {
    parts.push(profile.id === "yuta" ? "教わったことが少しずつ増えています" : "あなたから聞いた話が心に残っています");
  }
  return parts.join("。");
}

async function getOrCreateRelationship(userId: string, characterId: string): Promise<Relationship> {
  return prisma.relationship.upsert({
    where: { userId_characterId: { userId, characterId } },
    update: {},
    create: { userId, characterId, interactionCount: 0 },
  });
}

export async function getRelationship(userId: string, characterId: string): Promise<Relationship | null> {
  return prisma.relationship.findUnique({ where: { userId_characterId: { userId, characterId } } });
}

/** Count a user turn and refresh the stage. */
export async function recordInteraction(userId: string, characterId: string, now: Date = new Date()): Promise<Relationship> {
  const existing = await getOrCreateRelationship(userId, characterId);
  const first = existing.interactionCount === 0 ? now : existing.firstInteractionAt;
  const next = {
    interactionCount: existing.interactionCount + 1,
    firstInteractionAt: first,
    lastInteractionAt: now,
  };
  return prisma.relationship.update({
    where: { id: existing.id },
    data: { ...next, stage: computeStage({ ...existing, ...next }) },
  });
}

/** Recount contributions from source tables and refresh the stage. */
export async function refreshContributions(userId: string, characterId: string): Promise<Relationship> {
  const existing = await getOrCreateRelationship(userId, characterId);
  const [learnedKnowledgeCount, sharedEventsCount] = await Promise.all([
    prisma.characterKnowledge.count({ where: { userId, characterId } }),
    prisma.characterEvent.count({ where: { userId, characterId, kind: "shared" } }),
  ]);
  return prisma.relationship.update({
    where: { id: existing.id },
    data: {
      learnedKnowledgeCount,
      sharedEventsCount,
      stage: computeStage({ ...existing, learnedKnowledgeCount, sharedEventsCount }),
    },
  });
}
