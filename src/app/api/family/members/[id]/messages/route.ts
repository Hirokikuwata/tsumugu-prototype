import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { createFamilyReply, familyInbox } from "@/lib/family/bridge";
import { MAX_AUDIO_BYTES, isAllowedMime } from "@/lib/family/files";
import { memberRoute } from "@/lib/family/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

/** Messages the user allowed to be passed on, with the family member's replies. */
export async function GET(_req: Request, { params }: Params): Promise<Response> {
  return memberRoute(params, async (member) => NextResponse.json({ messages: await familyInbox(member) }));
}

/** multipart/form-data: replyToId?, text?, audio? (the family member's own voice). */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  return memberRoute(params, async (member) => {
    const form = await req.formData().catch(() => null);
    if (!form) return jsonError("送信内容が正しくありません", 400);
    const replyToId = form.get("replyToId");
    const text = form.get("text");
    const audio = form.get("audio");
    let audioInput: { data: Uint8Array; mimeType: string } | undefined;
    if (audio instanceof Blob && audio.size > 0) {
      if (!isAllowedMime("reply_audio", audio.type)) return jsonError("この形式の音声は使えません", 415);
      if (audio.size > MAX_AUDIO_BYTES) return jsonError("録音が長すぎます", 413);
      audioInput = { data: new Uint8Array(await audio.arrayBuffer()), mimeType: audio.type };
    }
    const reply = await createFamilyReply(member, {
      replyToId: typeof replyToId === "string" && replyToId ? replyToId : undefined,
      text: typeof text === "string" ? text : undefined,
      audio: audioInput,
    });
    return NextResponse.json({ id: reply.id }, { status: 201 });
  });
}
