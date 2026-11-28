import { describe, expect, it } from "vitest";
import type { MemoryRecord } from "../types";
import { keywordRetriever, selectExistingForExtraction } from "./retrieve";

const base = (over: Partial<MemoryRecord>): MemoryRecord => ({
  id: Math.random().toString(36),
  type: "user_fact",
  category: "hobby",
  characterId: "yuta",
  content: "",
  keywords: [],
  source: "user_message",
  isConfirmed: true,
  importance: 0.5,
  createdAt: new Date("2026-11-01"),
  ...over,
});

describe("keywordRetriever", () => {
  const now = new Date("2026-11-04");

  it("ranks keyword-relevant memories first", () => {
    const garden = base({ content: "趣味は家庭菜園", keywords: ["家庭菜園"] });
    const baseball = base({ content: "巨人ファン", keywords: ["野球"] });
    const result = keywordRetriever.retrieve("家庭菜園でトマトを育てています", [baseball, garden], 2, now);
    expect(result[0]).toBe(garden);
  });

  it("never returns unconfirmed AI inferences", () => {
    const inferred = base({ content: "一人暮らしかもしれない", source: "ai_inference", isConfirmed: false, importance: 1 });
    const result = keywordRetriever.retrieve("一人暮らし", [inferred], 5, now);
    expect(result).toHaveLength(0);
  });

  it("never returns invalidated memories", () => {
    const old = base({ content: "猫を飼っている", keywords: ["猫"], invalidatedAt: new Date("2026-10-20"), invalidReason: "superseded" });
    expect(keywordRetriever.retrieve("猫", [old], 5, now)).toHaveLength(0);
  });

  it("respects the limit", () => {
    const many = Array.from({ length: 10 }, (_, i) => base({ content: `記憶${i}` }));
    expect(keywordRetriever.retrieve("記憶", many, 3, now)).toHaveLength(3);
  });
});

describe("keywordRetriever query expansion", () => {
  const now = new Date("2026-11-04");

  it("uses recent turns when the current message is a short reply", () => {
    const garden = base({ content: "趣味は家庭菜園", keywords: ["家庭菜園"], importance: 0.4 });
    const name = base({ content: "名前は佐藤", importance: 0.9 });
    const query = { primary: "そうなんだ", context: ["家庭菜園のトマトが赤くなってきました"] };
    expect(keywordRetriever.retrieve(query, [name, garden], 1, now)[0]).toBe(garden);
    // Without context, importance decides.
    expect(keywordRetriever.retrieve("そうなんだ", [name, garden], 1, now)[0]).toBe(name);
  });

  it("prefers matches in the current message over matches only in context", () => {
    const baseball = base({ content: "巨人ファン", keywords: ["野球"] });
    const garden = base({ content: "趣味は家庭菜園", keywords: ["家庭菜園"] });
    const query = { primary: "昨日は野球を見ました", context: ["家庭菜園の話の続き"] };
    expect(keywordRetriever.retrieve(query, [garden, baseball], 1, now)[0]).toBe(baseball);
  });
});

describe("keywordRetriever diversity (MMR)", () => {
  const now = new Date("2026-11-04");

  it("does not fill the context with near-duplicates", () => {
    const dupA = base({ content: "家庭菜園でトマトを育てている", keywords: ["家庭菜園"], importance: 0.8 });
    const dupB = base({ content: "家庭菜園でトマトを育てていた", keywords: ["家庭菜園"], importance: 0.8 });
    const other = base({ content: "家庭菜園の師匠は近所の田中さん", keywords: ["家庭菜園"], importance: 0.6 });
    const result = keywordRetriever.retrieve("家庭菜園", [dupA, dupB, other], 2, now);
    expect(result).toContain(other);
  });
});

describe("selectExistingForExtraction", () => {
  it("puts memories related to the transcript first", () => {
    const memories = [
      { content: "巨人ファン", keywords: ["野球"], importance: 0.9 },
      { content: "趣味は家庭菜園", keywords: ["家庭菜園"], importance: 0.3 },
    ];
    expect(selectExistingForExtraction("家庭菜園でナスを植えた", memories, 1).map((m) => m.content)).toEqual(["趣味は家庭菜園"]);
  });

  it("falls back to importance when nothing is related", () => {
    const memories = [
      { content: "趣味は家庭菜園", keywords: [], importance: 0.3 },
      { content: "名前は佐藤", keywords: [], importance: 0.9 },
    ];
    expect(selectExistingForExtraction("こんにちは", memories, 1).map((m) => m.content)).toEqual(["名前は佐藤"]);
  });
});
