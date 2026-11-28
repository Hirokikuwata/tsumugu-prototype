/**
 * Consent texts. Kept out of the code paths so they can be replaced when the
 * provider changes its wording. Bump the version whenever any text changes.
 *
 * GEMINI_CONSENT_STATEMENT_JA is the statement the speaker must read aloud for
 * Gemini voice replication (checked against the official docs on 2026-11-18:
 * https://aistudio.google.com/docs/voice-replication — consent phrase for ja-JP).
 */
export const CONSENT_VERSION = "2026-11-18.2";

export const GEMINI_CONSENT_STATEMENT_JA =
  "私はこの音声の所有者であり、Googleがこの音声を使用して音声合成モデルを作成することを承認します。";

const CONSENT_EXPLANATION = {
  purpose:
    "あなたの声・見た目の特徴・人となりをもとに、AIのキャラクター「村の○○」をつくります。本物のあなたではなく、AIだと分かる形で登場します。",
  audience: "このキャラクターと話せるのは、この端末を使うご本人だけです。",
  deletion: "家族向けページから、いつでも全部、または声・見た目・人となりのどれかだけを消せます。",
  storage:
    "声は Google の音声合成（Gemini）に送られて合成用の声になります。声ができたら、元の録音と同意の録音はすぐに削除します。写真は特徴を読み取ったらすぐに削除します。",
  bridge: "ご本人が許可したときだけ、ご本人の話があなたに届きます。あなたの返事（録音）は、そのままご本人に届きます。",
} as const;

/** Match mode (default): only numbers about the voice are used; no recording is sent or kept. */
const CONSENT_STORAGE_MATCH =
  "声は、この端末の中で高さや話し方を測るだけで、録音は送らず保存もしません。その数値をもとに、Google の音声合成（Gemini）にある既製の声から、あなたに近い声を選んで使います（あなたの声そのものはつくりません）。写真は特徴を読み取ったらすぐに削除します。";

const VOICE_SCOPE_MATCH = "あなたの声の高さや話し方に近い声を、既製の声から選んでキャラクターの声にします";

/** The explanation and scopes for the active voice mode. */
export function consentTexts(mode: "match" | "replicate") {
  const explanation = mode === "match" ? { ...CONSENT_EXPLANATION, storage: CONSENT_STORAGE_MATCH } : CONSENT_EXPLANATION;
  const scopes = CONSENT_SCOPES.map((s) => (s.key === "voice" && mode === "match" ? { ...s, description: VOICE_SCOPE_MATCH } : s));
  return { explanation, scopes };
}

const CONSENT_SCOPES = [
  { key: "voice", label: "声", description: "録音した声から、キャラクターの声をつくります" },
  { key: "appearance", label: "見た目", description: "写真から髪型や眼鏡などの特徴を読み取り、村の絵柄のアバターにします" },
  { key: "persona", label: "人となり", description: "インタビューの答えから、話し方や思い出をキャラクターの設定にします" },
] as const;

/** Short text read aloud while recording the voice sample (S3). */
export const VOICE_SAMPLE_TEXT =
  "こんにちは。今日はいい天気ですね。最近あったことを少し話してみます。";

/** Re-consent reminder is shown this many days before the stored voice expires. */
export const VOICE_RENEWAL_NOTICE_DAYS = 30;
