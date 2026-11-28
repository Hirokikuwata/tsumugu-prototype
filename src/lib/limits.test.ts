import { describe, expect, it } from "vitest";
import { getDailyMessageLimit } from "./limits";

describe("getDailyMessageLimit", () => {
  it("is unlimited in local mode by default", () => {
    expect(getDailyMessageLimit(undefined, false)).toBeNull();
  });

  it("applies a default limit when shared", () => {
    expect(getDailyMessageLimit(undefined, true)).toBe(150);
  });

  it("honours the override, with 0 meaning unlimited", () => {
    expect(getDailyMessageLimit("30", true)).toBe(30);
    expect(getDailyMessageLimit("0", true)).toBeNull();
    expect(getDailyMessageLimit("abc", true)).toBe(150);
  });
});
