import { z } from "zod";

export const voiceRefSchema = z.object({
  provider: z.enum(["gemini", "mock"]),
  // "prebuilt": one of Gemini's ready-made voices, chosen to be close to the family member's (match mode).
  kind: z.enum(["stored", "stateless", "prebuilt"]),
  id: z.string().min(1),
  model: z.string().min(1),
  createdAt: z.string(),
  expiresAt: z.string(),
});
export type VoiceRef = z.infer<typeof voiceRefSchema>;

/**
 * Avatar parts, drawn with Avataaars by Pablo Stanley (via DiceBear). Every part is
 * a choice from these lists, so photos only ever become these values, never a face
 * image. The keys are our own; colours are mapped to hex in AVATAR_COLORS.
 */
export const AVATAR_OPTIONS = {
  top: [
    "shortFlat",
    "shortRound",
    "shortWaved",
    "shortCurly",
    "theCaesar",
    "theCaesarAndSidePart",
    "sides",
    "bald",
    "frizzle",
    "shaggy",
    "bob",
    "bun",
    "curly",
    "curvy",
    "straight01",
    "straight02",
    "straightAndStrand",
    "longButNotTooLong",
    "bigHair",
    "fro",
    "miaWallace",
    "hat",
    "winterHat1",
    "winterHat02",
    "winterHat03",
    "hijab",
    "turban",
  ],
  hairColor: ["black", "darkBrown", "brown", "auburn", "blonde", "gray", "silver", "white"],
  skinColor: ["pale", "light", "tanned", "brown", "darkBrown", "dark"],
  eyes: ["default", "happy", "squint", "side", "surprised", "wink"],
  eyebrows: ["defaultNatural", "flatNatural", "raisedExcitedNatural", "sadConcernedNatural", "upDownNatural", "frownNatural"],
  mouth: ["smile", "default", "twinkle", "serious", "concerned"],
  glasses: ["none", "prescription01", "prescription02", "round", "kurt", "wayfarers"],
  facialHair: ["none", "beardLight", "beardMedium", "beardMajestic", "moustacheFancy", "moustacheMagnum"],
  clothing: ["shirtCrewNeck", "shirtScoopNeck", "shirtVNeck", "collarAndSweater", "blazerAndShirt", "blazerAndSweater", "hoodie", "overall"],
  clothesColor: ["navy", "blue", "lightBlue", "green", "red", "pink", "yellow", "gray", "white", "black", "brown", "purple", "orange", "mustard"],
  hatColor: ["navy", "blue", "lightBlue", "green", "red", "pink", "yellow", "gray", "white", "black", "brown", "purple", "orange", "mustard"],
  /** Our own parts drawn over the face (avatar-extras.ts), worn on top of the hair. */
  headwear: ["none", "chefHat", "beret", "cap"],
  accessory: ["none", "apron", "neckerchief"],
  accessoryColor: ["navy", "blue", "lightBlue", "green", "red", "pink", "yellow", "gray", "white", "black", "brown", "purple", "orange", "mustard"],
} as const;

/** Tops that are a hat or a head covering (coloured with hatColor). */
export const HEADWEAR_TOPS: readonly string[] = ["hat", "winterHat1", "winterHat02", "winterHat03", "hijab", "turban"];

export const AVATAR_COLORS = {
  hair: { black: "2c1b18", darkBrown: "4a312c", brown: "724133", auburn: "a55728", blonde: "b58143", gray: "8f8a84", silver: "c9c4bd", white: "ecebe6" },
  skin: { pale: "ffdbb4", light: "edb98a", tanned: "d08b5b", brown: "ae5d29", darkBrown: "8d5524", dark: "614335" },
  cloth: {
    navy: "25557c",
    blue: "5199e4",
    lightBlue: "b1e2ff",
    green: "3f7a5b",
    red: "ff5c5c",
    pink: "ffafb9",
    yellow: "ffd166",
    gray: "929598",
    white: "e6e6e6",
    black: "262e33",
    brown: "8a5a2b",
    purple: "6c5b9c",
    // Brand persimmon and mustard, as worn by the characters in the promotional video.
    orange: "e0703a",
    mustard: "d9a441",
  },
} as const;

