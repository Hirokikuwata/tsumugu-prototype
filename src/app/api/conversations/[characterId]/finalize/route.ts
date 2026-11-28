import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { getCharacter } from "@/lib/characters";
import { prisma } from "@/lib/db";
import { runLearning } from "@/lib/learning";
import { inBackground, refreshPortraitIfNeeded, summarizeEndedSessions } from "@/lib/memory/consolidate";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

/**
 * Called when the user leaves the chat: extract memories from any pending turns, then
 * consolidate (session episode + portrait) in the background.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ characterId: string }> }): Promise<NextResponse> {
  const { characterId } = await params;
  const userId = await getCurrentUserId();
  const profile = await getCharacter(characterId, userId);
  if (!profile) return jsonError("キャラクターが見つかりません", 404);

  const conversation = await prisma.conversation.findUnique({ where: { userId_characterId: { userId, characterId } } });
  if (!conversation) return NextResponse.json({ items: [] });
  const items = conversation.pendingExtractionTurns > 0 ? await runLearning(userId, profile, conversation.id) : [];
  inBackground("finalize", async () => {
    await summarizeEndedSessions(userId, profile, conversation.id, { includeLast: true });
    await refreshPortraitIfNeeded(userId, profile);
  });
  return NextResponse.json({ items });
}
