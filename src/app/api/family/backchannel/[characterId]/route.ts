import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { readStoredFile } from "@/lib/family/files";
import { familyRoute } from "@/lib/family/http";
import { memberForCharacter } from "@/lib/family/setup";
import { usableVoice } from "@/lib/family/voice-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** A cached backchannel clip ("うんうん") in the family voice, played right after the user speaks. */
export async function GET(_req: Request, { params }: { params: Promise<{ characterId: string }> }): Promise<Response> {
  return familyRoute(async (userId) => {
    const member = await memberForCharacter(userId, (await params).characterId);
    if (!member || !(await usableVoice(member))) return new NextResponse(null, { status: 204 });
    const clips = await prisma.storedFile.findMany({ where: { familyMemberId: member.id, kind: "backchannel" }, select: { id: true } });
    const pick = clips[Math.floor(Math.random() * clips.length)];
    const file = pick ? await readStoredFile(pick.id) : null;
    if (!file) return new NextResponse(null, { status: 204 });
    return new Response(file.data as BodyInit, { headers: { "Content-Type": file.file.mimeType, "Cache-Control": "private, max-age=3600" } });
  });
}
