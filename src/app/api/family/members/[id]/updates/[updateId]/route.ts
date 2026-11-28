import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { memberRoute, memberView } from "@/lib/family/http";
import { decideUpdate } from "@/lib/family/lifecycle";

export const dynamic = "force-dynamic";

const schema = z.object({ decision: z.enum(["approve", "reject"]), proposal: z.unknown().optional() });

export async function POST(req: Request, { params }: { params: Promise<{ id: string; updateId: string }> }): Promise<Response> {
  const p = await params;
  return memberRoute(Promise.resolve({ id: p.id }), async (member) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError(parsed.error);
    const updated = await decideUpdate(member, p.updateId, parsed.data.decision, parsed.data.proposal);
    return NextResponse.json({ member: await memberView(updated) });
  });
}
