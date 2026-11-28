import { describe, expect, it } from "vitest";
import { MEMORY_CONTEXT_LIMIT } from "../../constants";
import { keywordRetriever } from "../retrieve";
import { DISTRACTORS, RETRIEVAL_CASES } from "./cases";
import { runRetrievalCase, summarize, type RetrievalCase } from "./harness";

/**
 * Offline retrieval evaluation (LongMemEval-style abilities). Cases marked
 * `pendingUntil` target planned work and are asserted to fail with `it.fails`,
 * so implementing that work flips them and forces the marker to be removed.
 */
const K = MEMORY_CONTEXT_LIMIT;

const run = (c: RetrievalCase) => runRetrievalCase(c, keywordRetriever, K, DISTRACTORS);

describe("retrieval eval", () => {
  const ready = RETRIEVAL_CASES.filter((c) => !c.pendingUntil);
  const pending = RETRIEVAL_CASES.filter((c) => c.pendingUntil);

  it.each(ready.map((c) => [c.id, c] as const))("%s", (_id, c) => {
    const result = run(c);
    expect(result.violations, c.description).toEqual([]);
    expect(result.recall, c.description).toBe(1);
  });

  it.fails.each(pending.map((c) => [`${c.id} (pending ${c.pendingUntil})`, c] as const))("%s", (_id, c) => {
    expect(run(c).passed).toBe(true);
  });

  it("reports a per-ability summary", () => {
    const summary = summarize(RETRIEVAL_CASES.map(run));
    console.table(summary);
    expect(summary.length).toBeGreaterThan(0);
  });
});
