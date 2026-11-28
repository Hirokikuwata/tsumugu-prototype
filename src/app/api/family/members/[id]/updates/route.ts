import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { prisma } from "@/lib/db";
import { memberRoute } from "@/lib/family/http";
import { proposeUpdate, readProposal } from "@/lib/family/lifecycle";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params): Promise<Response> {
  return memberRoute(params, async (member) => {
    const rows = await prisma.personaUpdate.findMany({ where: { familyMemberId: member.id, status: "proposed" }, orderBy: { createdAt: "desc" } });
    return NextResponse.json({ updates: rows.map((u) => ({ id: u.id, rawText: u.rawText, proposal: readProposal(u), createdAt: u.createdAt })) });
  });
}

const schema = z.object({ text: z.string().trim().min(2, "近況を少し書いてください").max(1500) });

/** A short update from the family member; returns a proposal to review before it is applied. */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  return memberRoute(params, async (member) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError(parsed.error);
    const u = await proposeUpdate(member, parsed.data.text);
    return NextResponse.json({ update: { id: u.id, rawText: u.rawText, proposal: readProposal(u), createdAt: u.createdAt } }, { status: 201 });
  });
}
