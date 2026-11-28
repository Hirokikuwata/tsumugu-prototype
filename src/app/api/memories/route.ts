import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, validationError } from "@/lib/api";
import { getCharacter } from "@/lib/characters";
import { prisma } from "@/lib/db";
import { afterMemoryChanged, getPortrait, usablePortrait } from "@/lib/memory/consolidate";
import { listMemories } from "@/lib/memory/store";
import { refreshContributions } from "@/lib/relationship";
import { MEMORY_CATEGORIES, type MemoryCategory, type MemoryType } from "@/lib/types";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<NextResponse> {
  const userId = await getCurrentUserId();
  const characterId = new URL(req.url).searchParams.get("characterId") ?? undefined;
  const memories = await listMemories(userId, characterId);
  const characterIds = characterId ? [characterId] : [...new Set(memories.map((m) => m.characterId))];
  const portraits = [];
  for (const id of characterIds) {
    const { portrait } = usablePortrait(await getPortrait(userId, id), memories.filter((m) => m.characterId === id));
    if (portrait) portraits.push({ characterId: id, content: portrait.content, updatedAt: portrait.updatedAt });
  }
  return NextResponse.json({ memories, portraits });
}

const createSchema = z.object({
  characterId: z.string().min(1),
  category: z.enum(MEMORY_CATEGORIES),
  content: z.string().trim().min(1, "内容を入力してください").max(200),
});

const TYPE_FOR_CATEGORY: Record<MemoryCategory, MemoryType> = {
  hobby: "user_fact",
  background: "user_fact",
  likes: "user_preference",
  taught: "knowledge_taught",
  future_topic: "open_thread",
  memory: "shared_experience",
};

export async function POST(req: Request): Promise<NextResponse> {
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const userId = await getCurrentUserId();
  const profile = await getCharacter(parsed.data.characterId, userId);
  if (!profile) return jsonError("キャラクターが見つかりません", 404);

  const { category, content } = parsed.data;
  const type = TYPE_FOR_CATEGORY[category];
  const memory = await prisma.memory.create({
    data: { userId, characterId: profile.id, type, category, content, source: "user_edit", isConfirmed: true, importance: 0.7 },
  });
  await afterMemoryChanged(userId, memory, { dropDerived: false });
  if (type === "knowledge_taught") {
    await prisma.characterKnowledge.create({
      data: { userId, characterId: profile.id, memoryId: memory.id, topic: content.slice(0, 12), content },
    });
    await refreshContributions(userId, profile.id);
  }
  return NextResponse.json({ memory }, { status: 201 });
}
