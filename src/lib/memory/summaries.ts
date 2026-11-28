/**
 * Pure helpers for consolidated memory (portrait / episodes). The DB and LLM side
 * lives in consolidate.ts.
 */
import { z } from "zod";
import type { MemoryRecord } from "../types";
import { formatJaDate } from "../utils";
import { extractTerms } from "./terms";

/** A gap this long between messages starts a new session. */
export const SESSION_GAP_MS = 30 * 60_000;
/** Regenerate the portrait once this many new memories are not reflected in it. */
export const PORTRAIT_REFRESH_NEW = 3;
export const PORTRAIT_MAX_CHARS = 400;
/** Memory types that describe the user and feed the portrait. */
export const PORTRAIT_TYPES = new Set<MemoryRecord["type"]>(["user_fact", "user_preference"]);

export interface TimedMessage {
  id: string;
  role: string;
  content: string;
  createdAt: Date;
}

/** Split messages (oldest first) into sessions separated by long gaps. */
export function splitSessions<T extends TimedMessage>(messages: T[], gapMs: number = SESSION_GAP_MS): T[][] {
  const sessions: T[][] = [];
  for (const m of messages) {
    const current = sessions.at(-1);
    const last = current?.at(-1);
    if (!current || !last || m.createdAt.getTime() - last.createdAt.getTime() >= gapMs) sessions.push([m]);
    else current.push(m);
  }
  return sessions;
}

/**
 * Sessions that are finished and worth summarizing. The last session counts as
 * finished when `includeLast` (the user left the chat) or when it has been quiet
 * for a full gap.
 */
export function endedSessions<T extends TimedMessage>(
  messages: T[],
  now: Date,
  opts: { includeLast?: boolean; minUserTurns?: number; gapMs?: number } = {},
): T[][] {
  const gapMs = opts.gapMs ?? SESSION_GAP_MS;
  const sessions = splitSessions(messages, gapMs);
  const last = sessions.at(-1)?.at(-1);
  if (!opts.includeLast && last && now.getTime() - last.createdAt.getTime() < gapMs) sessions.pop();
  const minUserTurns = opts.minUserTurns ?? 2;
  return sessions.filter((s) => s.filter((m) => m.role === "user").length >= minUserTurns);
}

export type PortraitState =
  /** No portrait yet. */
  | { status: "missing" }
  /** Built from memories that were deleted, edited away or invalidated: must not be used. */
  | { status: "unsafe" }
  /** Usable; `newCount` memories are not reflected yet. */
  | { status: "usable"; newCount: number };

export function portraitState(sourceIds: readonly string[] | null, portraitMemoryIds: readonly string[]): PortraitState {
  if (!sourceIds) return { status: "missing" };
  const current = new Set(portraitMemoryIds);
  if (sourceIds.some((id) => !current.has(id))) return { status: "unsafe" };
  const sources = new Set(sourceIds);
  return { status: "usable", newCount: portraitMemoryIds.filter((id) => !sources.has(id)).length };
}

export function needsPortraitRefresh(state: PortraitState, memoryCount: number): boolean {
  if (state.status === "usable") return state.newCount >= PORTRAIT_REFRESH_NEW;
  return memoryCount > 0;
}

export function buildPortraitPrompt(args: { characterName: string; memories: Pick<MemoryRecord, "content" | "createdAt">[] }): string {
  const lines = args.memories.map((m) => `- ${m.content}（${formatJaDate(m.createdAt)}に聞いた）`).join("\n");
  return `以下は、ユーザーが${args.characterName}に話した、確認済みの情報です。${args.characterName}がユーザーのことを思い出すための「人物像」を、${PORTRAIT_MAX_CHARS - 100}字程度の日本語の文章にまとめてください。
# ルール
- 下の情報だけを使う。推測で情報を足さない。
- 名前・家族・仕事や経歴・暮らし・好きなことを優先し、細かい出来事は省く。
- 古い情報と新しい情報が食い違う場合は新しい方を使う。
- 箇条書きや見出しは使わず、「ユーザーは〜」で始めない。本文だけを出力する。
# 情報
${lines}`;
}

