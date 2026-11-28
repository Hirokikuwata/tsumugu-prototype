import { z } from "zod";

/** Where a persona fact came from. "inferred" facts must never be stated as the family member's view. */
const FACT_SOURCES = ["family_interview", "family_update", "user_conversation", "inferred"] as const;

const text = (max: number) => z.string().trim().max(max);

const personaFactSchema = z.object({
  id: z.string().min(1).max(40),
  text: text(200).min(1),
  source: z.enum(FACT_SOURCES),
  updatedAt: z.string().optional(),
});
type PersonaFact = z.infer<typeof personaFactSchema>;

export const personaSchema = z.object({
  displayName: text(40).min(1),
  relation: text(20).min(1),
  callsUserAs: text(20).min(1),
  calledAs: text(20).min(1),
  speechStyle: z.object({
    politeness: z.enum(["casual", "polite"]).default("casual"),
    catchphrases: z.array(text(30).min(1)).max(8).default([]),
    notes: text(200).default(""),
  }),
  facts: z.array(personaFactSchema).max(30).default([]),
  sharedMemories: z.array(personaFactSchema).max(10).default([]),
  wantsToLearnFromUser: z.array(text(60).min(1)).max(10).default([]),
  ngTopics: z.array(text(60).min(1)).max(20).default([]),
  messageForUser: text(300).default(""),
  recentNews: z.object({ text: text(300), updatedAt: z.string() }).nullable().default(null),
});
export type Persona = z.infer<typeof personaSchema>;

/** Partial persona proposed from a family update; applied only after the family approves it. */
export const personaUpdateSchema = z.object({
  recentNews: z.object({ text: text(300).min(1) }).optional(),
  addFacts: z.array(z.object({ text: text(200).min(1) })).max(5).default([]),
  removeFactIds: z.array(z.string()).max(10).default([]),
  wantsToLearnFromUser: z.array(text(60).min(1)).max(10).optional(),
});
export type PersonaUpdateProposal = z.infer<typeof personaUpdateSchema>;

export function parsePersona(raw: string | null | undefined): Persona | null {
  if (!raw) return null;
  try {
    const parsed = personaSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function displayNameFor(calledAs: string): string {
  return `村の${calledAs}`;
}

/** Facts the character may present as real (everything except AI inferences). */
export function statedFacts(persona: Persona): PersonaFact[] {
  return persona.facts.filter((f) => f.source !== "inferred");
}

export function applyPersonaUpdate(persona: Persona, update: PersonaUpdateProposal, now: Date = new Date()): Persona {
  const iso = now.toISOString();
  const kept = persona.facts.filter((f) => !update.removeFactIds.includes(f.id));
  const base = now.getTime().toString(36);
  const added = update.addFacts.map((f, i) => ({ id: `u${base}-${i}`, text: f.text, source: "family_update" as const, updatedAt: iso }));
  return {
    ...persona,
    facts: [...kept, ...added].slice(-30),
    recentNews: update.recentNews ? { text: update.recentNews.text, updatedAt: iso } : persona.recentNews,
    wantsToLearnFromUser: update.wantsToLearnFromUser ?? persona.wantsToLearnFromUser,
  };
}
