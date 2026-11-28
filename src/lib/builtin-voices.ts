import "server-only";
import type { PrebuiltVoiceName } from "@/config/family/prebuilt-voices";
import { isVoiceSynthesisEnabled } from "./family/adapters";
import { defaultTtsModel } from "./family/setup";
import type { VoiceRef } from "./family/types";

/** Gemini prebuilt voice of each built-in character (and the reception). */
export const BUILTIN_VOICES: Readonly<Record<string, PrebuiltVoiceName>> = {
  // つむぐ（受付）: 親しみやすい
  moderator: "Achird",
  // ユウタ: はずむような、若い
  yuta: "Puck",
  // 誠さん: ざらっとした、年配の男性
  makoto: "Algenib",
  // 恵子さん: あたたかい
  keiko: "Sulafat",
};

/** The voice a built-in character speaks with, or null (unknown id, or no Gemini TTS configured). */
export function builtinVoiceRef(characterId: string): VoiceRef | null {
  const name = BUILTIN_VOICES[characterId];
  if (!name || !isVoiceSynthesisEnabled()) return null;
  const epoch = new Date(0).toISOString();
  return { provider: "gemini", kind: "prebuilt", id: name, model: defaultTtsModel(), createdAt: epoch, expiresAt: "9999-12-31T00:00:00.000Z" };
}
