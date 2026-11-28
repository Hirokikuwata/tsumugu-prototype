import { NextResponse } from "next/server";
import { markPlayed } from "@/lib/family/bridge";
import { familyRoute } from "@/lib/family/http";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return familyRoute(async (userId) => {
    await markPlayed(userId, (await params).id);
    return NextResponse.json({ ok: true });
  });
}
