/**
 * S5 voice interview: answers stay verbatim, skips work by keyword, required
 * questions cannot be skipped, and the model adds at most one follow-up.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const script = vi.hoisted(() => ({ complete: [] as (string | Error)[], calls: 0 }));

vi.mock("../llm", () => ({
  complete: async () => {
    script.calls++;
    const next = script.complete.shift() ?? "";
    if (next instanceof Error) throw next;
    return { content: next, usage: null };
  },
}));

import { INTERVIEW_CLOSING, INTERVIEW_OPENING, INTERVIEW_QUESTIONS } from "@/config/family/interview";
import { interviewTurn, isSkipUtterance, nextField } from "./interviewer";

beforeEach(() => {
  script.complete = [];
  script.calls = 0;
});

describe("isSkipUtterance", () => {
  it("detects short skip phrases only", () => {
    expect(isSkipUtterance("飛ばして")).toBe(true);
    expect(isSkipUtterance("それは答えたくないです。")).toBe(true);
    expect(isSkipUtterance("パス")).toBe(true);
    expect(isSkipUtterance("じいじと一緒にパスタを作って、ボールのパスの練習もしました")).toBe(false);
    expect(isSkipUtterance("たかし")).toBe(false);
    expect(isSkipUtterance("")).toBe(false);
  });
});

describe("interviewTurn (mock, no API key)", () => {
  it("greets, then walks every question in order without calling the model", async () => {
    let t = await interviewTurn({ answers: [], skipped: [], live: false });
    expect(t.say.startsWith(INTERVIEW_OPENING)).toBe(true);
    expect(t.field).toBe("callsUserAs");

    for (const q of INTERVIEW_QUESTIONS) {
      expect(t.field).toBe(q.id);
      t = await interviewTurn({ answers: t.answers, skipped: t.skipped, field: q.id, utterance: `${q.id}の答え`, live: false });
      expect(t.followUp).toBe(false);
    }
    expect(t.done).toBe(true);
    expect(t.field).toBeNull();
    expect(t.say.endsWith(INTERVIEW_CLOSING)).toBe(true);
    expect(t.answers).toHaveLength(INTERVIEW_QUESTIONS.length);
    expect(t.answers.find((a) => a.questionId === "learning")?.answer).toBe("learningの答え");
    expect(script.calls).toBe(0);
  });

  it("will not skip the required name questions", async () => {
    const t = await interviewTurn({ answers: [], skipped: [], field: "calledAs", utterance: "飛ばして", live: false });
    expect(t.field).toBe("calledAs");
    expect(t.skipped).toEqual([]);
    expect(t.say).toContain("呼び方");
  });

  it("skips optional questions by voice or button and does not ask them again", async () => {
    const base = [
      { questionId: "callsUserAs", answer: "じいじ" },
      { questionId: "calledAs", answer: "たかし" },
    ];
    let t = await interviewTurn({ answers: base, skipped: [], field: "speechStyle", utterance: "答えたくない", live: false });
    expect(t.skipped).toEqual(["speechStyle"]);
    expect(t.field).toBe("sharedMemories");
    t = await interviewTurn({ answers: t.answers, skipped: t.skipped, field: "sharedMemories", skip: true, live: false });
    expect(t.skipped).toEqual(["speechStyle", "sharedMemories"]);
    expect(t.field).toBe("learning");
    expect(nextField(t.answers, t.skipped)).toBe("learning");
  });

  it("resumes at the first open question", async () => {
    const t = await interviewTurn({ answers: [{ questionId: "callsUserAs", answer: "ばあば" }], skipped: [], live: false });
    expect(t.field).toBe("calledAs");
    expect(t.say).toContain("続きから");
  });
});

describe("interviewTurn (live)", () => {
  /** Answers for every question before `field`, as in a normal run. */
  const before = (field: string) =>
    INTERVIEW_QUESTIONS.slice(0, INTERVIEW_QUESTIONS.findIndex((q) => q.id === field)).map((q) => ({ questionId: q.id, answer: `${q.id}の答え` }));

  it("asks one follow-up, appends the reply verbatim, then moves on", async () => {
    script.complete = [
      JSON.stringify({ ack: "釣りの思い出なんですね。", followUp: "どこへ釣りに行きましたか？" }),
      JSON.stringify({ ack: "ありがとうございます。", followUp: "何が釣れましたか？" }),
    ];
    let t = await interviewTurn({ answers: before("sharedMemories"), skipped: [], field: "sharedMemories", utterance: "釣り", live: true });
    expect(t.followUp).toBe(true);
    expect(t.field).toBe("sharedMemories");
    expect(t.say).toBe("釣りの思い出なんですね。どこへ釣りに行きましたか？");

    t = await interviewTurn({ answers: t.answers, skipped: [], field: "sharedMemories", utterance: "近所の川です", followUpUsed: true, live: true });
    expect(t.followUp).toBe(false);
    expect(t.field).toBe("learning");
    expect(t.answers.find((a) => a.questionId === "sharedMemories")?.answer).toBe("釣り\n近所の川です");
    expect(t.say).not.toContain("何が釣れましたか");
  });

  it("never follows up on questions without followUp (e.g. NG topics)", async () => {
    script.complete = [JSON.stringify({ ack: "わかりました。", followUp: "なぜですか？" })];
    const t = await interviewTurn({ answers: before("ngTopics"), skipped: [], field: "ngTopics", utterance: "仕事の話", live: true });
    expect(t.followUp).toBe(false);
    expect(t.field).toBe("messageForUser");
  });

  it("falls back to fixed lines when the model fails or returns bad JSON", async () => {
    script.complete = [new Error("timeout"), "not json"];
    let t = await interviewTurn({ answers: before("learning"), skipped: [], field: "learning", utterance: "将棋", live: true });
    expect(t.followUp).toBe(false);
    expect(t.field).toBe("recentNews");
    t = await interviewTurn({ answers: t.answers, skipped: [], field: "recentNews", utterance: "大学で建築を勉強しています", live: true });
    expect(t.field).toBe("ngTopics");
    expect(t.answers.find((a) => a.questionId === "learning")?.answer).toBe("将棋");
  });

  it("keeps the main answer when only the follow-up is skipped", async () => {
    const answers = [...before("learning"), { questionId: "learning", answer: "将棋" }];
    const t = await interviewTurn({ answers, skipped: [], field: "learning", utterance: "パス", followUpUsed: true, live: true });
    expect(t.answers.find((a) => a.questionId === "learning")?.answer).toBe("将棋");
    expect(t.skipped).toEqual([]);
    expect(t.field).toBe("recentNews");
    expect(script.calls).toBe(0);
  });
});
