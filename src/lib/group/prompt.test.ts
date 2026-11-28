import { describe, expect, it } from "vitest";
import { buildGroupMessages, buildGroupSection, stripSpeakerLabel } from "./prompt";

const members = [
  { id: "yuta", name: "ユウタ" },
  { id: "makoto", name: "誠さん" },
];

describe("buildGroupMessages", () => {
  it("shows the speaker's own lines as assistant and labels everyone else", () => {
    const messages = buildGroupMessages({
      systemPrompt: "sys",
      speakerId: "yuta",
      members,
      history: [
        { speakerId: null, content: "こんにちは" },
        { speakerId: "makoto", content: "おう" },
        { speakerId: "yuta", content: "どうも" },
      ],
    });
    expect(messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "ユーザー：こんにちは\n誠さん：おう" },
      { role: "assistant", content: "どうも" },
      { role: "user", content: "（次はユウタの番です。ユウタのセリフだけを返してください。ユーザーの経歴や体験を自分のものとして話さないこと）" },
    ]);
  });
});

describe("buildGroupSection", () => {
  it("names the others and includes this combination's memories", () => {
    const section = buildGroupSection({
      speaker: members[0]!,
      others: [members[1]!],
      groupMemories: [
        { id: "g1", type: "user_fact", category: "hobby", characterId: "makoto+yuta", content: "趣味は釣り", keywords: [], source: "user_message", isConfirmed: true, importance: 0.6, createdAt: new Date(2026, 10, 1) },
      ],
      now: new Date(2026, 10, 23),
      answeringUser: true,
    });
    expect(section).toContain("誠さん");
    expect(section).toContain("趣味は釣り");
    expect(section).toContain("ユーザー本人についての情報");
    expect(section).toContain("ユーザーの発言に、まず答える");
  });
});

describe("stripSpeakerLabel", () => {
  it("removes a leading name label", () => {
    expect(stripSpeakerLabel("ユウタ：そうですね", "ユウタ")).toBe("そうですね");
    expect(stripSpeakerLabel("【誠さん】: いいね", "誠さん")).toBe("いいね");
    expect(stripSpeakerLabel("ユウタはね", "ユウタ")).toBe("ユウタはね");
  });
});
