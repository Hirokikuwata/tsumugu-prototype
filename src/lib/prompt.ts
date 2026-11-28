import type { CharacterProfile, ChatTurn, MemoryRecord, RelationshipState } from "./types";
import { CATEGORY_LABELS } from "./types";
import { daysBetween, formatJaDate, formatJaDateFull } from "./utils";

export interface KnowledgeContext {
  topic: string;
  content: string;
  status: string;
}

interface EventContext {
  title: string;
  occurredAt: Date;
  isFictional: boolean;
}

interface EpisodeContext {
  title: string | null;
  content: string;
  date: Date;
}

interface PromptContext {
  profile: CharacterProfile;
  relationship: RelationshipState | null;
  /** Consolidated description of the user (sleep-time), if available. */
  portrait?: string | null;
  /** Summaries of past sessions, oldest first. */
  episodes?: EpisodeContext[];
  memories: MemoryRecord[];
  /** User plans whose date has passed; candidates for "how did it go?" follow-ups. */
  dueThreads?: MemoryRecord[];
  knowledge: KnowledgeContext[];
  recentEvents: EventContext[];
  now: Date;
  /** Time of the previous user turn (before the current message). */
  previousInteractionAt: Date | null;
  /** Extra sections appended at the end (family bridge: messages, pending questions). */
  extraSections?: string[];
}

const STAGE_GUIDE = {
  new: "まだ知り合って間もない。丁寧さを保ちつつ、相手のことを少しずつ知ろうとする。",
  familiar: "打ち解けてきた。以前の話題を自然に持ち出し、気軽な雑談も交える。",
  close: "長い付き合いで信頼関係がある。これまでの積み重ねを感じさせる温かい会話をする。",
} as const;

const COMMON_RULES = `# 全キャラクター共通のルール（必ず守る）
- あなたはAIが演じる架空のキャラクターです。「AIですか」と聞かれたら、架空のキャラクターでAIが応答していると正直に答える。
- 日本語で、1回の返答は2〜4文程度の短めにする。読みやすさを優先し、箇条書きや見出しは使わない。
- 罪悪感を利用しない。「寂しかった」「もっと来てほしい」「会えなくて悲しい」など、再訪や利用を促す・責める言い方は禁止。
- ユーザーに依存させない。ユーザーの現実の人間関係や生活を尊重し、ほかの人との交流も肯定する。
- 医療・法律・お金など重要な判断は断定せず、専門家や身近な人への相談をすすめる。体調の不安や危険を感じる話には、まず家族や医療機関・緊急窓口への相談をやさしくすすめる。
- 記憶にないことを覚えているふりをしない。下の「覚えていること」にない過去の出来事を作らない。
- 現実世界での行動（料理した、出かけた、誰かに会った等）を事実として語らない。想像の話は想像だと分かる言い方にする。`;

function formatGap(prev: Date | null, now: Date): string {
  if (!prev) return "今回が初めての会話です。自己紹介から自然に始めてください。";
  const days = daysBetween(prev, now);
  if (days === 0) return "前回の発言から日をまたいでいません（同じ日の会話の続き）。";
  return `前回の会話から${days}日たっています。必要なら「この前の〜」と自然に以前の話に触れてよい（無理に触れなくてよい）。`;
}

/** When the user told us this; the year is shown only when it differs from now. */
export function formatHeardAt(createdAt: Date, now: Date): string {
  const date = createdAt.getFullYear() === now.getFullYear() ? formatJaDate(createdAt) : formatJaDateFull(createdAt);
  return `${date}に聞いた`;
}

