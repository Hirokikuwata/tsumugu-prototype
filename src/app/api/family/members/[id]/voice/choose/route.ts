import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { memberRoute, memberView } from "@/lib/family/http";
import { chooseVoice } from "@/lib/family/setup";

export const dynamic = "force-dynamic";

const schema = z.object({ name: z.string().min(1).max(40) });

/** Match mode: keep the chosen prebuilt voice for this character. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return memberRoute(params, async (member) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError(parsed.error);
    return NextResponse.json({ member: await memberView(await chooseVoice(member, parsed.data.name)) });
  });
}
