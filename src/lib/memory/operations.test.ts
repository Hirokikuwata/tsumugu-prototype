import { describe, expect, it } from "vitest";
import type { ExtractedMemory } from "./extraction";
import { parseEventDate, planMemoryWrites, type CurrentMemory } from "./operations";

const mem = (over: Partial<ExtractedMemory> & { content: string }): ExtractedMemory => ({
  type: "user_fact",
  category: "background",
  keywords: [],
  source: "user_message",
  importance: 0.6,
  ...over,
});

const cur = (over: Partial<CurrentMemory> & { id: string; content: string }): CurrentMemory => ({
  type: "user_fact",
  source: "user_message",
  isConfirmed: true,
  ...over,
});

describe("planMemoryWrites", () => {
  const cat = cur({ id: "cat", content: "猫を飼っている" });
  const refs = new Map([["m1", "cat"]]);

  it("adds new memories", () => {
    const plan = planMemoryWrites({ memories: [mem({ content: "趣味は家庭菜園" })], invalidated: [], refs, current: [cat] });
    expect(plan.creates.map((c) => c.memory.content)).toEqual(["趣味は家庭菜園"]);
    expect(plan.creates[0]?.replacesId).toBeNull();
  });

  it("replaces an outdated memory (update)", () => {
    const plan = planMemoryWrites({ memories: [mem({ content: "飼っていた猫が10月に亡くなった", replaces: "m1" })], invalidated: [], refs, current: [cat] });
    expect(plan.creates[0]?.replacesId).toBe("cat");
  });

  it("does not treat a similar update as a duplicate of the memory it replaces", () => {
    const plan = planMemoryWrites({ memories: [mem({ content: "猫を二匹飼っている", replaces: "m1" })], invalidated: [], refs, current: [cat] });
    expect(plan.creates).toHaveLength(1);
    expect(plan.creates[0]?.replacesId).toBe("cat");
  });

  it("skips an update that restates the same content (noop)", () => {
    const plan = planMemoryWrites({ memories: [mem({ content: "猫を飼っている。", replaces: "m1" })], invalidated: [], refs, current: [cat] });
    expect(plan.creates).toHaveLength(0);
  });

  it("skips duplicates of other current memories", () => {
    const plan = planMemoryWrites({ memories: [mem({ content: "猫を飼っている" })], invalidated: [], refs, current: [cat] });
    expect(plan.creates).toHaveLength(0);
  });

  it("never modifies user-edited memories", () => {
    const edited = cur({ id: "cat", content: "猫を飼っている", source: "user_edit" });
    const plan = planMemoryWrites({
      memories: [mem({ content: "飼っていた猫が10月に亡くなった", replaces: "m1" })],
      invalidated: [{ ref: "m1", reason: "contradicted" }],
      refs,
      current: [edited],
    });
    expect(plan.creates[0]?.replacesId).toBeNull();
    expect(plan.invalidations).toEqual([]);
  });

  it("never modifies taught knowledge", () => {
    const taught = cur({ id: "cat", content: "煮物は一度冷ますと味がしみる", type: "knowledge_taught" });
    const plan = planMemoryWrites({ memories: [], invalidated: [{ ref: "m1", reason: "contradicted" }], refs, current: [taught] });
    expect(plan.invalidations).toEqual([]);
  });

  it("does not let an inference replace a confirmed fact", () => {
    const plan = planMemoryWrites({
      memories: [mem({ content: "猫を手放した可能性がある", source: "ai_inference", replaces: "m1" })],
      invalidated: [],
      refs,
      current: [cat],
    });
    expect(plan.creates[0]?.replacesId).toBeNull();
  });

  it("invalidates contradicted or resolved memories", () => {
    const trip = cur({ id: "trip", content: "11月10日ごろ京都へ旅行する予定", type: "open_thread" });
    const plan = planMemoryWrites({
      memories: [],
      invalidated: [{ ref: "m2", reason: "resolved" }, { ref: "m9", reason: "resolved" }],
      refs: new Map([["m2", "trip"]]),
      current: [trip],
    });
    expect(plan.invalidations).toEqual([{ id: "trip", reason: "resolved" }]);
  });

  it("does not invalidate a memory twice", () => {
    const plan = planMemoryWrites({
      memories: [mem({ content: "飼っていた猫が10月に亡くなった", replaces: "m1" })],
      invalidated: [{ ref: "m1", reason: "contradicted" }],
      refs,
      current: [cat],
    });
    expect(plan.creates[0]?.replacesId).toBe("cat");
    expect(plan.invalidations).toEqual([]);
  });

  it("reinforces a repeated inference instead of duplicating it", () => {
    const guess = cur({ id: "g", content: "一人暮らしかもしれない", source: "ai_inference", isConfirmed: false });
    const plan = planMemoryWrites({ memories: [mem({ content: "一人暮らしかもしれない", source: "ai_inference" })], invalidated: [], refs, current: [guess] });
    expect(plan.creates).toHaveLength(0);
    expect(plan.reinforcedIds).toEqual(["g"]);
  });

  it("parses eventAt into a date", () => {
    const plan = planMemoryWrites({ memories: [mem({ content: "京都へ旅行する予定", eventAt: "2026-11-25" })], invalidated: [], refs, current: [] });
    expect(plan.creates[0]?.eventAt).toEqual(new Date(2026, 10, 25));
  });
});

describe("parseEventDate", () => {
  it("rejects impossible dates", () => {
    expect(parseEventDate("2026-02-30")).toBeNull();
    expect(parseEventDate(undefined)).toBeNull();
  });
});
