import type { MemoryRecord } from "../../types";
import type { ExtractedMemory, ExtractionResult } from "../extraction";
import { planMemoryWrites } from "../operations";
import type { MemoryRetriever, RetrievalQuery } from "../retrieve";

/** Memory abilities from LongMemEval (Wu et al., ICLR 2025), plus paraphrase matching. */
const MEMORY_ABILITIES = [
  "information_extraction",
  "multi_session",
  "temporal",
  "knowledge_update",
  "abstention",
  "paraphrase",
] as const;
type MemoryAbility = (typeof MEMORY_ABILITIES)[number];

export type FixtureMemory = Pick<MemoryRecord, "id" | "content"> & Partial<Omit<MemoryRecord, "id" | "content" | "createdAt">> & { createdAt: string };

/**
 * A simulated extraction result applied through the real write planner before
 * retrieval. `replaces` / `invalidated[].ref` use fixture memory ids as refs.
 */
interface FixtureIngest {
  at: string;
  memories: (Partial<ExtractedMemory> & { id: string; content: string })[];
  invalidated?: ExtractionResult["invalidated"];
}

export interface RetrievalCase {
  id: string;
  ability: MemoryAbility;
  description: string;
  now: string;
  memories: FixtureMemory[];
  /** Optional write step (update / invalidate) applied before retrieval. */
  ingest?: FixtureIngest;
  query: RetrievalQuery;
  /** Memory ids that must appear in the top-k. */
  expected: string[];
  /** Memory ids that must not appear in the top-k (outdated facts, unconfirmed inferences). */
  forbidden?: string[];
  /**
   * Set when the case targets an improvement that is planned but not implemented
   * (retrieval improvements still to come). Such cases are expected to fail for now.
   */
  pendingUntil?: "P1" | "P2" | "P3" | "P4";
}

interface CaseResult {
  id: string;
  ability: MemoryAbility;
  recall: number;
  violations: string[];
  passed: boolean;
  retrieved: string[];
}

function toMemoryRecord(m: FixtureMemory): MemoryRecord {
  return {
    type: "user_fact",
    category: "background",
    characterId: "eval",
    keywords: [],
    source: "user_message",
    isConfirmed: true,
    importance: 0.5,
    ...m,
    createdAt: new Date(m.createdAt),
  };
}

/** Apply a simulated extraction to the fixture store with the production planner. */
function applyIngest(store: MemoryRecord[], ingest: FixtureIngest): MemoryRecord[] {
  const at = new Date(ingest.at);
  const current = store.filter((m) => !m.invalidatedAt);
  const memories: ExtractedMemory[] = ingest.memories.map((m) => ({
    type: "user_fact",
    category: "background",
    keywords: [],
    source: "user_message",
    importance: 0.5,
    ...m,
  }));
  const plan = planMemoryWrites({
    memories,
    invalidated: ingest.invalidated ?? [],
    refs: new Map(current.map((m) => [m.id, m.id])),
    current,
  });
  const next = store.map((m) => ({ ...m }));
  const idOf = new Map(ingest.memories.map((m, i) => [memories[i]!, m.id]));
  for (const c of plan.creates) {
    const { eventAt: _eventAt, replaces: _replaces, ...fields } = c.memory;
    next.push({ ...toMemoryRecord({ ...fields, id: idOf.get(c.memory)!, createdAt: ingest.at }), eventAt: c.eventAt });
    const old = next.find((m) => m.id === c.replacesId);
    if (old) Object.assign(old, { invalidatedAt: at, invalidReason: "superseded" });
  }
  for (const inv of plan.invalidations) {
    const old = next.find((m) => m.id === inv.id);
    if (old) Object.assign(old, { invalidatedAt: at, invalidReason: inv.reason });
  }
  return next;
}

export function runRetrievalCase(c: RetrievalCase, retriever: MemoryRetriever, k: number, distractors: FixtureMemory[] = []): CaseResult {
  const stored = [...c.memories, ...distractors].map(toMemoryRecord);
  const candidates = c.ingest ? applyIngest(stored, c.ingest) : stored;
  const retrieved = retriever.retrieve(c.query, candidates, k, new Date(c.now)).map((m) => m.id);
  const hits = c.expected.filter((id) => retrieved.includes(id)).length;
  const recall = c.expected.length === 0 ? 1 : hits / c.expected.length;
  const violations = (c.forbidden ?? []).filter((id) => retrieved.includes(id));
  return { id: c.id, ability: c.ability, recall, violations, passed: recall === 1 && violations.length === 0, retrieved };
}

interface AbilitySummary {
  ability: MemoryAbility;
  cases: number;
  passed: number;
  meanRecall: number;
}

export function summarize(results: CaseResult[]): AbilitySummary[] {
  return MEMORY_ABILITIES.map((ability) => {
    const rs = results.filter((r) => r.ability === ability);
    return {
      ability,
      cases: rs.length,
      passed: rs.filter((r) => r.passed).length,
      meanRecall: rs.length ? rs.reduce((sum, r) => sum + r.recall, 0) / rs.length : 0,
    };
  }).filter((s) => s.cases > 0);
}
