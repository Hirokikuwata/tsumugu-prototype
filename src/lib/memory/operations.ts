/**
 * Write-path planning (Mem0-style ADD / UPDATE / INVALIDATE / NOOP, with Zep-style
 * non-lossy invalidation). Pure so it can be tested and evaluated without the DB.
 */
import type { InvalidReason, MemoryRecord } from "../types";
import type { ExtractedMemory, ExtractionResult } from "./extraction";
import { normalizeForCompare, similarity } from "./terms";

const DUPLICATE_THRESHOLD = 0.75;

/** A stored memory that has not been invalidated (confirmed or not). */
export type CurrentMemory = Pick<MemoryRecord, "id" | "type" | "content" | "source" | "isConfirmed">;

interface PlannedCreate {
  memory: ExtractedMemory;
  eventAt: Date | null;
  /** Existing memory to invalidate as "superseded" once this one is created. */
  replacesId: string | null;
}

interface PlannedInvalidation {
  id: string;
  reason: Exclude<InvalidReason, "superseded">;
}

interface MemoryWritePlan {
  creates: PlannedCreate[];
  invalidations: PlannedInvalidation[];
  /** Unconfirmed inferences that were inferred again (evidence +1). */
  reinforcedIds: string[];
}

export function isDuplicate(content: string, existing: readonly string[]): boolean {
  return existing.some((e) => similarity(content, e) >= DUPLICATE_THRESHOLD);
}

/** Parse "YYYY-MM-DD" as a local date; returns null for invalid dates. */
export function parseEventDate(value: string | undefined): Date | null {
  if (!value) return null;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return null;
  const date = new Date(y, m - 1, d);
  return date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

/**
 * Whether an extraction may change `target`. User-edited memories and taught knowledge
 * (which backs the notebook) are never changed by the LLM, and inferences may only
 * replace other unconfirmed inferences.
 */
function canModify(target: CurrentMemory, by: ExtractedMemory["source"]): boolean {
  if (target.source === "user_edit" || target.type === "knowledge_taught") return false;
  return by === "user_message" || !target.isConfirmed;
}

export function planMemoryWrites(args: {
  memories: ExtractedMemory[];
  invalidated: ExtractionResult["invalidated"];
  /** Prompt ref ("m1") -> memory id. */
  refs: ReadonlyMap<string, string>;
  current: CurrentMemory[];
}): MemoryWritePlan {
  const byId = new Map(args.current.map((m) => [m.id, m]));
  const resolve = (ref: string | undefined): CurrentMemory | undefined => {
    const id = ref ? args.refs.get(ref) : undefined;
    return id ? byId.get(id) : undefined;
  };

  const plan: MemoryWritePlan = { creates: [], invalidations: [], reinforcedIds: [] };
  const retiring = new Set<string>();
  const planned: string[] = [];

  for (const memory of args.memories) {
    const target = resolve(memory.replaces);
    const replacesId = target && !retiring.has(target.id) && canModify(target, memory.source) ? target.id : null;

    // NOOP: the "update" restates the same thing.
    if (target && normalizeForCompare(target.content) === normalizeForCompare(memory.content)) continue;

    // Compare against everything that stays valid (the replaced memory is about to retire).
    const others = args.current.filter((m) => m.id !== replacesId && !retiring.has(m.id));
    const duplicate = others.find((m) => similarity(memory.content, m.content) >= DUPLICATE_THRESHOLD);
    if (duplicate || isDuplicate(memory.content, planned)) {
      if (
        duplicate &&
        memory.source === "ai_inference" &&
        duplicate.source === "ai_inference" &&
        !duplicate.isConfirmed &&
        !plan.reinforcedIds.includes(duplicate.id)
      ) {
        plan.reinforcedIds.push(duplicate.id);
      }
      continue;
    }

    plan.creates.push({ memory, eventAt: parseEventDate(memory.eventAt), replacesId });
    planned.push(memory.content);
    if (replacesId) retiring.add(replacesId);
  }

  for (const inv of args.invalidated) {
    const target = resolve(inv.ref);
    if (!target || retiring.has(target.id) || !canModify(target, "user_message")) continue;
    retiring.add(target.id);
    plan.invalidations.push({ id: target.id, reason: inv.reason });
  }

  return plan;
}
