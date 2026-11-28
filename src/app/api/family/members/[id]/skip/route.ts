import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { memberRoute, memberView } from "@/lib/family/http";
import { skipStep } from "@/lib/family/setup";

export const dynamic = "force-dynamic";

// No body (older clients) means the photo step.
const schema = z.object({ step: z.enum(["photo", "voice", "consent_audio"]).default("photo") });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return memberRoute(params, async (member) => {
    const parsed = schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return validationError(parsed.error);
    return NextResponse.json({ member: await memberView(await skipStep(member, parsed.data.step)) });
  });
}
