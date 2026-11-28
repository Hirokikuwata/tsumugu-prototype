import { describe, expect, it } from "vitest";
import { findAccessCode, isGuestLabel, newGuestLabel, parseAccessCodes, signSession, userIdForLabel, verifySession } from "./session";

const SECRET = "x".repeat(40);
const CODES = parseAccessCodes("たろう=tsumugu-aaaa1111, はなこ = tsumugu-bbbb2222, bad=short, noequals");

describe("parseAccessCodes", () => {
  it("parses label=code pairs and skips invalid or short codes", () => {
    expect(CODES).toEqual([
      { label: "たろう", code: "tsumugu-aaaa1111" },
      { label: "はなこ", code: "tsumugu-bbbb2222" },
    ]);
    expect(parseAccessCodes(undefined)).toEqual([]);
  });
});

describe("findAccessCode", () => {
  it("matches the exact code only", () => {
    expect(findAccessCode(" tsumugu-bbbb2222 ", CODES)?.label).toBe("はなこ");
    expect(findAccessCode("tsumugu-bbbb222", CODES)).toBeNull();
  });
});

describe("session cookie", () => {
  it("round-trips a signed label", async () => {
    const cookie = await signSession("たろう", SECRET);
    expect(await verifySession(cookie, SECRET, CODES)).toBe("たろう");
  });

  it("rejects tampering and wrong secrets", async () => {
    const cookie = await signSession("たろう", SECRET);
    const forged = `${(await signSession("はなこ", SECRET)).split(".")[0]}.${cookie.split(".")[1]}`;
    expect(await verifySession(forged, SECRET, CODES)).toBeNull();
    expect(await verifySession(cookie, "y".repeat(40), CODES)).toBeNull();
    expect(await verifySession("garbage", SECRET, CODES)).toBeNull();
    expect(await verifySession(undefined, SECRET, CODES)).toBeNull();
  });

  it("is revoked when the code is removed", async () => {
    const cookie = await signSession("たろう", SECRET);
    expect(await verifySession(cookie, SECRET, CODES.filter((c) => c.label !== "たろう"))).toBeNull();
  });
});

describe("userIdForLabel", () => {
  it("is stable and distinct per person", async () => {
    expect(await userIdForLabel("たろう")).toBe(await userIdForLabel("たろう"));
    expect(await userIdForLabel("たろう")).not.toBe(await userIdForLabel("はなこ"));
    expect(await userIdForLabel("たろう")).toMatch(/^user-[0-9a-f]{20}$/);
  });
});

describe("guest sessions", () => {
  it("accepts a signed guest label only when guest mode allows it", async () => {
    const label = newGuestLabel();
    expect(isGuestLabel(label)).toBe(true);
    const cookie = await signSession(label, SECRET);
    expect(await verifySession(cookie, SECRET, CODES, true)).toBe(label);
    expect(await verifySession(cookie, SECRET, CODES, false)).toBeNull();
  });

  it("gives every guest a different user", async () => {
    const [a, b] = [newGuestLabel(), newGuestLabel()];
    expect(a).not.toBe(b);
    expect(await userIdForLabel(a)).not.toBe(await userIdForLabel(b));
  });

  it("cannot pass an invite-code label off as a guest or forge one", async () => {
    expect(isGuestLabel("たろう")).toBe(false);
    const forged = await signSession(newGuestLabel(), "y".repeat(40));
    expect(await verifySession(forged, SECRET, CODES, true)).toBeNull();
  });
});
