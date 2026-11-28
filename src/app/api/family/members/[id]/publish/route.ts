import { NextResponse } from "next/server";
import { memberRoute, memberView } from "@/lib/family/http";
import { publish } from "@/lib/family/setup";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return memberRoute(params, async (member) => NextResponse.json({ member: await memberView(await publish(member)) }));
}
