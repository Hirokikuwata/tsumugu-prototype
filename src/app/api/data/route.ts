import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { prisma } from "@/lib/db";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  // Omit characterId to delete data for all characters.
  characterId: z.string().min(1).optional(),
  target: z.enum(["all", "conversations", "memories"]),
});

export async function DELETE(req: Request): Promise<NextResponse> {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const userId = await getCurrentUserId();
  const where = { userId, ...(parsed.data.characterId ? { characterId: parsed.data.characterId } : {}) };
  const { target } = parsed.data;

  const ops = [];
  if (target === "all" || target === "conversations") ops.push(prisma.conversation.deleteMany({ where }));
  if (target === "all" || target === "memories") {
    ops.push(prisma.characterEvent.deleteMany({ where }));
    ops.push(prisma.characterKnowledge.deleteMany({ where }));
    ops.push(prisma.memory.deleteMany({ where }));
  }
  // Portrait and episodes are derived from memories and messages, so they go with either.
  ops.push(prisma.memorySummary.deleteMany({ where }));
  if (target === "all") ops.push(prisma.relationship.deleteMany({ where }));
  await prisma.$transaction(ops);
  if (target === "memories") {
    await prisma.relationship.updateMany({ where, data: { learnedKnowledgeCount: 0, sharedEventsCount: 0, stage: "new" } });
  }
  return NextResponse.json({ ok: true });
}
