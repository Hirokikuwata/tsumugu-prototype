/**
 * AvatarGenerator using Gemini image input (native generateContent, JSON output).
 * Only part parameters are returned; no face image is generated or stored.
 */
import "server-only";
import { recordApiCall } from "../../budget";
import { AVATAR_OPTIONS, DEFAULT_AVATAR, avatarObjectSchema, type AvatarParams } from "../types";
import { partSheets } from "../avatar-sheets";
import type { AvatarGenerator, PhotoInput } from "./avatar";

const MAX_ATTEMPTS = 2;

function baseUrl(): string {
  return (process.env.GEMINI_NATIVE_BASE_URL?.trim() || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
}

function visionModel(): string {
  return process.env.GEMINI_VISION_MODEL?.trim() || process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
}

/** What each part means, so the model reads the photo the same way the editor labels it. */
const PART_HINTS: Record<keyof typeof AVATAR_OPTIONS, string> = {
  top: "髪型、またはかぶっている帽子（hat=つば広の帽子、winterHat*=ニット帽、sides=頭頂が薄く横だけ、bald=髪なし、curly=パーマ）",
  hairColor: "髪の色（gray/silver/white=白髪の多さ）",
  skinColor: "肌の明るさ",
  eyes: "ふだんの目（happy=笑って細くなった目、squint=細め）",
  eyebrows: "まゆの形（sadConcernedNatural=八の字）",
  mouth: "口元（写真の表情に近いもの）",
  glasses: "眼鏡（なければ none。kurt と wayfarers はサングラスなので、サングラスのときだけ）",
  facialHair: "ひげ（なければ none）",
  clothing: "服の形",
  clothesColor: "服の色",
  hatColor: "帽子の色（帽子がなければ服に合う色）",
  headwear: "髪の上にかぶっているもの（chefHat=コック帽、beret=ベレー帽、cap=野球帽。なければ none。つば広の帽子やニット帽は top で選ぶ）",
  accessory: "服の上に着けているもの（apron=エプロン、neckerchief=首に巻いたスカーフ。なければ none）",
  accessoryColor: "エプロン・スカーフの色（なければ服に合う色）",
};

export function buildAvatarPrompt(withSheets = false): string {
  const opts = (Object.entries(AVATAR_OPTIONS) as [keyof typeof AVATAR_OPTIONS, readonly string[]][])
    .map(([k, v]) => `- ${k}: ${v.map((x) => `"${x}"`).join(" | ")}  … ${PART_HINTS[k]}`)
    .join("\n");
  return `写真の人物を、村の絵柄のアバター（Avataaars）にするためのパーツを選んでください。
顔の画像は作りません。人物を特定する情報（名前・年齢・人種など）は推定しないでください。
次のキーだけを持つ JSON を返してください。

${opts}
${
  withSheets
    ? `
人物の写真のあとに、パーツの一覧画像を付けています。各絵の下のラベル（例：top=bob）がその値です。
色の一覧の cloth=… は、clothesColor と hatColor のどちらにも使える色です。
名前から想像せず、一覧の絵と写真を見比べて、いちばん近い絵の値を選んでください。
特に、髪型（長さ・分け目・くせ）、髪の色、眼鏡の形、ひげは、写真をよく見て選んでください。
`
    : ""
}
迷ったら、いちばん近いものを選んでください。`;
}

/** Keep valid fields from the model and fill the rest with defaults. */
export function coerceAvatar(raw: unknown): AvatarParams {
  const parsed = avatarObjectSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const out: AvatarParams = { ...DEFAULT_AVATAR };
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  for (const key of Object.keys(DEFAULT_AVATAR) as (keyof AvatarParams)[]) {
    const single = avatarObjectSchema.shape[key].safeParse(obj[key]);
    if (single.success) (out as Record<string, unknown>)[key] = single.data;
  }
  return out;
}

export class GeminiAvatarGenerator implements AvatarGenerator {
  readonly name = "gemini" as const;

  async estimateParams(photos: PhotoInput[]): Promise<AvatarParams> {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key || photos.length === 0) return { ...DEFAULT_AVATAR };
    // Pictures of every part, so the model compares looks rather than guessing from names.
    const sheets = await partSheets();
    const b64 = (data: Uint8Array): string => Buffer.from(data).toString("base64");
    const body = {
      contents: [
        {
          role: "user",
          parts: [
            { text: buildAvatarPrompt(sheets.length > 0) },
            ...photos.flatMap((p, i) => [{ text: `人物の写真 ${i + 1}` }, { inline_data: { mime_type: p.mimeType, data: b64(p.data) } }]),
            ...sheets.flatMap((sh) => [{ text: `パーツの一覧：${sh.title}` }, { inline_data: { mime_type: "image/png", data: b64(sh.png) } }]),
          ],
        },
      ],
      generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
    };
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45_000);
      try {
        recordApiCall();
        const res = await fetch(`${baseUrl()}/models/${encodeURIComponent(visionModel())}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`generateContent: ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`);
        const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
        return coerceAvatar(JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")));
      } catch (e) {
        console.warn("[family] avatar estimation attempt failed", e instanceof Error ? e.message : e);
      } finally {
        clearTimeout(timer);
      }
    }
    return { ...DEFAULT_AVATAR };
  }
}
