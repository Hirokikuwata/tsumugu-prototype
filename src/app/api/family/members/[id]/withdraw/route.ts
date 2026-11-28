import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { memberRoute, memberView } from "@/lib/family/http";
import { withdrawScopes } from "@/lib/family/lifecycle";

export const dynamic = "force-dynamic";

const schema = z.object({ voice: z.boolean().optional(), appearance: z.boolean().optional() });

/** Withdraw consent for the voice and/or the look; the character switches to defaults. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return memberRoute(params, async (member) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError(parsed.error);
    return NextResponse.json({ member: await memberView(await withdrawScopes(member, parsed.data)) });
  });
}
