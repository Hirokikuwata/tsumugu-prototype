/**
 * Demo Mode (no GEMINI_API_KEY). Replies are template-based and every message is
 * stored with origin "demo" so the UI can label it clearly as NOT a real AI response.
 * Extraction uses simple keyword heuristics so the learning flow can be previewed.
 */
import type { CharacterProfile } from "./types";
import type { ExtractionResult } from "./memory/extraction";
import type { KnowledgeContext } from "./prompt";

const TEACH_PATTERN = /(コツ|ポイント|大事|大切|といい|とよい|ほうがいい|方がいい|ないように|するんだよ|んだよ|入れると|してから|のが一番)/;
const NEXT_PATTERN = /(今度|次は|次回|また今度).*(教え|話|作)/;
const HOBBY_PATTERN = /趣味/;
const LIKE_PATTERN = /(好き|好物)/;
const BACKGROUND_PATTERN = /(昔|若い頃|以前|仕事|勤め|働いて|定年|出身)/;

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[。！？!?\n])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);
}

function guessTopic(sentence: string): string {
  // "肉じゃがは…" -> "肉じゃが": the phrase before the first topic particle.
  const head = /^(.{2,10}?)(は|って|の|を|に|で)/u.exec(sentence)?.[1];
  if (head) return head;
  const match = sentence.match(/[\p{Script=Han}\p{Script=Katakana}ー]{2,8}/u);
  return match?.[0] ?? sentence.slice(0, 8);
}

export function demoExtract(userMessages: string[]): ExtractionResult {
  const result: ExtractionResult = { memories: [], knowledge: [], nextTopics: [], sharedMoments: [], storyEvents: [], invalidated: [] };
  for (const sentence of userMessages.flatMap(splitSentences)) {
    const keywords = [guessTopic(sentence)];
    if (NEXT_PATTERN.test(sentence)) {
      result.nextTopics.push({ title: sentence.slice(0, 60) });
    } else if (TEACH_PATTERN.test(sentence)) {
      result.knowledge.push({ topic: guessTopic(sentence), content: sentence.slice(0, 120), keywords, importance: 0.8 });
    } else if (HOBBY_PATTERN.test(sentence)) {
      result.memories.push({ type: "user_fact", category: "hobby", content: sentence.slice(0, 120), keywords, source: "user_message", importance: 0.6 });
    } else if (LIKE_PATTERN.test(sentence)) {
      result.memories.push({ type: "user_preference", category: "likes", content: sentence.slice(0, 120), keywords, source: "user_message", importance: 0.6 });
    } else if (BACKGROUND_PATTERN.test(sentence)) {
      result.memories.push({ type: "user_fact", category: "background", content: sentence.slice(0, 120), keywords, source: "user_message", importance: 0.6 });
    }
  }
  result.knowledge = result.knowledge.slice(0, 3);
  result.memories = result.memories.slice(0, 3);
  result.nextTopics = result.nextTopics.slice(0, 1);
  return result;
}

export function looksLikeTeaching(text: string): boolean {
  return TEACH_PATTERN.test(text) || NEXT_PATTERN.test(text);
}

function pick<T>(items: readonly T[], seed: number): T {
  return items[Math.abs(seed) % items.length] as T;
}

export function demoReply(profile: CharacterProfile, userMessage: string, knowledge: KnowledgeContext[], turn: number): string {
  const teaching = TEACH_PATTERN.test(userMessage);
  const recalled = knowledge[0];
  switch (profile.id) {
    case "yuta":
      if (teaching) return "なるほど、そういうコツがあるんですね！先生、教えてくださってありがとうございます。料理ノートに書き留めておきますね。";
      if (recalled && turn % 2 === 0) return `そういえば、先生に教わった「${recalled.topic}」のこと、ちゃんと覚えてますよ。ほかにも気をつけることってありますか？`;
      return pick(
        [
          "こんにちは、先生！今日はどんな一日でしたか？僕は最近、煮物の味付けが難しいなあと思っているところです。",
          "へえ、そうなんですね。先生のお話、もっと聞きたいです。",
          "なるほど…！ちなみに先生は、料理で一番大事にしていることって何ですか？",
        ],
        turn,
      );
    case "makoto":
      return pick(
        [
          "おう、来たか。今日はどうだい？俺は朝から昔の野球中継のことを思い出しててね。",
          "ははは、そりゃいい。でも俺はちょっと違う考えだなあ。きみはどう思う？",
          "昭和のころはさ、みんなラジオにかじりついてたもんだよ。きみはどうだった？",
        ],
        turn,
      );
    default:
      return pick(
        [
          "こんにちは。今日はどんな発見があったかしら。わたしは最近、古いジャズのレコードの話を聞いて気になっているの。",
          "まあ、それは素敵ね。どうしてそう思ったのか、もう少し聞かせてくださる？",
          "わたしも知らなかったわ。一緒に調べてみたくなりますね。",
        ],
        turn,
      );
  }
}

export function demoOpening(profile: CharacterProfile, organizedTopics: string[]): string {
  const topics = organizedTopics.map((t) => `「${t}」`).join("と");
  if (profile.id === "yuta") return `先生、こんにちは！前に教えてもらった${topics}のこと、${profile.notebookName}にまとめてみました。ほかに気をつけることはありますか？`;
  return `こんにちは。この前聞かせてもらった${topics}の話、${profile.notebookName}に書き留めておいたの。続きを聞かせてもらえるかしら。`;
}
