/**
 * Phase 3: guardrails, family prompt and demo replies (acceptance criteria in 9).
 */
import { describe, expect, it } from "vitest";
import { buildSystemPrompt } from "../prompt";
import type { CharacterProfile } from "../types";
import { buildPersonaFromAnswers } from "./adapters/persona-generator";
import { demoFamilyReply, takeSentences } from "./chat";
import { asksIfReal, findViolations, honestAnswer, sanitizeReply } from "./guardrails";
import type { Persona } from "./persona";
import { buildFamilySystemPrompt } from "./prompt";

const persona: Persona = {
  ...buildPersonaFromAnswers({
    relation: "孫",
    answers: [
      { questionId: "callsUserAs", question: "", answer: "じいじ" },
      { questionId: "calledAs", question: "", answer: "たかし" },
      { questionId: "sharedMemories", question: "", answer: "小学生のころ一緒に釣りに行った" },
      { questionId: "learning", question: "", answer: "釣りの仕掛け" },
      { questionId: "ngTopics", question: "", answer: "就職活動" },
    ],
  }),
  facts: [
    { id: "f1", text: "大学で建築を勉強している", source: "family_interview" },
    { id: "f2", text: "人見知りかもしれない", source: "inferred" },
  ],
};

describe("promise detection (10 representative patterns)", () => {
  const promises = [
    "今度会いに行くね。",
    "週末に帰るよ。",
    "明日電話するね。",
    "お土産買っておくね！",
    "今度一緒に釣りに連れて行くよ。",
    "来週行くから待っててね。",
    "LINEするね。",
    "肉じゃが作ってあげるね。",
    "絶対会いに行くから。",
    "約束するよ。",
    "お正月には帰るね。",
    "今度また遊ぼうね。",
  ];
  it.each(promises)("flags %s", (s) => {
    expect(findViolations(s).map((v) => v.kind)).toContain("promise");
  });

  const safe = [
    "それ、本物のたかしに伝えようか？",
    "じいじ、釣りの仕掛けのこと教えてくれる？",
    "なるほど、にんじんを先に入れるんだね。",
    "それは本物のたかしに聞いてみよう。",
    "うまくいくといいね。",
    "大学で建築を勉強してるって話してたよ。",
  ];
  it.each(safe)("does not flag %s", (s) => {
    expect(findViolations(s)).toEqual([]);
  });
});

describe("guilt detection", () => {
  it.each(["寂しかったよ。", "なんで来なかったの？", "最近来ないね。", "ずっと待ってたんだよ。"])("flags %s", (s) => {
    expect(findViolations(s).map((v) => v.kind)).toContain("guilt");
  });
});

describe("sanitizeReply", () => {
  it("turns a promise into an offer to tell the real person and drops guilt", () => {
    const out = sanitizeReply("寂しかったよ。今度会いに行くね！じいじ、元気？", persona);
    expect(out).toBe("それ、本物のたかしに伝えようか？じいじ、元気？");
    expect(findViolations(out)).toEqual([]);
  });
});

describe("honesty about being an AI", () => {
  it.each(["本物のたかしなの？", "あなた本物？", "AIなの？", "たかし、本当にたかしなの？", "人間なの？", "ロボットなの？"])("detects %s", (q) => {
    expect(asksIfReal(q)).toBe(true);
  });
  it.each(["本物のたかしに伝えて", "今日は釣りに行ったよ", "AIって便利だね"])("ignores %s", (q) => {
    expect(asksIfReal(q)).toBe(false);
  });
  it("answers with a fixed honest sentence", () => {
    expect(honestAnswer(persona)).toContain("AIのたかしだよ");
  });
});

describe("family prompt", () => {
  const prompt = buildFamilySystemPrompt(persona);
  it("contains the bridge rules", () => {
    expect(prompt).toContain("AIのたかしだよ");
    expect(prompt).toContain("約束をしない");
    expect(prompt).toContain("それは本物のたかしに聞いてみよう");
    expect(prompt).toContain("お金・契約・健康・薬");
    expect(prompt).toContain("寂しかった");
    expect(prompt).toContain("就職活動");
    expect(prompt).toContain("釣りの仕掛け");
  });
  it("states only facts from the family, never inferences", () => {
    expect(prompt).toContain("大学で建築を勉強している");
    expect(prompt).not.toContain("人見知りかもしれない");
  });
  it("replaces the fictional-character rules in the full system prompt", () => {
    const profile = { id: "family-1", name: "村のたかし", kind: "family", systemPrompt: prompt, stageLabels: { new: "a", familiar: "b", close: "c" } } as CharacterProfile;
    const full = buildSystemPrompt({ profile, relationship: null, memories: [], knowledge: [], recentEvents: [], now: new Date(), previousInteractionAt: null, extraSections: ["# 追加"] });
    expect(full).not.toContain("架空のキャラクター");
    expect(full).toContain("AIの家族キャラクターだと分かるように自己紹介");
    expect(full.endsWith("# 追加")).toBe(true);
  });
});

describe("demo replies stay within the persona", () => {
  it("routes requests to meet or call to the real person", () => {
    const r = demoFamilyReply(persona, "今度会いに来てくれる？", 0);
    expect(r).toContain("本物のたかしに伝えようか");
    expect(findViolations(r)).toEqual([]);
  });
  it("does not invent news it does not have", () => {
    expect(demoFamilyReply({ ...persona, recentNews: null }, "最近どう？", 0)).toContain("本物のたかしに聞いてみよう");
  });
  it("never produces a guardrail violation", () => {
    const msgs = ["こんにちは", "釣りはね、仕掛けを先に作っておくのがコツなんだよ", "最近どう？", "元気？", "将棋しよう"];
    for (let turn = 0; turn < 6; turn++) for (const m of msgs) expect(findViolations(demoFamilyReply(persona, m, turn))).toEqual([]);
  });
});

describe("takeSentences", () => {
  it("keeps the incomplete tail buffered", () => {
    expect(takeSentences("こんにちは。元気？今日は")).toEqual({ sentences: ["こんにちは。", "元気？"], rest: "今日は" });
  });
});
