/**
 * Avataaars options for our avatar parameters (pure; used by the figure on the
 * client and by the part sheets sent to the photo reader on the server).
 */
import * as avataaars from "@dicebear/avataaars";
import { createAvatar, type StyleOptions } from "@dicebear/core";
import { withExtraParts } from "./avatar-extras";
import { AVATAR_COLORS, type AvatarParams } from "./types";

type Frame = "idle" | "blink" | "talk";

/** Avataaars mouths that are drawn open (teeth or tongue showing). */
export const OPEN_MOUTHS = new Set<AvatarParams["mouth"]>(["smile", "default", "concerned"]);
const CLOSED_OF: Record<AvatarParams["mouth"], string> = { smile: "twinkle", default: "serious", concerned: "serious", twinkle: "twinkle", serious: "serious" };
const OPEN_OF: Record<AvatarParams["mouth"], string> = { smile: "smile", default: "default", concerned: "concerned", twinkle: "smile", serious: "default" };

/**
 * The second mouth for talking: closed if the face's own mouth is open, open if it
 * is closed. Alternating the two looks like speech either way.
 */
function talkingMouth(mouth: AvatarParams["mouth"]): string {
  return OPEN_MOUTHS.has(mouth) ? CLOSED_OF[mouth] : OPEN_OF[mouth];
}

function avatarOptions(p: AvatarParams, frame: Frame = "idle") {
  const hair = AVATAR_COLORS.hair[p.hairColor];
  const bald = p.top === "bald";
  return {
    seed: "tsumugu",
    style: ["default"],
    top: [bald ? "shortFlat" : p.top],
    topProbability: bald ? 0 : 100,
    hairColor: [hair],
    hatColor: [AVATAR_COLORS.cloth[p.hatColor]],
    skinColor: [AVATAR_COLORS.skin[p.skinColor]],
    eyes: [frame === "blink" ? "closed" : p.eyes],
    eyebrows: [p.eyebrows],
    mouth: [frame === "talk" ? talkingMouth(p.mouth) : p.mouth],
    accessories: [p.glasses === "none" ? "prescription02" : p.glasses],
    accessoriesProbability: p.glasses === "none" ? 0 : 100,
    accessoriesColor: ["262e33"],
    facialHair: [p.facialHair === "none" ? "beardLight" : p.facialHair],
    facialHairProbability: p.facialHair === "none" ? 0 : 100,
    facialHairColor: [hair],
    clothing: [p.clothing],
    clothesColor: [AVATAR_COLORS.cloth[p.clothesColor]],
  } as const;
}

/** Avataaars SVG for one frame, with our extra parts (hats, apron, …) on top. */
export function avatarSvg(p: AvatarParams, frame: Frame = "idle"): string {
  return withExtraParts(createAvatar(avataaars, avatarOptions(p, frame) as unknown as StyleOptions<avataaars.Options>).toString(), p);
}

const CACHE_LIMIT = 64;
const cache = new Map<string, string>();

/**
 * SVG data URI for one frame. Cached because the figure asks for three frames on
 * every render and the same few faces are drawn over and over.
 */
export function avatarDataUri(p: AvatarParams, frame: Frame = "idle"): string {
  const key = `${frame}:${JSON.stringify(p)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const uri = `data:image/svg+xml;utf8,${encodeURIComponent(avatarSvg(p, frame))}`;
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, uri);
  return uri;
}

