/**
 * Sleep-time consolidation (Lin et al., 2025): build the user portrait and session
 * episodes outside the reply path, so chat requests only read the results.
 */
import { getCharacter } from "../characters";
import { prisma } from "../db";
import { complete, getModelName, isLiveMode } from "../llm";
import type { CharacterProfile, MemoryRecord } from "../types";
import { logUsage } from "../usage";
import { parseJsonArray } from "../utils";
import { isActiveMemory } from "./retrieve";
import { listMemories } from "./store";
import {
  buildEpisodePrompt,
  buildPortraitPrompt,
  cleanPortrait,
  demoEpisode,
  demoPortrait,
  endedSessions,
  needsPortraitRefresh,
  parseEpisodeSegments,
  portraitState,
  PORTRAIT_TYPES,
  type EpisodeSegment,
  type PortraitState,
} from "./summaries";

/** How far before its source message a memory's evidence may lie. */
const EXTRACTION_REACH_BACK_MS = 24 * 3_600_000;

/** Sessions summarized per run; older unsummarized sessions are skipped. */
const MAX_SESSIONS_PER_RUN = 3;

/** Avoid running the same consolidation twice at once in this process. */
const running = new Set<string>();

async function exclusive<T>(key: string, fn: () => Promise<T>): Promise<T | null> {
  if (running.has(key)) return null;
  running.add(key);
  try {
    return await fn();
  } finally {
    running.delete(key);
  }
}

async function llmText(userId: string, characterId: string, prompt: string, json: boolean, maxTokens: number): Promise<string | null> {
  const started = Date.now();
  try {
    const { content, usage } = await complete({
      messages: [
        { role: "system", content: json ? "You summarize conversations. Output only valid JSON." : "You write concise Japanese summaries." },
        { role: "user", content: prompt },
      ],
      json,
      temperature: 0.2,
      maxTokens,
      timeoutMs: 30_000,
    });
    await logUsage({ userId, characterId, purpose: "consolidation", model: getModelName(), usage, latencyMs: Date.now() - started, success: true });
    return content;
  } catch (e) {
    await logUsage({
      userId,
      characterId,
      purpose: "consolidation",
      model: getModelName(),
      usage: null,
      latencyMs: Date.now() - started,
      success: false,
      errorMessage: e instanceof Error ? e.message : String(e),
    });
    console.error("[consolidate] summary failed", e);
    return null;
  }
}

/** Memories the portrait is built from: confirmed, valid facts and preferences. */
export function portraitMemories(memories: MemoryRecord[]): MemoryRecord[] {
  return memories.filter((m) => isActiveMemory(m) && PORTRAIT_TYPES.has(m.type));
}

export interface PortraitRecord {
  id: string;
  content: string;
  sourceMemoryIds: string[];
  updatedAt: Date;
}

export async function getPortrait(userId: string, characterId: string): Promise<PortraitRecord | null> {
  const row = await prisma.memorySummary.findFirst({ where: { userId, characterId, kind: "portrait" }, orderBy: { updatedAt: "desc" } });
  return row ? { id: row.id, content: row.content, sourceMemoryIds: parseJsonArray(row.sourceMemoryIds), updatedAt: row.updatedAt } : null;
}

/** The portrait if it is safe to show (no source memory was deleted or invalidated). */
export function usablePortrait(portrait: PortraitRecord | null, memories: MemoryRecord[]): { portrait: PortraitRecord | null; state: PortraitState } {
  const state = portraitState(portrait?.sourceMemoryIds ?? null, portraitMemories(memories).map((m) => m.id));
  return { portrait: state.status === "usable" ? portrait : null, state };
}

/** Rebuild the portrait when it is missing, unsafe or behind by several memories. */
export async function refreshPortraitIfNeeded(userId: string, profile: CharacterProfile, opts: { force?: boolean } = {}): Promise<boolean> {
  const result = await exclusive(`portrait:${userId}:${profile.id}`, async () => {
    const memories = await listMemories(userId, profile.id);
    const sources = portraitMemories(memories);
    const portrait = await getPortrait(userId, profile.id);
    const { state } = usablePortrait(portrait, memories);
    if (!opts.force && !needsPortraitRefresh(state, sources.length)) return false;

    if (sources.length === 0) {
      await prisma.memorySummary.deleteMany({ where: { userId, characterId: profile.id, kind: "portrait" } });
      return true;
    }
    // Oldest first so the LLM sees how things changed over time.
    const ordered = [...sources].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).slice(-60);
    const content = isLiveMode()
      ? cleanPortrait((await llmText(userId, profile.id, buildPortraitPrompt({ characterName: profile.name, memories: ordered }), false, 600)) ?? "")
      : demoPortrait(ordered);
    if (!content) return false;

    await prisma.$transaction([
      prisma.memorySummary.deleteMany({ where: { userId, characterId: profile.id, kind: "portrait" } }),
      prisma.memorySummary.create({
        data: { userId, characterId: profile.id, kind: "portrait", content, sourceMemoryIds: JSON.stringify(ordered.map((m) => m.id)) },
      }),
    ]);
    return true;
  });
  return result ?? false;
}

