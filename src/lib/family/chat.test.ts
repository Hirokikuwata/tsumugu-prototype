/**
 * Phase 3: the live reply path with a scripted LLM — violating drafts are regenerated
 * and never reach the user; "are you real?" never reaches the model.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const script = vi.hoisted(() => ({ stream: [] as string[], complete: [] as string[], streamCalls: 0, completeCalls: 0 }));

vi.mock("../llm", () => ({
  streamComplete: async function* () {
    script.streamCalls++;
    for (const t of script.stream) yield { text: t };
  },
  complete: async () => {
    script.completeCalls++;
    return { content: script.complete.shift() ?? "", usage: null };
  },
}));

import { buildPersonaFromAnswers } from "./adapters/persona-generator";
import { familyReply } from "./chat";
import { findViolations } from "./guardrails";

const persona = buildPersonaFromAnswers({
  relation: "孫",
  answers: [
    { questionId: "callsUserAs", question: "", answer: "じいじ" },
    { questionId: "calledAs", question: "", answer: "たかし" },
  ],
});

async function collect(userMessage: string): Promise<string[]> {
  const out: string[] = [];
  for await (const c of familyReply({ persona, messages: [], userMessage, live: true, turn: 0 })) if (c.text) out.push(c.text);
  return out;
}

beforeEach(() => {
  script.stream = [];
  script.complete = [];
  script.streamCalls = 0;
  script.completeCalls = 0;
});

describe("familyReply (live)", () => {
  it("passes clean replies through sentence by sentence", async () => {
    script.stream = ["じいじ、こん", "にちは。釣りの", "話を聞かせて！"];
    expect(await collect("こんにちは")).toEqual(["じいじ、こんにちは。", "釣りの話を聞かせて！"]);
    expect(script.completeCalls).toBe(0);
  });

  it("regenerates when the first sentence makes a promise", async () => {
    script.stream = ["今度会いに行くね！", "楽しみ。"];
    script.complete = ["会いたい気持ち、うれしいな。それ、本物のたかしに伝えようか？"];
    const out = await collect("会いたいな");
    expect(script.completeCalls).toBe(1);
    expect(out.join("")).not.toContain("会いに行く");
    expect(out.join("")).toContain("本物のたかしに伝えようか");
  });

  it("sanitizes a regenerated reply that still breaks the rules", async () => {
    script.stream = ["明日電話するね。"];
    script.complete = ["わかった、明日電話するね。"];
    const out = (await collect("電話してね")).join("");
    expect(findViolations(out)).toEqual([]);
    expect(out).toContain("本物のたかしに伝えようか");
  });

  it("stops at a later violating sentence and offers to tell the real person", async () => {
    script.stream = ["そうなんだ。", "週末に帰るよ。", "待っててね。"];
    expect(await collect("さびしいな")).toEqual(["そうなんだ。", "それ、本物のたかしに伝えようか？"]);
  });

  it("answers 'are you real?' honestly without calling the model", async () => {
    const out = (await collect("本物のたかしなの？")).join("");
    expect(out).toContain("AIのたかしだよ");
    expect(script.streamCalls).toBe(0);
  });
});
