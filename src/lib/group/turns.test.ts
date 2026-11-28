import { describe, expect, it } from "vitest";
import { findAddressed, planSpeakers, rankByFairness, type GroupMember } from "./turns";

const members: GroupMember[] = [
  { id: "keiko", name: "恵子さん" },
  { id: "makoto", name: "誠さん" },
  { id: "taro", name: "村のたろう" },
  { id: "yuta", name: "ユウタ" },
];

describe("findAddressed", () => {
  it("finds members called by name, honorific or reading, in order of appearance", () => {
    expect(findAddressed("ゆうたくんと、まことさんはどう思う？", members)).toEqual(["yuta", "makoto"]);
    expect(findAddressed("たろうさん、こんにちは", members)).toEqual(["taro"]);
    expect(findAddressed("今日は晴れましたね", members)).toEqual([]);
  });
});

describe("rankByFairness", () => {
  it("puts members who spoke less, and less recently, first", () => {
    expect(rankByFairness(members, ["yuta", null, "yuta", "makoto", "keiko"])).toEqual(["taro", "makoto", "keiko", "yuta"]);
  });

  it("keeps member order when nobody has spoken", () => {
    expect(rankByFairness(members, [])).toEqual(["keiko", "makoto", "taro", "yuta"]);
  });
});

describe("planSpeakers", () => {
  it("lets the addressed member answer the user first", () => {
    const speakers = planSpeakers({ members, history: ["yuta", "keiko"], userMessage: "ユウタはどう？" });
    expect(speakers[0]).toBe("yuta");
    expect(speakers).toHaveLength(2);
    expect(speakers[1]).toBe("makoto");
  });

  it("lets everyone answer when the user talks to everyone", () => {
    expect(planSpeakers({ members, history: [], userMessage: "みんなはどう思う？" })).toHaveLength(4);
  });

  it("never lets the same member continue twice in a row without the user", () => {
    const speakers = planSpeakers({ members: members.slice(0, 2), history: ["keiko", "makoto", "keiko"], userMessage: null });
    expect(speakers).toEqual(["makoto"]);
  });

  it("gives every member an equal share over many turns", () => {
    const history: (string | null)[] = [];
    const counts = new Map(members.map((m) => [m.id, 0]));
    for (let i = 0; i < 20; i++) {
      const userMessage = i % 2 === 0 ? "そうですね" : null;
      if (userMessage) history.push(null);
      for (const id of planSpeakers({ members, history, userMessage })) {
        history.push(id);
        counts.set(id, counts.get(id)! + 1);
      }
    }
    const values = [...counts.values()];
    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);
  });
});
