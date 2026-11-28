/**
 * Gemini TTS prebuilt voices (30), with the one-word character from the official
 * docs (https://aistudio.google.com/docs/speech-generation, checked 2026-11-18).
 * In "match" mode a family character speaks with the one closest to the family
 * member's recording; the sample of each is made by `npm run voices:catalog`.
 */
export const PREBUILT_VOICES = [
  { name: "Zephyr", trait: "明るい" },
  { name: "Puck", trait: "はずむような" },
  { name: "Charon", trait: "語りかけるような" },
  { name: "Kore", trait: "しっかりした" },
  { name: "Fenrir", trait: "元気いっぱい" },
  { name: "Leda", trait: "若々しい" },
  { name: "Orus", trait: "しっかりした" },
  { name: "Aoede", trait: "さわやか" },
  { name: "Callirrhoe", trait: "のんびり" },
  { name: "Autonoe", trait: "明るい" },
  { name: "Enceladus", trait: "息まじり" },
  { name: "Iapetus", trait: "はっきりした" },
  { name: "Umbriel", trait: "のんびり" },
  { name: "Algieba", trait: "なめらか" },
  { name: "Despina", trait: "なめらか" },
  { name: "Erinome", trait: "はっきりした" },
  { name: "Algenib", trait: "ざらっとした" },
  { name: "Rasalgethi", trait: "語りかけるような" },
  { name: "Laomedeia", trait: "はずむような" },
  { name: "Achernar", trait: "やわらかい" },
  { name: "Alnilam", trait: "しっかりした" },
  { name: "Schedar", trait: "落ち着いた" },
  { name: "Gacrux", trait: "大人っぽい" },
  { name: "Pulcherrima", trait: "まっすぐな" },
  { name: "Achird", trait: "親しみやすい" },
  { name: "Zubenelgenubi", trait: "気さくな" },
  { name: "Vindemiatrix", trait: "やさしい" },
  { name: "Sadachbia", trait: "いきいきした" },
  { name: "Sadaltager", trait: "物知りな" },
  { name: "Sulafat", trait: "あたたかい" },
] as const;

export type PrebuiltVoiceName = (typeof PREBUILT_VOICES)[number]["name"];

export const PREBUILT_VOICE_NAMES = PREBUILT_VOICES.map((v) => v.name) as PrebuiltVoiceName[];

/** Read by every prebuilt voice for its sample (a family member talking to the user). */
export const VOICE_CATALOG_SAMPLE_TEXT = "元気にしてる？こっちはね、最近ちょっと忙しいけど、毎日楽しくやってるよ。また話そうね。";
