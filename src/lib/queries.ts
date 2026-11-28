import { getCharacter } from "./characters";
import { prisma } from "./db";
import { toMemoryRecord } from "./memory/store";
import { describeRelationship, toRelationshipState } from "./relationship";
import type { CharacterProfile, MemoryRecord, RelationshipState } from "./types";

export async function getRecentCharacters(userId: string, characterIds: string[]) {
  const recent = await prisma.relationship.findMany({
    where: { userId, characterId: { in: characterIds }, interactionCount: { gt: 0 } },
    orderBy: [{ lastInteractionAt: "desc" }, { characterId: "asc" }],
    take: 10,
    select: {
      lastInteractionAt: true,
      character: {
        select: {
          id: true,
          name: true,
          avatarColor: true,
          conversations: {
            where: { userId },
            select: {
              messages: {
                where: { role: { in: ["user", "assistant"] } },
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                take: 1,
                select: { content: true, createdAt: true },
              },
            },
          },
        },
      },
    },
  });
  return recent.map(({ character: { conversations, ...character }, lastInteractionAt }) => ({
    character,
    lastInteractionAt,
    lastMessage: conversations[0]?.messages[0] ?? null,
  }));
}

interface JourneyData {
  profile: CharacterProfile;
  relationship: RelationshipState | null;
  relationshipLabel: string;
  relationshipDescription: string;
  knowledge: { id: string; topic: string; content: string; status: string; createdAt: Date; organizedAt: Date | null }[];
  openThreads: MemoryRecord[];
  sharedMemories: MemoryRecord[];
  timeline: { id: string; kind: string; title: string; detail: string | null; date: Date; isFictional: boolean }[];
  upcoming: { id: string; title: string }[];
}

export async function getJourney(userId: string, characterId: string): Promise<JourneyData | null> {
  const profile = await getCharacter(characterId, userId);
  if (!profile) return null;
  const [rel, knowledge, memories, events] = await Promise.all([
    prisma.relationship.findUnique({ where: { userId_characterId: { userId, characterId } } }),
    prisma.characterKnowledge.findMany({ where: { userId, characterId }, orderBy: { createdAt: "asc" } }),
    prisma.memory.findMany({ where: { userId, characterId, invalidatedAt: null, type: { in: ["open_thread", "shared_experience"] } }, orderBy: { createdAt: "desc" } }),
    prisma.characterEvent.findMany({ where: { userId, characterId }, orderBy: { createdAt: "asc" } }),
  ]);
  const relationship = rel ? toRelationshipState(rel) : null;
  const talked = (relationship?.interactionCount ?? 0) > 0;
  const records = memories.map(toMemoryRecord);

  const timeline = events
    .filter((e) => e.status === "done")
    .map((e) => ({ id: e.id, kind: e.kind, title: e.title, detail: e.detail, date: e.occurredAt ?? e.createdAt, isFictional: e.isFictional }));
  if (rel && talked) {
    timeline.push({ id: "first", kind: "milestone", title: `はじめて${profile.name}と話した`, detail: null, date: rel.firstInteractionAt, isFictional: false });
  }
  timeline.sort((a, b) => a.date.getTime() - b.date.getTime());

  return {
    profile,
    relationship,
    relationshipLabel: talked && relationship ? profile.stageLabels[relationship.stage] : "まだ話していません",
    relationshipDescription: describeRelationship(profile, relationship),
    knowledge,
    openThreads: records.filter((m) => m.type === "open_thread" && m.isConfirmed),
    sharedMemories: records.filter((m) => m.type === "shared_experience" && m.isConfirmed),
    timeline,
    upcoming: events.filter((e) => e.status === "scheduled").map((e) => ({ id: e.id, title: e.title })),
  };
}
