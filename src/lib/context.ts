import { prisma } from "./db";
import { DUE_THREAD_LIMIT, EPISODE_CONTEXT_LIMIT, MEMORY_CONTEXT_LIMIT, QUERY_CONTEXT_TURNS, RECENT_HISTORY_LIMIT } from "./constants";
import { getPortrait, usablePortrait } from "./memory/consolidate";
import { isActiveMemory, keywordRetriever } from "./memory/retrieve";
import { listMemories } from "./memory/store";
import { selectEpisodes } from "./memory/summaries";
import { buildSystemPrompt, type KnowledgeContext } from "./prompt";
import { toRelationshipState } from "./relationship";
import type { CharacterProfile, ChatTurn } from "./types";
import { parseJsonArray } from "./utils";

interface ChatContext {
  systemPrompt: string;
  history: ChatTurn[];
  knowledge: KnowledgeContext[];
}

/**
 * Assemble the per-request context: persona, relationship state, relevant long-term
 * memories, recent history (only this character's conversation) and the current message.
 */
export async function buildChatContext(args: {
  userId: string;
  profile: CharacterProfile;
  /** null: no one-on-one history (group conversations bring their own transcript). */
  conversationId: string | null;
  query: string;
  excludeMessageId?: string;
  previousInteractionAt: Date | null;
  extraSections?: string[];
}): Promise<ChatContext> {
  const { userId, profile } = args;
  const [relationship, memories, knowledgeRows, events, recent, portraitRow, episodeRows] = await Promise.all([
    prisma.relationship.findUnique({ where: { userId_characterId: { userId, characterId: profile.id } } }),
    listMemories(userId, profile.id),
    prisma.characterKnowledge.findMany({ where: { userId, characterId: profile.id }, orderBy: { createdAt: "desc" }, take: 12 }),
    prisma.characterEvent.findMany({
      where: { userId, characterId: profile.id, status: "done" },
      orderBy: { occurredAt: "desc" },
      take: 5,
    }),
    args.conversationId === null ? Promise.resolve([]) : prisma.message.findMany({
      where: { conversationId: args.conversationId, role: { in: ["user", "assistant"] }, ...(args.excludeMessageId ? { id: { not: args.excludeMessageId } } : {}) },
      orderBy: { createdAt: "desc" },
      take: RECENT_HISTORY_LIMIT,
    }),
    getPortrait(userId, profile.id),
    prisma.memorySummary.findMany({
      where: { userId, characterId: profile.id, kind: "episode", content: { not: "" } },
      orderBy: { coveredTo: "desc" },
      take: 30,
    }),
  ]);

  const now = new Date();
  // Plans whose date has passed are always offered as follow-up topics ("その後どうでしたか").
  const dueThreads = memories
    .filter((m) => m.type === "open_thread" && isActiveMemory(m) && m.eventAt && m.eventAt <= now)
    .sort((a, b) => (b.eventAt?.getTime() ?? 0) - (a.eventAt?.getTime() ?? 0))
    .slice(0, DUE_THREAD_LIMIT);
  const dueIds = new Set(dueThreads.map((m) => m.id));
  // Knowledge is injected separately, so exclude knowledge_taught from generic memories.
  const candidates = memories.filter((m) => m.type !== "knowledge_taught" && !dueIds.has(m.id));
  // `recent` is newest first; expand the query with the last few turns (oldest first).
  const queryContext = recent.slice(0, QUERY_CONTEXT_TURNS).reverse().map((m) => m.content);
  const selected = keywordRetriever.retrieve({ primary: args.query, context: queryContext }, candidates, MEMORY_CONTEXT_LIMIT, now);
  const knowledge = knowledgeRows.map((k) => ({ topic: k.topic, content: k.content, status: k.status }));
  // Consolidated memory, built outside the reply path. A portrait built from memories
  // that were since deleted or invalidated is not used until it is rebuilt.
  const { portrait } = usablePortrait(portraitRow, memories);
  const episodes = selectEpisodes(
    episodeRows.map((e) => ({ ...e, keywords: parseJsonArray(e.keywords) })),
    [args.query, ...queryContext].join("\n"),
    EPISODE_CONTEXT_LIMIT,
  );

  const systemPrompt = buildSystemPrompt({
    profile,
    relationship: relationship ? toRelationshipState(relationship) : null,
    portrait: portrait?.content ?? null,
    episodes: episodes.map((e) => ({ title: e.title, content: e.content, date: e.coveredFrom ?? e.createdAt })),
    memories: selected,
    dueThreads,
    knowledge,
    recentEvents: events.map((e) => ({ title: e.title, occurredAt: e.occurredAt ?? e.createdAt, isFictional: e.isFictional })),
    now,
    previousInteractionAt: args.previousInteractionAt,
    extraSections: args.extraSections,
  });

  const history = recent
    .reverse()
    .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));

  if (selected.length > 0) {
    // Bookkeeping only: do not block the reply on this write.
    void prisma.memory
      .updateMany({ where: { id: { in: selected.map((m) => m.id) } }, data: { lastUsedAt: new Date() } })
      .catch((e: unknown) => console.error("[context] failed to update lastUsedAt", e));
  }

  return { systemPrompt, history, knowledge };
}

export async function getOrCreateConversation(userId: string, characterId: string) {
  return prisma.conversation.upsert({
    where: { userId_characterId: { userId, characterId } },
    update: {},
    create: { userId, characterId },
  });
}
