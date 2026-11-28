import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { memberRoute } from "@/lib/family/http";
import { matchVoice } from "@/lib/family/setup";

export const dynamic = "force-dynamic";

// Only these numbers are sent; the recording itself never leaves the device.
const schema = z.object({
  features: z.object({
    pitch: z.number().min(-30).max(40),
    pitchRange: z.number().min(0).max(40),
    brightness: z.number().min(0).max(12_000),
    rate: z.number().min(0).max(30),
    voicedSec: z.number().min(0).max(600),
  }),
});

/** Match mode: the three prebuilt voices closest to the family member's voice. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return memberRoute(params, async (member) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError(parsed.error);
    return NextResponse.json({ candidates: await matchVoice(member, parsed.data.features) });
  });
}
