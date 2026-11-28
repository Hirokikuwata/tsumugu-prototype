import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, validationError } from "@/lib/api";
import { prisma } from "@/lib/db";
import { afterMemoryChanged } from "@/lib/memory/consolidate";
import { refreshContributions } from "@/lib/relationship";
import { MEMORY_CATEGORIES } from "@/lib/types";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  content: z.string().trim().min(1).max(200).optional(),
  category: z.enum(MEMORY_CATEGORIES).optional(),
  isConfirmed: z.boolean().optional(),
  /** Bring back a memory that was invalidated (outdated / finished). */
  restore: z.literal(true).optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Params): Promise<NextResponse> {
  const { id } = await params;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const userId = await getCurrentUserId();
  const existing = await prisma.memory.findFirst({ where: { id, userId } });
  if (!existing) return jsonError("記憶が見つかりません", 404);

  const { content, category, isConfirmed, restore } = parsed.data;
  const memory = await prisma.memory.update({
    where: { id },
    data: {
      ...(content !== undefined ? { content, source: "user_edit", isConfirmed: true } : {}),
      ...(category !== undefined ? { category } : {}),
      ...(isConfirmed !== undefined ? { isConfirmed } : {}),
      ...(restore ? { invalidatedAt: null, invalidReason: null, supersededById: null } : {}),
    },
  });
  // Keep the character's knowledge notebook in sync with the edited memory.
  if (content !== undefined) {
    await prisma.characterKnowledge.updateMany({ where: { memoryId: id, userId }, data: { content } });
  }
  // Editing or rejecting a memory must not leave the old content in summaries.
  const removedInformation = (content !== undefined && content !== existing.content) || isConfirmed === false;
  if (removedInformation || restore || isConfirmed === true) {
    await afterMemoryChanged(userId, existing, { dropDerived: removedInformation });
  }
  return NextResponse.json({ memory });
}

export async function DELETE(_req: Request, { params }: Params): Promise<NextResponse> {
  const { id } = await params;
  const userId = await getCurrentUserId();
  const existing = await prisma.memory.findFirst({ where: { id, userId } });
  if (!existing) return jsonError("記憶が見つかりません", 404);

  // Deleting a taught memory also removes the derived knowledge and its timeline
  // entries so the character no longer uses it in future conversations.
  const knowledge = await prisma.characterKnowledge.findMany({ where: { memoryId: id, userId }, select: { id: true } });
  const knowledgeIds = knowledge.map((k) => k.id);
  await prisma.$transaction([
    prisma.characterEvent.deleteMany({ where: { userId, knowledgeId: { in: knowledgeIds } } }),
    prisma.characterKnowledge.deleteMany({ where: { id: { in: knowledgeIds } } }),
    prisma.memory.delete({ where: { id } }),
  ]);
  await afterMemoryChanged(userId, existing, { dropDerived: true });
  await refreshContributions(userId, existing.characterId);
  return NextResponse.json({ ok: true });
}
