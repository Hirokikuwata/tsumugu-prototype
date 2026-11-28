/**
 * Our own parts drawn on top of an Avataaars face, in the same flat style as the
 * promotional video's characters: a chef's hat, a beret, a baseball cap, an apron
 * and a neckerchief. Coordinates are Avataaars' 280×280 canvas (head centred at
 * x=140, forehead ≈ y 45, chin ≈ y 182, neck ≈ y 180–225).
 */
import { AVATAR_COLORS, type AvatarParams } from "./types";

/** Space added above the 280×280 canvas so tall hats are not cut off. */
export const EXTRA_TOP = 40;

const darker = (hex: string, amount = 0.18): string => {
  const n = Number.parseInt(hex, 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 0xff) * (1 - amount));
  return [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("");
};

function headwear(p: AvatarParams): string {
  const color = AVATAR_COLORS.cloth[p.hatColor];
  switch (p.headwear) {
    case "chefHat":
      // A tall puffed toque on a band that sits on the hairline; the hair shows below it.
      return [
        `<rect x="90" y="-2" width="100" height="50" rx="10" fill="#ffffff"/>`,
        `<circle cx="104" cy="2" r="26" fill="#ffffff"/>`,
        `<circle cx="140" cy="-8" r="30" fill="#ffffff"/>`,
        `<circle cx="176" cy="2" r="26" fill="#ffffff"/>`,
        `<rect x="88" y="34" width="104" height="26" rx="7" fill="#ffffff"/>`,
        `<rect x="88" y="50" width="104" height="10" rx="4" fill="#e6ecef"/>`,
      ].join("");
    case "beret":
      // Soft flat beret tilted to one side, with the little stalk on top.
      return [
        `<ellipse cx="134" cy="46" rx="78" ry="24" transform="rotate(-10 134 46)" fill="#${color}"/>`,
        `<ellipse cx="138" cy="58" rx="58" ry="10" transform="rotate(-10 138 58)" fill="#${darker(color, 0.12)}"/>`,
        `<circle cx="124" cy="20" r="6" fill="#${color}"/>`,
      ].join("");
    case "cap":
      // Baseball cap: dome, band and a brim to the right, white button on top.
      return [
        `<path d="M78 72 A62 58 0 0 1 202 72 Z" fill="#${color}"/>`,
        `<rect x="74" y="64" width="132" height="15" rx="7" fill="#${color}"/>`,
        `<rect x="148" y="64" width="90" height="15" rx="7" fill="#${darker(color)}"/>`,
        `<circle cx="140" cy="20" r="6" fill="#ffffff"/>`,
      ].join("");
    default:
      return "";
  }
}

function accessory(p: AvatarParams): string {
  const color = AVATAR_COLORS.cloth[p.accessoryColor];
  switch (p.accessory) {
    case "apron":
      // Bib apron below the neckline, with a pocket.
      return [
        `<path d="M100 236 Q140 228 180 236 L184 280 L96 280 Z" fill="#${color}"/>`,
        `<rect x="122" y="250" width="36" height="14" rx="4" fill="#${darker(color, 0.3)}"/>`,
      ].join("");
    case "neckerchief":
      // A small scarf knotted around the neck.
      return `<path d="M108 200 Q140 232 172 200 L162 222 Q140 244 118 222 Z" fill="#${color}"/>`;
    default:
      return "";
  }
}

/** SVG markup to append inside the Avataaars root (empty when no extra parts). */
export function extraPartsSvg(p: AvatarParams): string {
  return accessory(p) + headwear(p);
}

/**
 * Adds our parts to an Avataaars SVG string and gives every avatar the same taller
 * canvas, so figures with and without a tall hat stay the same size.
 */
export function withExtraParts(svg: string, p: AvatarParams): string {
  const extras = extraPartsSvg(p);
  const resized = svg.replace('viewBox="0 0 280 280"', `viewBox="0 ${-EXTRA_TOP} 280 ${280 + EXTRA_TOP}"`);
  const end = resized.lastIndexOf("</svg>");
  return end < 0 ? resized : `${resized.slice(0, end)}${extras}${resized.slice(end)}`;
}