export function cleanPortrait(raw: string): string | null {
  const text = raw.replace(/^```[a-z]*\s*|\s*```$/gi, "").trim();
  if (text.length < 5) return null;
  return text.length > PORTRAIT_MAX_CHARS ? `${text.slice(0, PORTRAIT_MAX_CHARS)}…` : text;
}

/** Fallback portrait without an LLM: the most important facts joined in one line. */
export function demoPortrait(memories: Pick<MemoryRecord, "content" | "importance">[]): string | null {
  const top = [...memories].sort((a, b) => b.importance - a.importance).slice(0, 6);
  return top.length > 0 ? top.map((m) => m.content).join("。") + "。" : null;
}

const segmentSchema = z.object({
  title: z.string().trim().min(2).max(40),
  summary: z.string().trim().min(5).max(200),
  keywords: z.array(z.string().trim().min(1).max(30)).max(6).default([]),
});
export type EpisodeSegment = z.infer<typeof segmentSchema>;

export function buildEpisodePrompt(args: { characterName: string; date: Date; transcript: { role: string; content: string }[] }): string {
  const transcript = args.transcript.map((t) => `${t.role === "user" ? "ユーザー" : args.characterName}: ${t.content}`).join("\n");
  return `以下は${formatJaDate(args.date)}のユーザーと${args.characterName}の会話です。あとで「この前は〜の話をしたね」と思い出せるように、話題ごとに1〜3個のまとまりに分けて要約し、JSONだけを出力してください。
# ルール
- title は話題の短い名前（例:「肉じゃがのコツ」）、summary は何を話したかを80字程度で。
- ユーザーが話したこと・一緒に盛り上がったことを中心に書く。${args.characterName}の発言内容をユーザーの事実として書かない。
- ${args.characterName}が物語の中で想像した行動は書かない。
- 挨拶だけの会話なら segments を空にする。
# 出力形式
{"segments":[{"title":"...","summary":"...","keywords":["..."]}]}
# 会話
${transcript}`;
}

export function parseEpisodeSegments(raw: string): EpisodeSegment[] | null {
  const text = raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const value = (data as { segments?: unknown } | null)?.segments;
  if (!Array.isArray(value)) return null;
  const out: EpisodeSegment[] = [];
  for (const item of value) {
    const parsed = segmentSchema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
    if (out.length >= 3) break;
  }
  return out;
}

/** Fallback episode without an LLM: the first user messages of the session. */
export function demoEpisode(session: { role: string; content: string }[]): EpisodeSegment[] {
  const userText = session.filter((m) => m.role === "user").map((m) => m.content).join(" ");
  if (!userText) return [];
  return [{ title: userText.slice(0, 20), summary: userText.slice(0, 120), keywords: [] }];
}

export interface EpisodeRecord {
  id: string;
  title: string | null;
  content: string;
  keywords: string[];
  coveredTo: Date | null;
  createdAt: Date;
}

/**
 * Episodes to inject: the most recent one (continuity) plus the ones most related
 * to the current query.
 */
export function selectEpisodes<T extends EpisodeRecord>(episodes: T[], query: string, limit: number): T[] {
  if (limit <= 0 || episodes.length === 0) return [];
  const at = (e: T): number => (e.coveredTo ?? e.createdAt).getTime();
  const sorted = [...episodes].sort((a, b) => at(b) - at(a));
  const [latest, ...rest] = sorted as [T, ...T[]];
  const queryTerms = extractTerms(query);
  const related = rest
    .map((e) => {
      const terms = extractTerms(`${e.title ?? ""} ${e.content} ${e.keywords.join(" ")}`);
      let overlap = 0;
      for (const t of queryTerms) if (terms.has(t)) overlap++;
      return { e, overlap };
    })
    .filter((x) => x.overlap >= 2)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, limit - 1)
    .map((x) => x.e);
  return [latest, ...related].sort((a, b) => at(a) - at(b));
}
