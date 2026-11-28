import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { userInbox } from "@/lib/family/bridge";
import { familyRoute } from "@/lib/family/http";
import { memberForCharacter } from "@/lib/family/setup";

export const dynamic = "force-dynamic";

/** Replies from the real family member waiting for the user, plus an open ask (if any). */
export async function GET(_req: Request, { params }: { params: Promise<{ characterId: string }> }): Promise<Response> {
  return familyRoute(async (userId) => {
    const member = await memberForCharacter(userId, (await params).characterId);
    if (!member) return NextResponse.json({ replies: [], ask: null });
    const draft = await prisma.bridgeMessage.findFirst({ where: { familyMemberId: member.id, direction: "user_to_family", status: "draft", askedAt: { not: null } } });
    return NextResponse.json({ replies: await userInbox(userId, member), ask: draft ? { id: draft.id, summary: draft.summaryText } : null });
  });
}
