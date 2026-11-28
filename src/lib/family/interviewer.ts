/**
 * S5 voice interview: an AI interviewer asks the questions in INTERVIEW_QUESTIONS one
 * at a time. The family member's words are stored verbatim as the answer; the model
 * only writes a short acknowledgement and at most one follow-up per question, so it
 * can never put words in the family member's mouth. Skips are detected by keyword,
 * so the whole flow works without an API key.
 */
import "server-only";
import { z } from "zod";
import {
  INTERVIEW_ACKS,
  INTERVIEW_CLOSING,
  INTERVIEW_OPENING,
  INTERVIEW_QUESTIONS,
  INTERVIEW_REQUIRED_RETRY,
  INTERVIEW_SKIP_PATTERN,
  INTERVIEWER_PROMPT,
  type InterviewField,
  type InterviewQuestion,
} from "@/config/family/interview";
import { complete } from "../llm";

interface InterviewTurnInput {
  /** Answers saved so far (questionId → text). */
  answers: { questionId: string; answer: string }[];
  /** Questions skipped in this session. */
  skipped: InterviewField[];
  /** The question being answered; absent on the first call (or when resuming). */
  field?: InterviewField;
  /** What the family member said (recognised speech, possibly corrected by hand). */
  utterance?: string;
  /** The current answer is a reply to the follow-up, so no further follow-up is asked. */
  followUpUsed?: boolean;
  /** Explicit skip from the button. */
  skip?: boolean;
  live: boolean;
}

interface InterviewTurnResult {
  answers: { questionId: string; answer: string }[];
  skipped: InterviewField[];
  /** The question now being asked, or null when the interview is over. */
  field: InterviewField | null;
  /** True when `say` ends with a follow-up for `field` rather than its main question. */
  followUp: boolean;
  /** What the interviewer says next (read aloud by the client). */
  say: string;
  done: boolean;
}

const MAX_ANSWER = 1000;

function questionOf(field: InterviewField): InterviewQuestion {
  return INTERVIEW_QUESTIONS.find((q) => q.id === field)!;
}

/** "飛ばして", "答えたくない" … Only short utterances count, so stories that mention "パス" are kept. */
export function isSkipUtterance(text: string): boolean {
  const t = text.replace(/[\s、。！!？?]/g, "");
  return t.length > 0 && t.length <= 15 && INTERVIEW_SKIP_PATTERN.test(t);
}

/** The first question that is neither answered nor skipped, excluding `except`. */
export function nextField(answers: { questionId: string; answer: string }[], skipped: InterviewField[], except?: InterviewField): InterviewField | null {
  const answered = new Set(answers.filter((a) => a.answer.trim()).map((a) => a.questionId));
  const q = INTERVIEW_QUESTIONS.find((x) => x.id !== except && !answered.has(x.id) && !skipped.includes(x.id));
  return q?.id ?? null;
}

const turnSchema = z.object({
  ack: z.string().trim().min(1).max(60),
  followUp: z.string().trim().max(80).nullable().optional(),
});

function stripFence(raw: string): string {
  const m = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(raw.trim());
  return m?.[1] ?? raw.trim();
}

/** Model call for the acknowledgement and an optional follow-up. Null on any failure. */
async function modelTurn(question: InterviewQuestion, answer: string, allowFollowUp: boolean): Promise<{ ack: string; followUp: string | null } | null> {
  try {
    const { content } = await complete({
      messages: [
        { role: "system", content: INTERVIEWER_PROMPT },
        {
          role: "user",
          content: `質問：${question.question}\n答え：${answer}\n${allowFollowUp ? "必要なら followUp を1つだけ作ってください。" : "followUp は null にしてください。"}`,
        },
      ],
      json: true,
      temperature: 0.4,
      maxTokens: 200,
      timeoutMs: 8_000,
    });
    const parsed = turnSchema.safeParse(JSON.parse(stripFence(content)));
    if (!parsed.success) return null;
    const followUp = allowFollowUp ? parsed.data.followUp?.trim() || null : null;
    return { ack: parsed.data.ack, followUp: followUp && /[？?]$/.test(followUp) ? followUp : null };
  } catch (e) {
    console.warn("[family] interviewer turn failed, using fixed lines", e instanceof Error ? e.message : e);
    return null;
  }
}

function fixedAck(answerCount: number): string {
  return INTERVIEW_ACKS[answerCount % INTERVIEW_ACKS.length]!;
}

function ask(prefix: string, field: InterviewField | null): Pick<InterviewTurnResult, "field" | "followUp" | "say" | "done"> {
  if (!field) return { field: null, followUp: false, say: `${prefix}${INTERVIEW_CLOSING}`, done: true };
  return { field, followUp: false, say: `${prefix}${questionOf(field).question}`, done: false };
}

export async function interviewTurn(input: InterviewTurnInput): Promise<InterviewTurnResult> {
  const answers = input.answers.filter((a) => a.answer.trim()).map((a) => ({ questionId: a.questionId, answer: a.answer.trim() }));
  const skipped = [...new Set(input.skipped)];
  const utterance = input.utterance?.trim() ?? "";

  // Start or resume: greet and ask the first open question.
  if (!input.field) {
    const prefix = answers.length === 0 ? `${INTERVIEW_OPENING}では、はじめの質問です。` : "続きから始めます。";
    return { answers, skipped, ...ask(prefix, nextField(answers, skipped)) };
  }

  const field = input.field;
  const question = questionOf(field);

  if (input.skip || isSkipUtterance(utterance) || !utterance) {
    if (question.required) {
      return { answers, skipped, field, followUp: false, say: `${INTERVIEW_REQUIRED_RETRY}${question.question}`, done: false };
    }
    // Skipping a follow-up keeps the main answer; skipping the question drops it.
    const kept = input.followUpUsed ? answers : answers.filter((a) => a.questionId !== field);
    const nextSkipped = input.followUpUsed ? skipped : [...skipped, field];
    const prefix = input.followUpUsed ? "わかりました。次の質問です。" : "わかりました。飛ばしますね。";
    return { answers: kept, skipped: nextSkipped, ...ask(prefix, nextField(kept, nextSkipped, field)) };
  }

  const previous = answers.find((a) => a.questionId === field)?.answer ?? "";
  const merged = (input.followUpUsed && previous ? `${previous}\n${utterance}` : utterance).slice(0, MAX_ANSWER);
  const nextAnswers = [...answers.filter((a) => a.questionId !== field), { questionId: field, answer: merged }];

  const allowFollowUp = input.live && !!question.followUp && !input.followUpUsed;
  const model = input.live ? await modelTurn(question, merged, allowFollowUp) : null;
  const ack = model?.ack ?? fixedAck(nextAnswers.length);

  if (model?.followUp) {
    return { answers: nextAnswers, skipped, field, followUp: true, say: `${ack}${model.followUp}`, done: false };
  }
  const following = nextField(nextAnswers, skipped, field);
  return { answers: nextAnswers, skipped, ...ask(following ? `${ack}次の質問です。` : ack, following) };
}
