import { afterEach, describe, expect, it } from "vitest";
import { getDailyApiCallLimit, isApiBudgetExhausted, recordApiCall, resetApiBudgetForTest } from "./budget";
import { getLlmConfig } from "./llm";

afterEach(() => {
  delete process.env.DAILY_API_CALL_LIMIT;
  process.env.GEMINI_API_KEY = "";
  resetApiBudgetForTest();
});

describe("daily API budget", () => {
  it("has no cap unless DAILY_API_CALL_LIMIT is a positive number", () => {
    expect(getDailyApiCallLimit(undefined)).toBeNull();
    expect(getDailyApiCallLimit("0")).toBeNull();
    expect(getDailyApiCallLimit("abc")).toBeNull();
    expect(getDailyApiCallLimit("500")).toBe(500);
  });

  it("falls back to Demo Mode once the cap is used up, and recovers after 24 hours", () => {
    process.env.GEMINI_API_KEY = "g-key";
    process.env.DAILY_API_CALL_LIMIT = "2";
    const t0 = Date.now();
    recordApiCall(t0);
    expect(getLlmConfig()).not.toBeNull();
    recordApiCall(t0 + 1);
    expect(isApiBudgetExhausted(t0 + 2)).toBe(true);
    expect(getLlmConfig()).toBeNull();
    expect(isApiBudgetExhausted(t0 + 86_400_001)).toBe(false);
  });

  it("does not count calls when there is no cap", () => {
    for (let i = 0; i < 5; i++) recordApiCall();
    process.env.DAILY_API_CALL_LIMIT = "1";
    expect(isApiBudgetExhausted()).toBe(false);
  });
});