/**
 * Summarize finished sessions that have no episode yet. With `includeLast`, the
 * current session counts as finished (the user left the chat).
 */
export async function summarizeEndedSessions(
  userId: string,
  profile: CharacterProfile,
  conversationId: string,
  opts: { includeLast?: boolean; now?: Date } = {},
): Promise<number> {
  const result = await exclusive(`episodes:${userId}:${profile.id}`, async () => {
    const now = opts.now ?? new Date();
    const last = await prisma.memorySummary.findFirst({
      where: { userId, characterId: profile.id, kind: "episode" },
      orderBy: { coveredTo: "desc" },
      select: { coveredTo: true },
    });
    const messages = await prisma.message.findMany({
      where: { conversationId, role: { in: ["user", "assistant"] }, ...(last?.coveredTo ? { createdAt: { gt: last.coveredTo } } : {}) },
      orderBy: { createdAt: "asc" },
      take: 400,
    });
    const sessions = endedSessions(messages, now, { includeLast: opts.includeLast }).slice(-MAX_SESSIONS_PER_RUN);

    let created = 0;
    for (const session of sessions) {
      const from = session[0]!.createdAt;
      const to = session.at(-1)!.createdAt;
      const transcript = session.slice(-40).map((m) => ({ role: m.role, content: m.content }));
      let segments: EpisodeSegment[] | null;
      if (isLiveMode()) {
        const raw = await llmText(userId, profile.id, buildEpisodePrompt({ characterName: profile.name, date: from, transcript }), true, 700);
        segments = raw ? parseEpisodeSegments(raw) : null;
      } else {
        segments = demoEpisode(transcript);
      }
      // Stop on failure so this session is retried next time instead of skipped.
      if (segments === null) break;
      await prisma.memorySummary.createMany({
        data: segments.length
          ? segments.map((s) => ({ userId, characterId: profile.id, kind: "episode", title: s.title, content: s.summary, keywords: JSON.stringify(s.keywords), coveredFrom: from, coveredTo: to }))
          : // An empty marker keeps a greeting-only session from being summarized again.
            [{ userId, characterId: profile.id, kind: "episode", title: null, content: "", coveredFrom: from, coveredTo: to }],
      });
      created += segments.length;
    }
    return created;
  });
  return result ?? 0;
}

/**
 * Remove derived summaries that may contain a memory the user deleted or edited:
 * episodes covering the message it came from, and the portrait (rebuilt later from
 * the remaining memories only).
 */
export async function dropSummariesDerivedFrom(userId: string, memory: { characterId: string; sourceMessageId: string | null }): Promise<void> {
  await prisma.memorySummary.deleteMany({ where: { userId, characterId: memory.characterId, kind: "portrait" } });
  if (!memory.sourceMessageId) return;
  const message = await prisma.message.findUnique({ where: { id: memory.sourceMessageId }, select: { createdAt: true } });
  if (!message) return;
  // `sourceMessageId` is the last user message of the extraction batch, which may
  // reach back into the previous session, so also drop episodes ending shortly before.
  const reachBack = new Date(message.createdAt.getTime() - EXTRACTION_REACH_BACK_MS);
  await prisma.memorySummary.deleteMany({
    where: { userId, characterId: memory.characterId, kind: "episode", coveredFrom: { lte: message.createdAt }, coveredTo: { gte: reachBack } },
  });
}

/** Fire-and-forget wrapper: consolidation must never delay or fail a request. */
export function inBackground(label: string, task: () => Promise<unknown>): void {
  void task().catch((e: unknown) => console.error(`[consolidate] ${label} failed`, e));
}

/**
 * Call after the user deletes, edits or rejects a memory (`dropDerived`) or restores /
 * confirms one. Derived summaries that may contain removed information are dropped
 * synchronously; the portrait is rebuilt in the background.
 */
export async function afterMemoryChanged(
  userId: string,
  memory: { characterId: string; sourceMessageId: string | null },
  opts: { dropDerived: boolean },
): Promise<void> {
  if (opts.dropDerived) await dropSummariesDerivedFrom(userId, memory);
  inBackground("portrait", async () => {
    const profile = await getCharacter(memory.characterId, userId);
    if (profile) await refreshPortraitIfNeeded(userId, profile);
  });
}
