import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api";
import { prisma } from "@/lib/db";
import { familyRoute, memberView } from "@/lib/family/http";
import { createFamilyMember } from "@/lib/family/setup";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return familyRoute(async (userId) => {
    const members = await prisma.familyMember.findMany({ where: { userId, status: { not: "deleted" } }, orderBy: { createdAt: "asc" } });
    return NextResponse.json({ members: await Promise.all(members.map(memberView)) });
  });
}

const createSchema = z.object({ relation: z.string().trim().min(1, "続柄を入力してください").max(20) });

export async function POST(req: Request): Promise<Response> {
  return familyRoute(async (userId) => {
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError(parsed.error);
    const member = await createFamilyMember(userId, parsed.data.relation);
    return NextResponse.json({ member: await memberView(member) }, { status: 201 });
  });
}
