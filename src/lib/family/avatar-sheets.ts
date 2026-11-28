/**
 * Picture sheets of the avatar parts, sent to the photo reader with the photos so it
 * can compare the person with what each part actually looks like (instead of
 * guessing from part names). Each tile is labelled with its value.
 * Rendered once per process (SVG → PNG with sharp) and kept in memory.
 */
import "server-only";
import sharp from "sharp";
import { EXTRA_TOP } from "./avatar-extras";
import { avatarDataUri } from "./avatar-render";
import { AVATAR_COLORS, AVATAR_OPTIONS, DEFAULT_AVATAR, type AvatarParams } from "./types";

interface PartSheet {
  /** What the sheet shows, as told to the model. */
  title: string;
  png: Uint8Array;
}

const FONT = "DejaVu Sans, Helvetica, Arial, sans-serif";
const AVATAR_VIEW = 280; // Avataaars draws in a 280×280 box

interface Tile {
  label: string;
  /** An avatar (with an optional crop of the 280×280 box) or a colour swatch. */
  avatar?: AvatarParams;
  crop?: [number, number, number, number];
  color?: string;
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

function sheetSvg(tiles: Tile[], { cols, size, heading }: { cols: number; size: number; heading: string }): string {
  const labelH = 22;
  const top = 34;
  const rows = Math.ceil(tiles.length / cols);
  const width = cols * size;
  const height = top + rows * (size + labelH);
  const cells = tiles.map((t, i) => {
    const x = (i % cols) * size;
    const y = top + Math.floor(i / cols) * (size + labelH);
    const pad = 6;
    const inner = size - pad * 2;
    let body: string;
    if (t.color) {
      body = `<rect x="${x + pad}" y="${y + pad}" width="${inner}" height="${inner}" rx="10" fill="#${t.color}" stroke="#999"/>`;
    } else {
      const [vx, vy, vw, vh] = t.crop ?? [0, 0, AVATAR_VIEW, AVATAR_VIEW];
      body = `<svg x="${x + pad}" y="${y + pad}" width="${inner}" height="${inner}" viewBox="${vx} ${vy} ${vw} ${vh}"><image y="${-EXTRA_TOP}" width="${AVATAR_VIEW}" height="${AVATAR_VIEW + EXTRA_TOP}" href="${avatarDataUri(t.avatar!)}"/></svg>`;
    }
    // Shrink long labels so neighbours never overlap (about 0.6em per character).
    const fontSize = Math.min(13, Math.floor((size - 6) / (t.label.length * 0.6)));
    return `${body}<text x="${x + size / 2}" y="${y + size + 15}" font-size="${fontSize}" font-family="${FONT}" text-anchor="middle">${esc(t.label)}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#ffffff"/><text x="8" y="22" font-size="16" font-weight="bold" font-family="${FONT}">${esc(heading)}</text>${cells.join("")}</svg>`;
}

/** A plain face to vary one part on: dark brown hair so hairstyles stand out. */
const BASE: AvatarParams = { ...DEFAULT_AVATAR, hairColor: "darkBrown", hatColor: "brown", mouth: "serious", eyes: "default" };
const FACE_CROP: [number, number, number, number] = [60, 30, 160, 160];

function sheets(): { title: string; svg: string }[] {
  const tops = AVATAR_OPTIONS.top.map((v) => ({ label: `top=${v}`, avatar: { ...BASE, top: v } }));
  const face = [
    ...AVATAR_OPTIONS.eyes.map((v) => ({ label: `eyes=${v}`, avatar: { ...BASE, top: "theCaesar" as const, eyes: v }, crop: FACE_CROP })),
    ...AVATAR_OPTIONS.eyebrows.map((v) => ({ label: `eyebrows=${v}`, avatar: { ...BASE, top: "theCaesar" as const, eyebrows: v }, crop: FACE_CROP })),
    ...AVATAR_OPTIONS.mouth.map((v) => ({ label: `mouth=${v}`, avatar: { ...BASE, top: "theCaesar" as const, mouth: v }, crop: FACE_CROP })),
  ];
  const extras = [
    ...AVATAR_OPTIONS.glasses.map((v) => ({ label: `glasses=${v}`, avatar: { ...BASE, top: "theCaesar" as const, glasses: v }, crop: FACE_CROP })),
    ...AVATAR_OPTIONS.facialHair.map((v) => ({ label: `facialHair=${v}`, avatar: { ...BASE, top: "theCaesar" as const, facialHair: v }, crop: FACE_CROP })),
  ];
  const clothing = AVATAR_OPTIONS.clothing.map((v) => ({ label: `clothing=${v}`, avatar: { ...BASE, clothing: v }, crop: [40, 150, 200, 130] as [number, number, number, number] }));
  const colors = [
    ...AVATAR_OPTIONS.hairColor.map((v) => ({ label: `hairColor=${v}`, color: AVATAR_COLORS.hair[v] })),
    ...AVATAR_OPTIONS.skinColor.map((v) => ({ label: `skinColor=${v}`, color: AVATAR_COLORS.skin[v] })),
    // One swatch set for both clothesColor and hatColor (they share the colours).
    ...AVATAR_OPTIONS.clothesColor.map((v) => ({ label: `cloth=${v}`, color: AVATAR_COLORS.cloth[v] })),
  ];
  return [
    { title: "髪型と帽子（top）", svg: sheetSvg(tops, { cols: 7, size: 150, heading: "top" }) },
    { title: "目・まゆ・口（eyes / eyebrows / mouth）", svg: sheetSvg(face, { cols: 6, size: 150, heading: "eyes / eyebrows / mouth" }) },
    { title: "眼鏡とひげ（glasses / facialHair）", svg: sheetSvg(extras, { cols: 6, size: 150, heading: "glasses / facialHair" }) },
    { title: "服の形（clothing）", svg: sheetSvg(clothing, { cols: 4, size: 170, heading: "clothing" }) },
    { title: "色（hairColor / skinColor / clothesColor / hatColor）", svg: sheetSvg(colors, { cols: 6, size: 130, heading: "colors" }) },
  ];
}

let cached: Promise<PartSheet[]> | null = null;

/** The part sheets as PNG; an empty list if they cannot be rendered (the reader then uses names only). */
export function partSheets(): Promise<PartSheet[]> {
  cached ??= Promise.all(
    sheets().map(async (s) => ({ title: s.title, png: new Uint8Array(await sharp(Buffer.from(s.svg)).png().toBuffer()) })),
  ).catch((e: unknown) => {
    console.warn("[family] avatar part sheets could not be rendered", e instanceof Error ? e.message : e);
    cached = null;
    return [];
  });
  return cached;
}
