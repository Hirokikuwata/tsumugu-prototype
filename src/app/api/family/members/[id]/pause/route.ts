import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { memberRoute, memberView } from "@/lib/family/http";
import { setPaused } from "@/lib/family/lifecycle";

export const dynamic = "force-dynamic";

const schema = z.object({ paused: z.boolean() });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return memberRoute(params, async (member) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError(parsed.error);
    return NextResponse.json({ member: await memberView(await setPaused(member, parsed.data.paused)) });
  });
}
