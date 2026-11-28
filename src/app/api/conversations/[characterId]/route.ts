import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { getCharacter } from "@/lib/characters";
import { prisma } from "@/lib/db";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ characterId: string }> }): Promise<NextResponse> {
  const { characterId } = await params;
  const userId = await getCurrentUserId();
  const profile = await getCharacter(characterId, userId);
  if (!profile) return jsonError("キャラクターが見つかりません", 404);

  const conversation = await prisma.conversation.findUnique({
    where: { userId_characterId: { userId, characterId } },
    include: { messages: { orderBy: { createdAt: "asc" }, take: 300 } },
  });
  return NextResponse.json({
    messages: (conversation?.messages ?? []).map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      origin: m.origin,
      createdAt: m.createdAt,
    })),
  });
}