const avatarObject = {
  top: z.enum(AVATAR_OPTIONS.top).default("shortFlat"),
  hairColor: z.enum(AVATAR_OPTIONS.hairColor).default("black"),
  skinColor: z.enum(AVATAR_OPTIONS.skinColor).default("pale"),
  eyes: z.enum(AVATAR_OPTIONS.eyes).default("default"),
  eyebrows: z.enum(AVATAR_OPTIONS.eyebrows).default("defaultNatural"),
  mouth: z.enum(AVATAR_OPTIONS.mouth).default("smile"),
  glasses: z.enum(AVATAR_OPTIONS.glasses).default("none"),
  facialHair: z.enum(AVATAR_OPTIONS.facialHair).default("none"),
  clothing: z.enum(AVATAR_OPTIONS.clothing).default("shirtCrewNeck"),
  clothesColor: z.enum(AVATAR_OPTIONS.clothesColor).default("navy"),
  hatColor: z.enum(AVATAR_OPTIONS.hatColor).default("navy"),
  headwear: z.enum(AVATAR_OPTIONS.headwear).default("none"),
  accessory: z.enum(AVATAR_OPTIONS.accessory).default("none"),
  accessoryColor: z.enum(AVATAR_OPTIONS.accessoryColor).default("green"),
};
export const avatarObjectSchema = z.object(avatarObject);

/**
 * Avatars saved with the first parts system (hairStyle, faceShape, …) are converted
 * to the closest Avataaars parts when read.
 */
function fromLegacyAvatar(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || !("hairStyle" in raw)) return raw;
  const o = raw as Record<string, unknown>;
  const top: Record<string, string> = {
    short: "shortFlat",
    medium: "shortWaved",
    long: "straight01",
    bun: "bun",
    bob: "bob",
    perm: "curly",
    side: "sides",
    bald: "bald",
    cap: "shortFlat",
  };
  const hat: Record<string, string> = { hat: "hat", knit: "winterHat02" };
  const hairColor: Record<string, string> = { black: "black", darkbrown: "darkBrown", brown: "brown", gray: "gray", white: "white" };
  const skin: Record<string, string> = { light: "pale", medium: "light", tan: "tanned", deep: "brown" };
  const clothing: Record<string, string> = { plain: "shirtCrewNeck", collar: "collarAndSweater", apron: "overall", cardigan: "blazerAndSweater", scarf: "shirtScoopNeck" };
  const color: Record<string, string> = {
    navy: "navy",
    green: "green",
    red: "red",
    yellow: "yellow",
    gray: "gray",
    white: "white",
    lightblue: "lightBlue",
    lavender: "purple",
    brown: "brown",
    purple: "purple",
  };
  const pick = (map: Record<string, string>, v: unknown): string | undefined => (typeof v === "string" ? map[v] : undefined);
  return {
    top: pick(hat, o.headwear) ?? pick(top, o.hairStyle),
    hairColor: pick(hairColor, o.hairColor),
    skinColor: pick(skin, o.skinTone),
    eyes: o.eyeType === "smile" ? "happy" : o.eyeType === "narrow" ? "squint" : "default",
    eyebrows: o.browType === "worried" ? "sadConcernedNatural" : o.browType === "arched" ? "raisedExcitedNatural" : o.browType === "straight" ? "flatNatural" : "defaultNatural",
    mouth: o.mouthType === "grin" ? "twinkle" : o.mouthType === "flat" || o.mouthType === "thin" ? "serious" : "smile",
    glasses: o.glasses === true ? "prescription02" : "none",
    facialHair: o.beard === true ? "beardMedium" : "none",
    clothing: pick(clothing, o.outfitStyle) ?? "shirtCrewNeck",
    clothesColor: pick(color, o.outfitColor),
    hatColor: pick(color, o.accentColor),
  };
}

/** Parts default, so partial or older avatars still parse. */
export const avatarParamsSchema = z.preprocess(fromLegacyAvatar, avatarObjectSchema);
export type AvatarParams = z.infer<typeof avatarObjectSchema>;

export const DEFAULT_AVATAR: AvatarParams = avatarObjectSchema.parse({});

export interface ConsentScopes {
  voice: boolean;
  appearance: boolean;
  persona: boolean;
}

export type SetupStep = "consent" | "consent_audio" | "voice" | "photo" | "interview" | "review" | "done";

export type StoredFileKind = "source_audio" | "consent_audio" | "photo" | "reply_audio" | "update_audio" | "backchannel";

export function parseJson<T>(raw: string | null | undefined, schema: z.ZodType<T, z.ZodTypeDef, unknown>): T | null {
  if (!raw) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
