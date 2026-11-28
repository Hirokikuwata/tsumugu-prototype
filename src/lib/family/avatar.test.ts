/**
 * Phase 7: photo → part parameters with Gemini (fake fetch), and safe fallbacks.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAvatarPrompt, coerceAvatar, GeminiAvatarGenerator } from "./adapters/gemini-avatar";
import { avatarDataUri } from "./avatar-render";
import { DEFAULT_AVATAR, avatarParamsSchema } from "./types";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GEMINI_API_KEY;
});

describe("avatar estimation", () => {
  it("sends the photos as inline data and asks for JSON parameters only", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    let sent: { contents: { parts: Record<string, unknown>[] }[]; generationConfig: Record<string, unknown> } | null = null;
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body)) as typeof sent;
      const params = { top: "sides", hairColor: "gray", eyes: "happy", glasses: "round", facialHair: "none", clothing: "collarAndSweater", clothesColor: "green", skinColor: "light" };
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(params) }] } }] });
    });
    const out = await new GeminiAvatarGenerator().estimateParams([
      { data: new Uint8Array([1]), mimeType: "image/jpeg" },
      { data: new Uint8Array([2]), mimeType: "image/png" },
    ]);
    expect(out).toMatchObject({ top: "sides", hairColor: "gray", glasses: "round", eyes: "happy" });
    const images = sent!.contents[0]!.parts.filter((p) => "inline_data" in p) as { inline_data: { mime_type: string; data: string } }[];
    // The two photos, then one picture sheet per part group.
    expect(images.slice(0, 2).map((i) => i.inline_data.mime_type)).toEqual(["image/jpeg", "image/png"]);
    expect(images.length).toBe(2 + 5);
    const sheet = Buffer.from(images[2]!.inline_data.data, "base64");
    expect(sheet.subarray(1, 4).toString()).toBe("PNG");
    expect(String(sent!.contents[0]!.parts[0]!.text)).toContain("パーツの一覧画像");
    expect(sent!.generationConfig).toMatchObject({ responseMimeType: "application/json" });
  });

  it("keeps valid fields and defaults the rest", () => {
    expect(coerceAvatar({ hairColor: "white", glasses: "yes", top: "triangle" })).toEqual({ ...DEFAULT_AVATAR, hairColor: "white" });
  });

  it("falls back to the default look when the API fails", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    vi.stubGlobal("fetch", async () => new Response("err", { status: 500 }));
    expect(await new GeminiAvatarGenerator().estimateParams([{ data: new Uint8Array([1]), mimeType: "image/jpeg" }])).toEqual(DEFAULT_AVATAR);
  });

  it("converts avatars saved with the first parts system", () => {
    const oldest = { hairStyle: "cap", hairColor: "gray", faceShape: "round", glasses: true, beard: false, outfitColor: "green", skinTone: "medium" };
    expect(avatarParamsSchema.parse(oldest)).toMatchObject({ top: "shortFlat", hairColor: "gray", skinColor: "light", glasses: "prescription02", facialHair: "none", clothesColor: "green" });
    const v2 = { ...oldest, hairStyle: "perm", headwear: "knit", eyeType: "smile", browType: "worried", beard: true, outfitStyle: "apron", accentColor: "lavender" };
    expect(avatarParamsSchema.parse(v2)).toMatchObject({ top: "winterHat02", eyes: "happy", eyebrows: "sadConcernedNatural", facialHair: "beardMedium", clothing: "overall", hatColor: "purple" });
  });

  it("describes every part in the prompt", () => {
    for (const key of ["top", "hairColor", "skinColor", "eyes", "eyebrows", "mouth", "glasses", "facialHair", "clothing", "clothesColor", "hatColor"]) {
      expect(buildAvatarPrompt()).toContain(`- ${key}:`);
    }
  });

  it("never asks for identity attributes", () => {
    expect(buildAvatarPrompt()).toContain("顔の画像は作りません");
  });
});

describe("avatarDataUri", () => {
  it("returns the same frame for the same face and a different one per frame or face", () => {
    const idle = avatarDataUri(DEFAULT_AVATAR);
    expect(idle).toMatch(/^data:image\/svg\+xml/);
    expect(avatarDataUri({ ...DEFAULT_AVATAR })).toBe(idle);
    expect(avatarDataUri(DEFAULT_AVATAR, "blink")).not.toBe(idle);
    expect(avatarDataUri({ ...DEFAULT_AVATAR, glasses: "round" })).not.toBe(idle);
  });
});
