import { describe, expect, it } from "vitest";
import { PERSONAS } from "./personas";
import { buildChatMessages, buildSystemPrompt, formatHeardAt } from "./prompt";

const yuta = PERSONAS[0]!;
const makoto = PERSONAS[1]!;

describe("buildSystemPrompt", () => {
  const now = new Date(2026, 10, 4);

  it("includes persona, taught knowledge and memories", () => {
    const prompt = buildSystemPrompt({
      profile: yuta,
      relationship: null,
      memories: [{ id: "1", type: "user_fact", category: "background", characterId: "yuta", content: "元小学校の先生", keywords: [], source: "user_message", isConfirmed: true, importance: 0.8, createdAt: now }],
      knowledge: [{ topic: "肉じゃが", content: "煮ている途中に触りすぎない", status: "organized" }],
      recentEvents: [],
      now,
      previousInteractionAt: null,
    });
    expect(prompt).toContain("ユウタ");
    expect(prompt).toContain("【肉じゃが】煮ている途中に触りすぎない（料理ノートに整理済み）");
    expect(prompt).toContain("元小学校の先生");
    expect(prompt).toContain("罪悪感を利用しない");
    expect(prompt).toContain("今回が初めての会話です");
  });

  it("annotates memories with when they were heard", () => {
    const prompt = buildSystemPrompt({
      profile: yuta,
      relationship: null,
      memories: [{ id: "1", type: "user_fact", category: "background", characterId: "yuta", content: "来週京都へ旅行", keywords: [], source: "user_message", isConfirmed: true, importance: 0.6, createdAt: new Date(2026, 9, 2) }],
      knowledge: [],
      recentEvents: [],
      now,
      previousInteractionAt: null,
    });
    expect(prompt).toContain("来週京都へ旅行（10月2日に聞いた）");
    expect(prompt).toContain("今も同じとは限らない");
  });

  it("includes the portrait and past session episodes", () => {
    const prompt = buildSystemPrompt({
      profile: yuta,
      relationship: null,
      portrait: "家庭菜園が好きな元小学校教師。",
      episodes: [{ title: "肉じゃがのコツ", content: "煮崩れしないコツを教わった", date: new Date(2026, 10, 1) }],
      memories: [],
      knowledge: [],
      recentEvents: [],
      now,
      previousInteractionAt: null,
    });
    expect(prompt).toContain("# ユーザーの人物像");
    expect(prompt).toContain("家庭菜園が好きな元小学校教師。");
    expect(prompt).toContain("# これまでの会話のあらまし");
    expect(prompt).toContain("- 11月1日【肉じゃがのコツ】煮崩れしないコツを教わった");
  });

  it("offers past-due plans as follow-up topics", () => {
    const prompt = buildSystemPrompt({
      profile: yuta,
      relationship: null,
      memories: [],
      dueThreads: [{ id: "t", type: "open_thread", category: "future_topic", characterId: "yuta", content: "京都へ旅行する予定", keywords: [], source: "user_message", isConfirmed: true, importance: 0.7, createdAt: new Date(2026, 9, 20), eventAt: new Date(2026, 10, 1) }],
      knowledge: [],
      recentEvents: [],
      now,
      previousInteractionAt: null,
    });
    expect(prompt).toContain("# 予定の日が過ぎた話題");
    expect(prompt).toContain("京都へ旅行する予定（予定日: 11月1日）");
  });

  it("mentions the gap since the last conversation", () => {
    const prompt = buildSystemPrompt({ profile: yuta, relationship: null, memories: [], knowledge: [], recentEvents: [], now, previousInteractionAt: new Date(2026, 10, 1) });
    expect(prompt).toContain("前回の会話から3日たっています");
  });

  it("produces different prompts for different characters", () => {
    const args = { relationship: null, memories: [], knowledge: [], recentEvents: [], now, previousInteractionAt: null };
    const a = buildSystemPrompt({ profile: yuta, ...args });
    const b = buildSystemPrompt({ profile: makoto, ...args });
    expect(a).not.toEqual(b);
    expect(b).toContain("誠");
    expect(b).not.toContain("料理ノート");
  });

  it("labels fictional events", () => {
    const prompt = buildSystemPrompt({
      profile: yuta,
      relationship: null,
      memories: [],
      knowledge: [],
      recentEvents: [{ title: "頭の中でレシピを試した", occurredAt: now, isFictional: true }],
      now,
      previousInteractionAt: null,
    });
    expect(prompt).toContain("（物語の中の出来事）");
  });
});

describe("formatHeardAt", () => {
  it("omits the year within the same year and shows it otherwise", () => {
    const now = new Date(2026, 10, 4);
    expect(formatHeardAt(new Date(2026, 0, 5), now)).toBe("1月5日に聞いた");
    expect(formatHeardAt(new Date(2025, 11, 31), now)).toBe("2025年12月31日に聞いた");
  });
});

describe("buildChatMessages", () => {
  it("orders system, history, then current message", () => {
    const msgs = buildChatMessages("SYS", [{ role: "user", content: "a" }, { role: "assistant", content: "b" }], "c");
    expect(msgs.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(msgs.at(-1)?.content).toBe("c");
  });
});
