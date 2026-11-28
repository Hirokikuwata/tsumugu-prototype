import { describe, expect, it } from "vitest";
import { demoExtract, looksLikeTeaching } from "./demo";
import { shouldExtract } from "./memory/policy";

describe("demoExtract", () => {
  it("detects taught knowledge and next topics", () => {
    const r = demoExtract(["肉じゃがは煮崩れしないように触りすぎない方がいいんだよ。今度は味噌汁の作り方を教えてあげる。"]);
    expect(r.knowledge).toHaveLength(1);
    expect(r.knowledge[0]?.topic).toBe("肉じゃが");
    expect(r.nextTopics).toHaveLength(1);
  });

  it("detects hobbies", () => {
    const r = demoExtract(["趣味は家庭菜園です。"]);
    expect(r.memories[0]?.category).toBe("hobby");
  });
});

describe("shouldExtract", () => {
  it("extracts immediately when the user teaches something", () => {
    expect(looksLikeTeaching("出汁は沸騰させないのがコツだよ")).toBe(true);
    expect(shouldExtract("出汁は沸騰させないのがコツだよ", 1)).toBe(true);
  });

  it("waits for more turns on short small talk", () => {
    expect(shouldExtract("こんにちは", 1)).toBe(false);
    expect(shouldExtract("こんにちは", 3)).toBe(true);
  });
});
