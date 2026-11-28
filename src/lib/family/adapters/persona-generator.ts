import type { InterviewField } from "@/config/family/interview";
import { displayNameFor, type Persona, type PersonaUpdateProposal } from "../persona";

export interface InterviewAnswer {
  questionId: InterviewField;
  question: string;
  answer: string;
}

export interface PersonaInput {
  relation: string;
  answers: InterviewAnswer[];
}

export interface PersonaGenerator {
  readonly name: "llm" | "mock";
  generate(input: PersonaInput): Promise<Persona>;
  proposeUpdate(persona: Persona, updateText: string): Promise<PersonaUpdateProposal>;
}

/** Split a free-form answer into short items ("、" / newline / "。" separated). */
export function splitItems(text: string, max = 5): string[] {
  return text
    .split(/[\n。、,，;；・]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && !/^(特に)?(なし|ない|ありません)$/.test(s))
    .slice(0, max);
}

const CATCHPHRASE = /「([^」]{1,20})」/g;

/**
 * Deterministic persona builder. Used without an API key, and as the base the LLM
 * generator refines. Every fact comes from the interview (source: family_interview).
 */
export function buildPersonaFromAnswers(input: PersonaInput, now: Date = new Date()): Persona {
  const get = (id: InterviewField): string => input.answers.find((a) => a.questionId === id)?.answer.trim() ?? "";
  const iso = now.toISOString();
  const calledAs = get("calledAs") || input.relation || "家族";
  const style = get("speechStyle");
  const catchphrases = [...style.matchAll(CATCHPHRASE)].map((m) => m[1]!).slice(0, 5);
  const news = get("recentNews");
  return {
    displayName: displayNameFor(calledAs),
    relation: input.relation || "家族",
    callsUserAs: get("callsUserAs") || "あなた",
    calledAs,
    speechStyle: { politeness: "casual", catchphrases, notes: style.slice(0, 200) },
    facts: splitItems(news).map((text, i) => ({ id: `f${i + 1}`, text, source: "family_interview" as const, updatedAt: iso })),
    sharedMemories: splitItems(get("sharedMemories"), 3).map((text, i) => ({ id: `m${i + 1}`, text, source: "family_interview" as const, updatedAt: iso })),
    wantsToLearnFromUser: splitItems(get("learning")),
    ngTopics: splitItems(get("ngTopics"), 10),
    messageForUser: get("messageForUser").slice(0, 300),
    recentNews: news ? { text: news.slice(0, 300), updatedAt: iso } : null,
  };
}

export class MockPersonaGenerator implements PersonaGenerator {
  readonly name = "mock" as const;

  async generate(input: PersonaInput): Promise<Persona> {
    return buildPersonaFromAnswers(input);
  }

  async proposeUpdate(_persona: Persona, updateText: string): Promise<PersonaUpdateProposal> {
    const text = updateText.trim().slice(0, 300);
    return { recentNews: { text }, addFacts: splitItems(text, 2).map((t) => ({ text: t })), removeFactIds: [] };
  }
}
