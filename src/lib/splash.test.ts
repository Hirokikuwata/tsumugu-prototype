import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { SPLASH_SCRIPT, SPLASH_SESSION_KEY } from "./splash";

/** Runs the inline script against a fake page and returns whether the splash shows. */
function run(search: string, seen: boolean, opts: { storageFails?: boolean } = {}) {
  const store = new Map<string, string>(seen ? [[SPLASH_SESSION_KEY, "1"]] : []);
  const attrs = new Map<string, string>();
  const sessionStorage = {
    getItem: (k: string) => {
      if (opts.storageFails) throw new Error("blocked");
      return store.get(k) ?? null;
    },
    setItem: (k: string, v: string) => void store.set(k, v),
  };
  runInNewContext(SPLASH_SCRIPT, {
    URLSearchParams,
    location: { search },
    sessionStorage,
    document: { documentElement: { setAttribute: (k: string, v: string) => void attrs.set(k, v) } },
  });
  return { shows: attrs.get("data-splash") !== "skip", remembered: store.has(SPLASH_SESSION_KEY) };
}

describe("splash script", () => {
  it("shows once per tab", () => {
    expect(run("", false)).toEqual({ shows: true, remembered: true });
    expect(run("", true).shows).toBe(false);
  });

  it("can be forced or skipped from the URL", () => {
    expect(run("?splash=1", true).shows).toBe(true);
    expect(run("?splash=0", false)).toEqual({ shows: false, remembered: false });
  });

  it("skips when storage is unavailable rather than showing on every page", () => {
    expect(run("", false, { storageFails: true }).shows).toBe(false);
  });
});
