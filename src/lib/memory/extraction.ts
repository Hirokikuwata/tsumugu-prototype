import { z } from "zod";
import { MEMORY_CATEGORIES, MEMORY_TYPES, type MemoryCategory, type MemoryType } from "../types";
import { formatHeardAt } from "../prompt";
import { formatJaDateFull } from "../utils";

/** Short reference ("m1", "m2", ...) used instead of database ids in the prompt. */
const refSchema = z.string().trim().regex(/^m\d{1,3}$/);
const dateSchema = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/);

const memorySchema = z.object({
  type: z.enum(MEMORY_TYPES),
  category: z.enum(MEMORY_CATEGORIES).optional(),
  content: z.string().trim().min(2).max(200),
  keywords: z.array(z.string().trim().min(1).max(30)).max(8).default([]),
  source: z.enum(["user_message", "ai_inference"]),
  importance: z.number().min(0).max(1).default(0.5),
  /** Existing memory this one replaces (updated or corrected information). */
  // A malformed ref or date is dropped instead of discarding the whole memory.
  replaces: refSchema.optional().catch(undefined),
  /** Date the fact or plan refers to (YYYY-MM-DD). */
  eventAt: dateSchema.optional().catch(undefined),
});

const invalidationSchema = z.object({
  ref: refSchema,
  /** "contradicted": no longer true. "resolved": the plan or topic is finished. */
  reason: z.enum(["contradicted", "resolved"]),
});

const knowledgeSchema = z.object({
  topic: z.string().trim().min(1).max(40),
  content: z.string().trim().min(2).max(200),
  keywords: z.array(z.string().trim().min(1).max(30)).max(8).default([]),
  importance: z.number().min(0).max(1).default(0.8),
});

const titleSchema = z.object({ title: z.string().trim().min(2).max(120) });

const extractionSchema = z.object({
  memories: z.array(memorySchema).max(10).default([]),
  knowledge: z.array(knowledgeSchema).max(6).default([]),
  nextTopics: z.array(titleSchema).max(3).default([]),
  sharedMoments: z.array(titleSchema).max(3).default([]),
  storyEvents: z.array(titleSchema).max(2).default([]),
  invalidated: z.array(invalidationSchema).max(10).default([]),
});

export type ExtractionResult = z.infer<typeof extractionSchema>;
export type ExtractedMemory = ExtractionResult["memories"][number] & { category: MemoryCategory };

const DEFAULT_CATEGORY: Record<MemoryType, MemoryCategory> = {
  user_fact: "background",
  user_preference: "likes",
  knowledge_taught: "taught",
  shared_experience: "memory",
  open_thread: "future_topic",
};

function defaultCategory(type: MemoryType): MemoryCategory {
  return DEFAULT_CATEGORY[type];
}

function stripCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fence?.[1] ?? trimmed;
}

/**
 * Parse and validate the LLM's JSON output. Invalid items are dropped individually
 * so one bad entry does not discard the whole extraction. Returns null when the
 * payload is not parseable at all.
 */
