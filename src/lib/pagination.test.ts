import { describe, expect, it } from "vitest";
import { completePrefixLength, isPageFinal, splitIntoPages } from "./pagination";

describe("splitIntoPages", () => {
  it("keeps short text on one page", () => {
    expect(splitIntoPages("こんにちは、先生！")).toEqual(["こんにちは、先生！"]);
  });

  it("starts a new page instead of overflowing", () => {
    const text = "なるほど、そういうコツがあるんですね！先生、教えてくださってありがとうございます。料理ノートに書き留めておきますね。";
    const pages = splitIntoPages(text, 34);
    expect(pages).toEqual(["なるほど、そういうコツがあるんですね！", "先生、教えてくださってありがとうございます。", "料理ノートに書き留めておきますね。"]);
  });

  it("keeps a single long sentence on its own page", () => {
    const long = "あ".repeat(50) + "。";
    expect(splitIntoPages(`はい。${long}`, 34)).toEqual(["はい。", long]);
  });

  it("does not change closed pages while text streams in", () => {
    const full = "先生、こんにちは！前に教えてもらった肉じゃがのこと、料理ノートにまとめてみました。ほかに気をつけることはありますか？";
    const finalPages = splitIntoPages(full, 20);
    for (let i = 1; i <= full.length; i++) {
      const partial = splitIntoPages(full.slice(0, i), 20);
      partial.slice(0, -1).forEach((p, idx) => expect(p).toBe(finalPages[idx]));
    }
  });

  it("drops newlines", () => {
    expect(splitIntoPages("はい。\nそうです。", 100)).toEqual(["はい。そうです。"]);
  });
});

describe("completePrefixLength", () => {
  it("counts up to the last sentence terminator", () => {
    expect(completePrefixLength("はい。そうで")).toBe(3);
    expect(completePrefixLength("本当！？すご")).toBe(4);
    expect(completePrefixLength("まだ途中")).toBe(0);
  });
});

describe("isPageFinal", () => {
  it("treats the last page as final only after streaming", () => {
    expect(isPageFinal(0, 2, false)).toBe(true);
    expect(isPageFinal(1, 2, false)).toBe(false);
    expect(isPageFinal(1, 2, true)).toBe(true);
  });
});
