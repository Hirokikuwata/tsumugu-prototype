import { NextResponse } from "next/server";
import { deleteFamilyReply } from "@/lib/family/bridge";
import { memberRoute } from "@/lib/family/http";

export const dynamic = "force-dynamic";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; messageId: string }> }): Promise<Response> {
  const p = await params;
  return memberRoute(Promise.resolve({ id: p.id }), async (member) => {
    await deleteFamilyReply(member, p.messageId);
    return NextResponse.json({ ok: true });
  });
}