export function parseExtraction(raw: string): ExtractionResult | null {
  let data: unknown;
  try {
    data = JSON.parse(stripCodeFence(raw));
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;

  const pick = <S extends z.ZodTypeAny>(key: string, schema: S, max: number): z.output<S>[] => {
    const value = obj[key];
    if (!Array.isArray(value)) return [];
    const out: z.output<S>[] = [];
    for (const item of value) {
      const parsed = schema.safeParse(item);
      if (parsed.success) out.push(parsed.data as z.output<S>);
      if (out.length >= max) break;
    }
    return out;
  };

  const memories = pick("memories", memorySchema, 10);
  const knowledge = pick("knowledge", knowledgeSchema, 6);

  // Taught knowledge is stored via the knowledge list; convert stray knowledge_taught memories.
  for (const m of memories.filter((m) => m.type === "knowledge_taught" && m.source === "user_message")) {
    knowledge.push({ topic: m.keywords[0] ?? m.content.slice(0, 12), content: m.content, keywords: m.keywords, importance: m.importance });
  }

  return {
    memories: memories.filter((m) => m.type !== "knowledge_taught"),
    knowledge: knowledge.slice(0, 6),
    nextTopics: pick("nextTopics", titleSchema, 3),
    sharedMoments: pick("sharedMoments", titleSchema, 3),
    storyEvents: pick("storyEvents", titleSchema, 2),
    invalidated: pick("invalidated", invalidationSchema, 10),
  };
}

export function withCategory(m: ExtractionResult["memories"][number]): ExtractedMemory {
  return { ...m, category: m.category ?? defaultCategory(m.type) };
}

export interface ExistingMemoryRef {
  ref: string;
  content: string;
  createdAt: Date;
}

interface ExtractionPromptInput {
  characterName: string;
  knowledgeDomain: string;
  /** Existing memories with short refs so the LLM can update or invalidate them. */
  existingMemories: ExistingMemoryRef[];
  transcript: { role: "user" | "assistant"; content: string }[];
  /** Date of the conversation; used to resolve relative dates such as "来週". */
  today: Date;
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"] as const;

function formatToday(date: Date): string {
  return `${formatJaDateFull(date)}（${WEEKDAYS[date.getDay()]}）`;
}

export function buildExtractionPrompt(input: ExtractionPromptInput): string {
  const existing = input.existingMemories.length
    ? input.existingMemories.map((m) => `- [${m.ref}] ${m.content}（${formatHeardAt(m.createdAt, input.today)}）`).join("\n")
    : "（なし）";
  const transcript = input.transcript
    .map((t) => `${t.role === "user" ? "ユーザー" : input.characterName}: ${t.content}`)
    .join("\n");

  return `あなたは会話から長期記憶を抽出するアシスタントです。以下の会話を読み、JSONだけを出力してください。

# 抽出ルール
- 記憶はユーザーについての情報、またはユーザーが${input.characterName}に教えたことに限る。${input.characterName}自身の発言内容をユーザーの事実にしない。
- ユーザーが明示的に話したことは source を "user_message" にする。会話から推測しただけのことは source を "ai_inference" にする。推測を断定的な事実として書かない。
- ユーザーが何かのやり方・コツ・知識を教えた場合は knowledge に入れる（memories には入れない）。topic は短い題名（例:「肉じゃが」）、content は教わった内容を簡潔に。
- 今後話したい・教えてもらう約束をした話題は nextTopics に入れる（例:「次は味噌汁の作り方を教えてもらう」）。
- 会話の中で一緒に盛り上がった・共有した出来事は sharedMoments に入れる（例:「学生時代の野球の話で盛り上がった」）。
- ${input.characterName}が物語の中で想像した行動（例:「頭の中でレシピを試してみた」）は storyEvents に入れる。現実の出来事として書かない。
- 「来週」「昨日」「先月」などの相対的な日時は、今日の日付（${formatToday(input.today)}）を基準に絶対的な日付に直して content に含める（例:「11月25日ごろ京都へ旅行する予定」「2026年10月に退職した」）。日付が分からない予定や出来事に日付を作らない。
- 予定や出来事の日付が分かるときは eventAt に "YYYY-MM-DD" で入れる。ユーザーの今後の予定（旅行・通院・行事など）は type を "open_thread"、category を "future_topic" にする。
- 既存の記憶と同じ内容は出力しない。
- 既存の記憶が古くなった・変わった場合（例:「猫を飼っている」→「猫が亡くなった」、「会社員」→「退職した」、好みが変わった）は、新しい内容を memories に入れ、replaces に置き換える既存記憶の ref（例: "m3"）を入れる。既存記憶に詳しい情報が加わった場合も、まとめた内容で replaces を使う。
- 新しい記憶に置き換えるほどではないが、既存の記憶がもう正しくない場合は invalidated に {"ref":"m3","reason":"contradicted"} を入れる。予定が済んだ・続きを話し終えた話題は {"ref":"m5","reason":"resolved"} を入れる。
- replaces と invalidated は、ユーザーがはっきり話した場合だけ使う。推測で既存の記憶を変えない。ref は既存の記憶にあるものだけを使う。
- 挨拶だけなど、覚える価値がない場合は空配列にする。
- importance は 0〜1。名前・職業・繰り返し出る好み・教わったコツは高め、雑談は低め。
- content は日本語で、「ユーザーは〜」を省略した簡潔な文にする（例:「趣味は家庭菜園」「若い頃は小学校の教師をしていた」）。

# memories の type と category
- type: "user_fact"（事実・経歴）, "user_preference"（好み）, "shared_experience"（一緒の思い出）, "open_thread"（続きを話したい話題）
- category: "hobby"（趣味）, "background"（職業や過去の経験）, "likes"（好きなこと）, "future_topic"（今後話したいこと）, "memory"（一緒の思い出）

# 出力形式（このキー構成のJSONオブジェクトのみ）
{"memories":[{"type":"user_fact","category":"background","content":"...","keywords":["..."],"source":"user_message","importance":0.7,"replaces":"m3","eventAt":"2026-11-25"}],"knowledge":[{"topic":"...","content":"...","keywords":["..."],"importance":0.85}],"nextTopics":[{"title":"..."}],"sharedMoments":[{"title":"..."}],"storyEvents":[{"title":"..."}],"invalidated":[{"ref":"m5","reason":"resolved"}]}
replaces・eventAt・invalidated は該当するときだけ書く。

# 今日の日付
${formatToday(input.today)}
# ${input.characterName}の得意分野・学びたい分野
${input.knowledgeDomain}

# 既存の記憶（[ref] 内容（聞いた日））
${existing}

# 会話
${transcript}`;
}
