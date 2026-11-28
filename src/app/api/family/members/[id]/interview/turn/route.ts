import { NextResponse } from "next/server";
import { z } from "zod";
import { INTERVIEW_QUESTIONS, type InterviewField } from "@/config/family/interview";
import { validationError } from "@/lib/api";
import { memberRoute, memberView } from "@/lib/family/http";
import { interviewTurn } from "@/lib/family/interviewer";
import { interviewOf, requireConsent, saveInterview } from "@/lib/family/setup";
import { isLiveMode } from "@/lib/llm";

export const dynamic = "force-dynamic";

const field = z.enum(INTERVIEW_QUESTIONS.map((q) => q.id) as [InterviewField, ...InterviewField[]]);
const schema = z.object({
  field: field.optional(),
  utterance: z.string().max(1000).optional(),
  followUpUsed: z.boolean().default(false),
  skip: z.boolean().default(false),
  skipped: z.array(field).max(INTERVIEW_QUESTIONS.length).default([]),
});

/** One turn of the voice interview (S5). Answers are saved every turn, so it can be resumed. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return memberRoute(params, async (member) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError(parsed.error);
    await requireConsent(member);
    const turn = await interviewTurn({ ...parsed.data, answers: interviewOf(member), live: isLiveMode() });
    const saved = await saveInterview(member, turn.answers, false);
    return NextResponse.json({ member: await memberView(saved), turn });
  });
}
