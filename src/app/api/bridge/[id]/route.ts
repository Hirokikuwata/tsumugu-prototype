import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { decide } from "@/lib/family/bridge";
import { familyRoute } from "@/lib/family/http";

export const dynamic = "force-dynamic";

const schema = z.object({ decision: z.enum(["yes", "no"]) });

/** The user's answer by button to "can I tell the real X?". Only "yes" ever sends a message. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return familyRoute(async (userId) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError(parsed.error);
    const sent = await decide(userId, (await params).id, parsed.data.decision);
    return NextResponse.json({ ok: true, sent: !!sent });
  });
}