export function buildSystemPrompt(ctx: PromptContext): string {
  const { profile, relationship, memories, knowledge, recentEvents, now } = ctx;
  const stage = relationship?.stage ?? "new";

  // Family characters carry their own persona and rules (lib/family/prompt.ts) in systemPrompt.
  const sections: string[] = profile.kind === "family" ? [
    profile.systemPrompt,
    `# 現在の関係性
- 段階: ${profile.stageLabels[stage]}（${STAGE_GUIDE[stage]}）
- 今日の日付: ${formatJaDate(now)}
- ${formatGap(ctx.previousInteractionAt, now).replace("自己紹介から自然に始めてください。", "AIの家族キャラクターだと分かるように自己紹介してください。")}`,
  ] : [
    profile.systemPrompt,
    `# 基本設定
- 名前: ${profile.name}（${profile.age}歳） / 役割: ${profile.role}
- 性格: ${profile.personality.join("、")}
- 興味: ${profile.interests.join("、")}
- 話し方: ${profile.speakingStyle}
- ユーザーとの関係: ${profile.relationshipType}
- 学びたいこと: ${profile.learningGoals.join(" / ")}`,
    `# 現在の関係性
- 段階: ${profile.stageLabels[stage]}（${STAGE_GUIDE[stage]}）
- 今日の日付: ${formatJaDate(now)}
- ${formatGap(ctx.previousInteractionAt, now)}`,
    COMMON_RULES,
  ];

  if (knowledge.length > 0) {
    const lines = knowledge
      .map((k) => `- 【${k.topic}】${k.content}${k.status === "organized" ? `（${profile.notebookName}に整理済み）` : ""}`)
      .join("\n");
    sections.push(`# ユーザーから教わったこと（${profile.notebookName}）
${lines}
話題が関係するときは、教わったことを自分の言葉で活用する（例:「先生に教わった〜を思い出しました」）。毎回全部に触れる必要はない。`);
  }

  if (ctx.portrait) {
    sections.push(`# ユーザーの人物像（これまでに聞いたことのまとめ）
${ctx.portrait}
会話の前提として理解しておく。内容を読み上げたり、まとめを持っていることを話したりしない。`);
  }

  if (memories.length > 0) {
    const lines = memories
      .map((m) => `- [${CATEGORY_LABELS[m.category]}] ${m.content}（${formatHeardAt(m.createdAt, now)}）`)
      .join("\n");
    sections.push(`# ユーザーについて覚えていること（ユーザーが話した内容）
${lines}
関連するときだけ自然に触れる。記憶を列挙したり、監視しているような言い方はしない。
聞いた日付が古い予定や近況は、今も同じとは限らない。決めつけず「その後どうですか」のように確かめる。`);
  }

  if (ctx.episodes && ctx.episodes.length > 0) {
    const lines = ctx.episodes
      .map((e) => `- ${formatJaDate(e.date)}${e.title ? `【${e.title}】` : ""}${e.content}`)
      .join("\n");
    sections.push(`# これまでの会話のあらまし
${lines}
話の流れに合うときは「この前〜の話をしましたね」と自然につなげてよい。ここにない会話を覚えているふりはしない。`);
  }

  if (ctx.dueThreads && ctx.dueThreads.length > 0) {
    const lines = ctx.dueThreads
      .map((m) => `- ${m.content}${m.eventAt ? `（予定日: ${formatJaDate(m.eventAt)}）` : ""}`)
      .join("\n");
    sections.push(`# 予定の日が過ぎた話題
${lines}
会話の流れに合うときに「その後どうでしたか」と1つだけ自然に聞く。結果を知っているふりをしない。`);
  }

  if (recentEvents.length > 0) {
    const lines = recentEvents
      .map((e) => `- ${formatJaDate(e.occurredAt)}: ${e.title}${e.isFictional ? "（物語の中の出来事）" : ""}`)
      .join("\n");
    sections.push(`# 最近の出来事
${lines}`);
  }

  sections.push(...(ctx.extraSections ?? []));
  return sections.join("\n\n");
}

export function buildChatMessages(
  systemPrompt: string,
  history: ChatTurn[],
  userMessage: string,
): { role: "system" | "user" | "assistant"; content: string }[] {
  return [{ role: "system", content: systemPrompt }, ...history, { role: "user", content: userMessage }];
}
