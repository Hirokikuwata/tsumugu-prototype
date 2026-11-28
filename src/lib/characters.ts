import type { Character } from "@prisma/client";
import { prisma } from "./db";
import { isFamilyBridgeEnabled } from "./family/flags";
import type { CharacterProfile, RelationshipStage } from "./types";
import { parseJsonArray } from "./utils";

const DEFAULT_STAGE_LABELS: Record<RelationshipStage, string> = {
  new: "出会ったばかり",
  familiar: "打ち解けてきた",
  close: "大切な存在",
};

function toProfile(row: Character): CharacterProfile {
  let stageLabels = DEFAULT_STAGE_LABELS;
  try {
    stageLabels = { ...DEFAULT_STAGE_LABELS, ...(JSON.parse(row.stageLabels) as Partial<typeof stageLabels>) };
  } catch {
    // keep defaults
  }
  return {
    id: row.id,
    name: row.name,
    age: row.age,
    role: row.role,
    appearance: row.appearance,
    intro: row.intro,
    personality: parseJsonArray(row.personality),
    interests: parseJsonArray(row.interests),
    speakingStyle: row.speakingStyle,
    relationshipType: row.relationshipType,
    learningGoals: parseJsonArray(row.learningGoals),
    systemPrompt: row.systemPrompt,
    knowledgeDomain: row.knowledgeDomain,
    notebookName: row.notebookName,
    stageLabels,
    avatarColor: row.avatarColor,
    sortOrder: row.sortOrder,
    kind: row.kind === "family" ? "family" : "builtin",
  };
}

/**
 * Family characters are visible only to their owner, only while the family bridge
 * is enabled, and only while the family member keeps them active (not paused). Without a userId only built-in characters are returned.
 */
function visibleTo(row: Character & { familyMember?: { status: string } | null }, userId?: string): boolean {
  if (row.kind !== "family") return true;
  return isFamilyBridgeEnabled() && !!userId && row.ownerUserId === userId && row.familyMember?.status === "active";
}

export async function getCharacter(id: string, userId?: string): Promise<CharacterProfile | null> {
  const row = await prisma.character.findUnique({ where: { id }, include: { familyMember: { select: { status: true } } } });
  return row && visibleTo(row, userId) ? toProfile(row) : null;
}

export async function listCharacters(userId?: string): Promise<CharacterProfile[]> {
  const includeFamily = isFamilyBridgeEnabled() && !!userId;
  const rows = await prisma.character.findMany({
    where: includeFamily ? { OR: [{ kind: "builtin" }, { kind: "family", ownerUserId: userId, familyMember: { is: { status: "active" } } }] } : { kind: "builtin" },
    orderBy: { sortOrder: "asc" },
  });
  return rows.map(toProfile);
}
