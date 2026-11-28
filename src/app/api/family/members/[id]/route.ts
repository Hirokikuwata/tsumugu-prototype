import { NextResponse } from "next/server";
import { memberRoute, memberView } from "@/lib/family/http";
import { deleteFamilyMember } from "@/lib/family/lifecycle";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params): Promise<Response> {
  return memberRoute(params, async (member) => NextResponse.json({ member: await memberView(member) }));
}

/** "このキャラを消す": deletes every piece of the family member's data. */
export async function DELETE(_req: Request, { params }: Params): Promise<Response> {
  return memberRoute(params, async (member) => {
    await deleteFamilyMember(member, "family");
    return NextResponse.json({ ok: true });
  });
}
