import { NextResponse } from "next/server";
import { memberRoute } from "@/lib/family/http";
import { parsePersona } from "@/lib/family/persona";
import { previewGreeting } from "@/lib/family/prompt";
import { synthesizeWav, usableVoice } from "@/lib/family/voice-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * S6 preview: a short greeting in the replicated voice. The text is fixed on the
 * server, so this endpoint cannot be used to make the voice say arbitrary things.
 * 204 → the client uses its default voice.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return memberRoute(params, async (member) => {
    const persona = parsePersona(member.persona);
    const voice = await usableVoice(member);
    if (!persona || !voice) return new NextResponse(null, { status: 204 });
    const r = await synthesizeWav(member, voice, previewGreeting(persona)).catch((e: unknown) => {
      console.warn("[family] preview synthesis failed", e instanceof Error ? e.message : e);
      return null;
    });
    if (!r) return new NextResponse(null, { status: 204 });
    return new Response(r.wav as BodyInit, { headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" } });
  });
}
