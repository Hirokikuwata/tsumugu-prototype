import { describe, expect, it } from "vitest";
import { extractTerms, similarity } from "./terms";

describe("extractTerms", () => {
  it("splits kanji/katakana runs into bigrams and ignores hiragana", () => {
    const terms = extractTerms("肉じゃがは触りすぎない");
    expect(terms.has("肉")).toBe(true);
    expect(terms.has("触")).toBe(true);
    expect([...terms].some((t) => /^[぀-ゟ]+$/.test(t))).toBe(false);
  });

  it("keeps latin words and normalises width", () => {
    expect(extractTerms("ＢＢＱ party").has("bbq")).toBe(true);
  });
});

describe("similarity", () => {
  it("is 1 for identical text and low for unrelated text", () => {
    expect(similarity("味噌汁は沸騰させない", "味噌汁は沸騰させない")).toBe(1);
    expect(similarity("味噌汁は沸騰させない", "野球観戦が趣味")).toBeLessThan(0.2);
  });
});
