import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

/** Export all of the local user's data as a JSON download. */
export async function GET(): Promise<NextResponse> {
  const userId = await getCurrentUserId();
  const [conversations, memories, relationships, knowledge, events] = await Promise.all([
    prisma.conversation.findMany({ where: { userId }, include: { messages: { orderBy: { createdAt: "asc" } } } }),
    prisma.memory.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    prisma.relationship.findMany({ where: { userId } }),
    prisma.characterKnowledge.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    prisma.characterEvent.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
  ]);
  const body = JSON.stringify(
    { exportedAt: new Date().toISOString(), userId, conversations, memories, relationships, knowledge, events },
    null,
    2,
  );
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="tsumugu-export-${date}.json"`,
    },
  });
}
