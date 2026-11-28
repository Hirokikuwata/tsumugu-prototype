import { NextResponse } from "next/server";
import { memberRoute, memberView } from "@/lib/family/http";
import { generateDraft } from "@/lib/family/setup";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return memberRoute(params, async (member) => {
    const result = await generateDraft(member);
    return NextResponse.json({ member: await memberView(result.member), voice: result.voice, avatar: result.avatar });
  });
}
