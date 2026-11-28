import type { MemoryRecord } from "../types";
import { extractTerms } from "./terms";

/**
 * A retrieval query. `primary` is the current user message; `context` holds recent
 * turns (oldest first) that expand short or vague messages such as "そうなんだ".
 */
export interface RetrievalQuery {
  primary: string;
  context?: string[];
}

/**
 * Retrieval strategy interface. The MVP uses keyword + importance scoring;
 * a vector-search implementation can be swapped in later with the same shape.
 */
export interface MemoryRetriever {
  retrieve(query: string | RetrievalQuery, candidates: MemoryRecord[], limit: number, now?: Date): MemoryRecord[];
}

const RECENCY_HALF_LIFE_DAYS = 30;
/** Context turns count less than the current message so they only fill gaps. */
const CONTEXT_WEIGHT = 0.6;
/** Penalty applied to near-duplicates of already selected memories (MMR). */
const MMR_LAMBDA = 0.3;
/** Only the top `limit * MMR_POOL_FACTOR` candidates are considered for re-ranking. */
const MMR_POOL_FACTOR = 3;

interface PreparedQuery {
  terms: Set<string>;
  normalized: string;
}

function prepareQuery(text: string): PreparedQuery {
  return { terms: extractTerms(text), normalized: text.normalize("NFKC") };
}

function memoryTerms(memory: MemoryRecord): Set<string> {
  return extractTerms(`${memory.content} ${memory.keywords.join(" ")}`);
}

function lexicalRelevance(query: PreparedQuery, memory: MemoryRecord, terms: Set<string>): number {
  if (query.terms.size === 0) return 0;
  let overlap = 0;
  for (const t of query.terms) if (terms.has(t)) overlap++;
  const keywordHits = memory.keywords.filter((k) => k.length > 0 && query.normalized.includes(k.normalize("NFKC"))).length;
  return Math.min(1, (overlap + keywordHits * 2) / 4);
}

function baseScore(relevance: number, memory: MemoryRecord, now: Date): number {
  const ageDays = Math.max(0, (now.getTime() - memory.createdAt.getTime()) / 86_400_000);
  const recency = Math.pow(0.5, ageDays / RECENCY_HALF_LIFE_DAYS);
  const typeBoost = memory.type === "open_thread" || memory.type === "knowledge_taught" ? 0.05 : 0;
  return 0.55 * relevance + 0.3 * memory.importance + 0.15 * recency + typeBoost;
}

function toQuery(query: string | RetrievalQuery): RetrievalQuery {
  return typeof query === "string" ? { primary: query } : query;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

export const keywordRetriever: MemoryRetriever = {
  retrieve(query, candidates, limit, now = new Date()) {
    if (limit <= 0) return [];
    const q = toQuery(query);
    const primary = prepareQuery(q.primary);
    const contextText = (q.context ?? []).join("\n");
    const context = contextText ? prepareQuery(contextText) : null;

    const scored = candidates
      // Unconfirmed AI inferences and invalidated (outdated / finished) memories are never used.
      .filter(isActiveMemory)
      .map((m) => {
        const terms = memoryTerms(m);
        const relevance = Math.max(
          lexicalRelevance(primary, m, terms),
          context ? CONTEXT_WEIGHT * lexicalRelevance(context, m, terms) : 0,
        );
        return { m, terms, score: baseScore(relevance, m, now) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit * MMR_POOL_FACTOR);

    // Maximal marginal relevance: avoid filling the context with near-duplicates.
    const selected: typeof scored = [];
    const pool = [...scored];
    while (selected.length < limit && pool.length > 0) {
      let bestIndex = 0;
      let bestValue = -Infinity;
      for (let i = 0; i < pool.length; i++) {
        const item = pool[i]!;
        const redundancy = selected.reduce((max, s) => Math.max(max, jaccard(item.terms, s.terms)), 0);
        const value = item.score - MMR_LAMBDA * redundancy;
        if (value > bestValue) {
          bestValue = value;
          bestIndex = i;
        }
      }
      selected.push(pool.splice(bestIndex, 1)[0]!);
    }
    return selected.map(({ m }) => m);
  },
};

/**
 * Pick existing memories to show the extraction LLM so it can avoid duplicates and
 * refer to memories it should update. Memories whose terms are covered by the
 * transcript come first, then important ones.
 */
export function selectExistingForExtraction<T extends Pick<MemoryRecord, "content" | "keywords" | "importance">>(
  transcriptText: string,
  memories: T[],
  limit: number,
): T[] {
  const transcriptTerms = extractTerms(transcriptText);
  return memories
    .map((m) => {
      const terms = extractTerms(`${m.content} ${m.keywords.join(" ")}`);
      let covered = 0;
      for (const t of terms) if (transcriptTerms.has(t)) covered++;
      const coverage = terms.size > 0 ? covered / terms.size : 0;
      return { m, score: 0.7 * coverage + 0.3 * m.importance };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.m);
}

/** Memories that may be used in conversation: confirmed and still valid. */
export function isActiveMemory(m: Pick<MemoryRecord, "isConfirmed" | "invalidatedAt">): boolean {
  return m.isConfirmed && !m.invalidatedAt;
}
