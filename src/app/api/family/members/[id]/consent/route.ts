import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { memberRoute, memberView } from "@/lib/family/http";
import { recordConsent } from "@/lib/family/setup";

export const dynamic = "force-dynamic";

const schema = z.object({
  isAdult: z.boolean(),
  scopes: z.object({ voice: z.boolean(), appearance: z.boolean(), persona: z.boolean() }),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return memberRoute(params, async (member) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError(parsed.error);
    return NextResponse.json({ member: await memberView(await recordConsent(member, parsed.data)) });
  });
}
