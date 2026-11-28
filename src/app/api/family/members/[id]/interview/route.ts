import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { memberRoute, memberView } from "@/lib/family/http";
import { saveInterview } from "@/lib/family/setup";

export const dynamic = "force-dynamic";

const schema = z.object({
  answers: z.array(z.object({ questionId: z.string().max(40), answer: z.string().max(1000) })).max(30),
  finished: z.boolean().default(false),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return memberRoute(params, async (member) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError(parsed.error);
    return NextResponse.json({ member: await memberView(await saveInterview(member, parsed.data.answers, parsed.data.finished)) });
  });
}
