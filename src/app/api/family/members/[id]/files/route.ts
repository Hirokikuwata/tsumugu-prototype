import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { MAX_AUDIO_BYTES, MAX_PHOTO_BYTES, isAllowedMime } from "@/lib/family/files";
import { memberRoute, memberView } from "@/lib/family/http";
import { clearPhotos, uploadSetupFile } from "@/lib/family/setup";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };
const KINDS = ["consent_audio", "source_audio", "photo"] as const;

/** multipart/form-data: kind, file */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  return memberRoute(params, async (member) => {
    const form = await req.formData().catch(() => null);
    const kind = form?.get("kind");
    const file = form?.get("file");
    if (typeof kind !== "string" || !KINDS.includes(kind as (typeof KINDS)[number]) || !(file instanceof Blob)) {
      return jsonError("ファイルが正しく送られていません", 400);
    }
    const k = kind as (typeof KINDS)[number];
    const mime = file.type || "application/octet-stream";
    if (!isAllowedMime(k, mime)) return jsonError("この形式のファイルは使えません", 415);
    if (file.size > (k === "photo" ? MAX_PHOTO_BYTES : MAX_AUDIO_BYTES)) return jsonError("ファイルが大きすぎます", 413);
    const updated = await uploadSetupFile(member, k, new Uint8Array(await file.arrayBuffer()), mime);
    return NextResponse.json({ member: await memberView(updated) });
  });
}

/** Remove the uploaded photos (to retake them). */
export async function DELETE(_req: Request, { params }: Params): Promise<Response> {
  return memberRoute(params, async (member) => {
    await clearPhotos(member);
    return NextResponse.json({ member: await memberView(member) });
  });
}
