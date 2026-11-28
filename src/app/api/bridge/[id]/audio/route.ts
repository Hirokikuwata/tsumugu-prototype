import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { readStoredFile } from "@/lib/family/files";
import { familyRoute } from "@/lib/family/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The real recorded reply of a family member, played back unchanged. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return familyRoute(async (userId) => {
    const m = await prisma.bridgeMessage.findFirst({ where: { id: (await params).id, userId, direction: "family_to_user", isRealVoice: true } });
    const file = m?.audioFileId ? await readStoredFile(m.audioFileId) : null;
    if (!file) return NextResponse.json({ error: "見つかりません" }, { status: 404 });
    return new Response(file.data as BodyInit, { headers: { "Content-Type": file.file.mimeType, "Cache-Control": "private, no-store" } });
  });
}
