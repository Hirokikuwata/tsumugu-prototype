import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { memberRoute, memberView } from "@/lib/family/http";
import { updateDraft } from "@/lib/family/setup";

export const dynamic = "force-dynamic";

const schema = z.object({
  persona: z.unknown().optional(),
  avatar: z.unknown().optional(),
  ttsModel: z.enum(["lite", "flash"]).optional(),
});

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return memberRoute(params, async (member) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError(parsed.error);
    const { ttsModel, ...rest } = parsed.data;
    const model = ttsModel === "flash" ? (process.env.GEMINI_TTS_MODEL_FLASH?.trim() || "gemini-3.8-flash-tts") : ttsModel === "lite" ? null : undefined;
    return NextResponse.json({ member: await memberView(await updateDraft(member, { ...rest, ttsModel: model })) });
  });
}
