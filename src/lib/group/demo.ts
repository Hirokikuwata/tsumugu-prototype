import { demoReply } from "../demo";
import type { KnowledgeContext } from "../prompt";
import type { CharacterProfile } from "../types";

const IDLE_LINES = [
  "そういえば、みなさんは最近どんなことが楽しかったですか？",
  "この顔ぶれで話すの、なんだかいいですね。",
  "ちょっと話を変えてもいいかしら。季節の食べ物って何が好き？",
];

/** Template reply for Demo Mode (no LLM). Reacts to the previous speaker when there is one. */
export function demoGroupReply(args: {
  profile: CharacterProfile;
  userMessage: string | null;
  previousSpeakerName: string | null;
  knowledge: KnowledgeContext[];
  turn: number;
}): string {
  const { profile, userMessage, previousSpeakerName, knowledge, turn } = args;
  if (userMessage === null) {
    const lead = previousSpeakerName ? `${previousSpeakerName}の話を聞いて思ったんですけど、` : "";
    return `${lead}${IDLE_LINES[turn % IDLE_LINES.length]}`;
  }
  const reply = demoReply(profile, userMessage, knowledge, turn);
  return previousSpeakerName ? `${previousSpeakerName}の言うとおりですね。${reply}` : reply;
}
