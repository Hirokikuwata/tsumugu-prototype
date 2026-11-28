import type { Memory } from "@prisma/client";
import { prisma } from "../db";
import type { InvalidReason, MemoryCategory, MemoryRecord, MemorySource, MemoryType } from "../types";
import { parseJsonArray } from "../utils";

export function toMemoryRecord(m: Memory): MemoryRecord {
  return {
    id: m.id,
    type: m.type as MemoryType,
    category: m.category as MemoryCategory,
    characterId: m.characterId,
    content: m.content,
    keywords: parseJsonArray(m.keywords),
    source: m.source as MemorySource,
    isConfirmed: m.isConfirmed,
    importance: m.importance,
    createdAt: m.createdAt,
    eventAt: m.eventAt,
    invalidatedAt: m.invalidatedAt,
    invalidReason: m.invalidReason as InvalidReason | null,
    evidenceCount: m.evidenceCount,
  };
}

export async function listMemories(userId: string, characterId?: string): Promise<MemoryRecord[]> {
  const rows = await prisma.memory.findMany({
    where: { userId, ...(characterId ? { characterId } : {}) },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toMemoryRecord);
}

