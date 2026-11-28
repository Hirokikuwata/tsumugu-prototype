import { describe, expect, it } from "vitest";
import { EXTRA_TOP, extraPartsSvg, withExtraParts } from "./avatar-extras";
import { avatarSvg } from "./avatar-render";
import { AVATAR_COLORS, DEFAULT_AVATAR, avatarParamsSchema } from "./types";

describe("extra avatar parts", () => {
  it("draws nothing extra by default, and old saved avatars still load", () => {
    expect(extraPartsSvg(DEFAULT_AVATAR)).toBe("");
    const saved = avatarParamsSchema.parse({ top: "bob", hairColor: "brown" });
    expect(saved).toMatchObject({ headwear: "none", accessory: "none" });
  });

  it("colours the beret, cap and scarf with the chosen colours; the chef's hat stays white", () => {
    const orange = AVATAR_COLORS.cloth.orange;
    expect(extraPartsSvg({ ...DEFAULT_AVATAR, headwear: "beret", hatColor: "orange" })).toContain(`#${orange}`);
    expect(extraPartsSvg({ ...DEFAULT_AVATAR, headwear: "cap", hatColor: "orange" })).toContain(`#${orange}`);
    expect(extraPartsSvg({ ...DEFAULT_AVATAR, accessory: "neckerchief", accessoryColor: "mustard" })).toContain(`#${AVATAR_COLORS.cloth.mustard}`);
    const chef = extraPartsSvg({ ...DEFAULT_AVATAR, headwear: "chefHat", hatColor: "orange" });
    expect(chef).toContain("#ffffff");
    expect(chef).not.toContain(`#${orange}`);
  });

  it("puts the parts on top and gives every avatar the same taller canvas", () => {
    const plain = avatarSvg(DEFAULT_AVATAR);
    const hatted = avatarSvg({ ...DEFAULT_AVATAR, headwear: "chefHat" });
    for (const svg of [plain, hatted]) expect(svg).toContain(`viewBox="0 ${-EXTRA_TOP} 280 ${280 + EXTRA_TOP}"`);
    expect(hatted.indexOf('fill="#e6ecef"')).toBeGreaterThan(hatted.indexOf("</metadata>"));
    expect(hatted.endsWith("</svg>")).toBe(true);
  });

  it("leaves a string without an svg end tag usable", () => {
    expect(withExtraParts("<g/>", { ...DEFAULT_AVATAR, headwear: "cap" })).toBe("<g/>");
  });
});
