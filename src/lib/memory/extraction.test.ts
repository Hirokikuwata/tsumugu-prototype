import { describe, expect, it } from "vitest";
import { buildExtractionPrompt, parseExtraction, withCategory } from "./extraction";

describe("parseExtraction", () => {
  it("parses a valid payload", () => {
    const raw = JSON.stringify({
      memories: [{ type: "user_fact", category: "background", content: "元小学校の先生", keywords: ["教師"], source: "user_message", importance: 0.8 }],
      knowledge: [{ topic: "肉じゃが", content: "煮ている途中に触りすぎない", keywords: ["煮崩れ"], importance: 0.85 }],
      nextTopics: [{ title: "次は味噌汁について教えてもらう" }],
      sharedMoments: [],
      storyEvents: [],
    });
    const result = parseExtraction(raw);
    expect(result?.memories).toHaveLength(1);
    expect(result?.knowledge[0]?.topic).toBe("肉じゃが");
    expect(result?.nextTopics[0]?.title).toContain("味噌汁");
  });

  it("returns null for non-JSON output", () => {
    expect(parseExtraction("すみません、抽出できません")).toBeNull();
  });

  it("accepts JSON wrapped in a code fence", () => {
    const result = parseExtraction('```json\n{"memories":[],"knowledge":[]}\n```');
    expect(result).not.toBeNull();
  });

  it("drops invalid items but keeps valid ones", () => {
    const raw = JSON.stringify({
      memories: [
        { type: "unknown_type", content: "x", source: "user_message" },
        { type: "user_preference", content: "甘い卵焼きが好き", source: "user_message", importance: 5 },
        { type: "user_preference", content: "和食が好き", source: "user_message", importance: 0.6 },
      ],
    });
    const result = parseExtraction(raw);
    expect(result?.memories.map((m) => m.content)).toEqual(["和食が好き"]);
  });

  it("keeps inferences marked as ai_inference", () => {
    const raw = JSON.stringify({ memories: [{ type: "user_fact", content: "一人暮らしの可能性", source: "ai_inference", importance: 0.3 }] });
    expect(parseExtraction(raw)?.memories[0]?.source).toBe("ai_inference");
  });

  it("converts stray knowledge_taught memories into knowledge", () => {
    const raw = JSON.stringify({
      memories: [{ type: "knowledge_taught", content: "出汁は沸騰直前で昆布を出す", keywords: ["出汁"], source: "user_message", importance: 0.9 }],
    });
    const result = parseExtraction(raw);
    expect(result?.memories).toHaveLength(0);
    expect(result?.knowledge[0]?.topic).toBe("出汁");
  });
});

describe("parseExtraction update operations", () => {
  it("keeps replaces, eventAt and invalidated entries", () => {
    const raw = JSON.stringify({
      memories: [{ type: "user_fact", content: "飼っていた猫が10月に亡くなった", source: "user_message", replaces: "m2" }],
      invalidated: [{ ref: "m5", reason: "resolved" }],
    });
    const result = parseExtraction(raw);
    expect(result?.memories[0]?.replaces).toBe("m2");
    expect(result?.invalidated).toEqual([{ ref: "m5", reason: "resolved" }]);
  });

  it("keeps the memory but drops a malformed ref or date", () => {
    const raw = JSON.stringify({
      memories: [{ type: "user_fact", content: "京都へ旅行する予定", source: "user_message", eventAt: "来週", replaces: "abc" }],
      invalidated: [{ ref: "cuid123", reason: "resolved" }, { ref: "m1", reason: "forgot" }],
    });
    const result = parseExtraction(raw);
    expect(result?.memories[0]?.content).toBe("京都へ旅行する予定");
    expect(result?.memories[0]?.eventAt).toBeUndefined();
    expect(result?.memories[0]?.replaces).toBeUndefined();
    expect(result?.invalidated).toEqual([]);
  });
});

describe("withCategory", () => {
  it("fills a default category from the type", () => {
    const m = withCategory({ type: "open_thread", content: "旅行の話の続き", keywords: [], source: "user_message", importance: 0.5 });
    expect(m.category).toBe("future_topic");
  });
});

describe("buildExtractionPrompt", () => {
  it("includes transcript, existing memories and inference rule", () => {
    const prompt = buildExtractionPrompt({
      characterName: "ユウタ",
      knowledgeDomain: "料理",
      existingMemories: [{ ref: "m1", content: "趣味は家庭菜園", createdAt: new Date(2026, 9, 2) }],
      transcript: [{ role: "user", content: "肉じゃがは触りすぎないのがコツ" }],
      today: new Date(2026, 10, 18),
    });
    expect(prompt).toContain("ユーザー: 肉じゃがは触りすぎないのがコツ");
    expect(prompt).toContain("- [m1] 趣味は家庭菜園（10月2日に聞いた）");
    expect(prompt).toContain("replaces");
    expect(prompt).toContain("invalidated");
    expect(prompt).toContain("ai_inference");
  });

  it("includes today's date with weekday for resolving relative dates", () => {
    const prompt = buildExtractionPrompt({
      characterName: "ユウタ",
      knowledgeDomain: "料理",
      existingMemories: [],
      transcript: [{ role: "user", content: "来週京都に行くんだ" }],
      today: new Date(2026, 10, 18),
    });
    expect(prompt).toContain("2026年11月18日（水）");
    expect(prompt).toContain("絶対的な日付");
  });
});
