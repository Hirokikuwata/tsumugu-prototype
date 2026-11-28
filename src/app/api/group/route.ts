import { z } from "zod";
import { jsonError, validationError } from "@/lib/api";
import { builtinVoiceRef } from "@/lib/builtin-voices";
import { getCharacter } from "@/lib/characters";
import { RECENT_HISTORY_LIMIT } from "@/lib/constants";
import { buildChatContext } from "@/lib/context";
import { prisma } from "@/lib/db";
import { familyReply, getFamilyChatContext } from "@/lib/family/chat";
import { SentenceVoicer } from "@/lib/family/voice-pipeline";
import { usableVoice } from "@/lib/family/voice-service";
import { demoGroupReply } from "@/lib/group/demo";
import { normalizeMemberIds, parseMemberParam, toMemberKey } from "@/lib/group/members";
import { buildGroupMessages, buildGroupSection, stripSpeakerLabel, type GroupTurn } from "@/lib/group/prompt";
import { getOrCreateGroupConversation, listGroupMemories, runGroupLearning } from "@/lib/group/store";
import { planSpeakers, type GroupMember } from "@/lib/group/turns";
import { hasReachedDailyLimit } from "@/lib/limits";
import { LlmError, getModelName, isLiveMode, streamComplete, type LlmUsage } from "@/lib/llm";
import { keywordRetriever } from "@/lib/memory/retrieve";
import { shouldExtract } from "@/lib/memory/policy";
import { getRelationship, recordInteraction } from "@/lib/relationship";
import { encodeSse } from "@/lib/sse";
import type { CharacterProfile, GroupStreamEvent } from "@/lib/types";
import { logUsage } from "@/lib/usage";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Group memories injected into each speaker's prompt. */
const GROUP_MEMORY_LIMIT = 6;
/** Group transcript turns sent to the LLM (several speakers share it, so it is longer than one-on-one). */
const GROUP_HISTORY_LIMIT = RECENT_HISTORY_LIMIT * 2;

const bodySchema = z.object({
  memberIds: z.array(z.string().min(1).max(64)).min(1).max(8),
  message: z.string().trim().min(1, "メッセージを入力してください").max(2000, "メッセージが長すぎます").nullable().default(null),
});

const streamHeaders = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
};
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function loadMembers(ids: string[], userId: string): Promise<CharacterProfile[] | null> {
  const normalized = normalizeMemberIds(ids);
  if (!normalized) return null;
  const profiles = await Promise.all(normalized.map((id) => getCharacter(id, userId)));
  return profiles.every((p): p is CharacterProfile => p !== null) ? profiles : null;
}

export async function GET(req: Request): Promise<Response> {
  const ids = parseMemberParam(new URL(req.url).searchParams.get("ids"));
  const userId = await getCurrentUserId();
  const profiles = await loadMembers(ids, userId);
  if (!profiles) return jsonError("参加メンバーが正しくありません", 400);
  const conversation = await prisma.groupConversation.findUnique({
    where: { userId_memberKey: { userId, memberKey: toMemberKey(profiles.map((p) => p.id)) } },
    include: { messages: { orderBy: { createdAt: "asc" }, take: 300 } },
  });
  return Response.json({
    messages: (conversation?.messages ?? []).map((m) => ({
      id: m.id,
      role: m.role,
      speakerId: m.speakerId,
      content: m.content,
      origin: m.origin,
      createdAt: m.createdAt,
    })),
  });
}

export async function POST(req: Request): Promise<Response> {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const { message } = parsed.data;
  const userId = await getCurrentUserId();
  const profiles = await loadMembers(parsed.data.memberIds, userId);
  if (!profiles) return jsonError("参加メンバーが正しくありません", 400);
  if (await hasReachedDailyLimit(userId)) {
    return jsonError("今日の会話の上限に達しました。時間をおいて、また明日お話しください。", 429);
  }

  const members: GroupMember[] = profiles.map((p) => ({ id: p.id, name: p.name }));
  const byId = new Map(profiles.map((p) => [p.id, p]));
  const conversation = await getOrCreateGroupConversation(userId, members.map((m) => m.id));

  const recent = await prisma.groupMessage.findMany({
    where: { groupConversationId: conversation.id },
    orderBy: { createdAt: "desc" },
    take: GROUP_HISTORY_LIMIT,
  });
  const history: GroupTurn[] = recent.reverse().map((m) => ({ speakerId: m.role === "user" ? null : m.speakerId, content: m.content }));
  if (message === null && history.length === 0) return jsonError("まずは話しかけてみましょう", 400);

  let userMessageId: string | null = null;
  if (message !== null) {
    const created = await prisma.groupMessage.create({
      data: { groupConversationId: conversation.id, role: "user", content: message, origin: "user" },
    });
    userMessageId = created.id;
    history.push({ speakerId: null, content: message });
  }

  const speakers = planSpeakers({ members, history: history.map((h) => h.speakerId), userMessage: message });
  const live = isLiveMode();
  const now = new Date();
  const query = message ?? history.at(-1)?.content ?? "";
  const groupMemories = keywordRetriever.retrieve(
    { primary: query, context: history.slice(-3).map((h) => h.content) },
    await listGroupMemories(userId, conversation.memberKey),
    GROUP_MEMORY_LIMIT,
    now,
  );
  const turnBase = history.filter((h) => h.speakerId !== null).length;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      let open = true;
      const send = (event: GroupStreamEvent): void => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(encodeSse(event)));
        } catch {
          open = false;
        }
      };

      send({ type: "meta", mode: live ? "live" : "demo", userMessageId, speakers });
      // Audio of one speaker is synthesized while the next speaker's text is generated.
      const pendingAudio: Promise<void>[] = [];

      for (const [index, speakerId] of speakers.entries()) {
        if (req.signal.aborted || !open) break;
        const profile = byId.get(speakerId)!;
        const speaker = members.find((m) => m.id === speakerId)!;
        const others = members.filter((m) => m.id !== speakerId);
        const answeringUser = message !== null && index === 0;
        const family = profile.kind === "family" ? await getFamilyChatContext(userId, profile) : null;
        const voiceRef = family ? await usableVoice(family.member) : builtinVoiceRef(speakerId);
        const voicer = voiceRef
          ? new SentenceVoicer(family?.member ?? null, voiceRef, (e) => send({ ...e, characterId: speakerId }), Date.now(), "line")
          : null;
        send({ type: "speaker", characterId: speakerId, voice: !!voicer });

        let full = "";
        let usage: LlmUsage | null = null;
        const started = Date.now();
        try {
          const before = await getRelationship(userId, speakerId);
          const ctx = await buildChatContext({
            userId,
            profile,
            conversationId: null,
            query,
            previousInteractionAt: before && before.interactionCount > 0 ? before.lastInteractionAt : null,
            extraSections: [buildGroupSection({ speaker, others, groupMemories, now, answeringUser })],
          });
          const messages = buildGroupMessages({ systemPrompt: ctx.systemPrompt, speakerId, members, history });

          // Hold back the first characters so a leading "名前：" can be removed before display.
          let pending = "";
          let flushed = false;
          const emit = (text: string): void => {
            if (flushed) {
              full += text;
              send({ type: "delta", characterId: speakerId, text });
              voicer?.feed(text);
              return;
            }
            pending += text;
            if (Array.from(pending).length <= speaker.name.length + 2) return;
            flushed = true;
            const cleaned = stripSpeakerLabel(pending, speaker.name);
            pending = "";
            if (cleaned) emit(cleaned);
          };

          if (family) {
            for await (const chunk of familyReply({ persona: family.persona, messages, userMessage: message ?? "", live, turn: turnBase + index })) {
              if (chunk.text) emit(chunk.text);
              if (chunk.usage) usage = chunk.usage;
            }
          } else if (live) {
            for await (const chunk of streamComplete({ messages, temperature: 0.85, maxTokens: 300, timeoutMs: 45_000, signal: req.signal })) {
              if (chunk.text) emit(chunk.text);
              if (chunk.usage) usage = chunk.usage;
            }
          } else {
            const previous = history.at(-1);
            const text = demoGroupReply({
              profile,
              userMessage: message,
              previousSpeakerName: previous && previous.speakerId !== null ? (byId.get(previous.speakerId)?.name ?? null) : null,
              knowledge: ctx.knowledge,
              turn: turnBase + index,
            });
            for (const piece of text.match(/.{1,4}/gsu) ?? []) {
              emit(piece);
              await sleep(25);
            }
          }
          if (!flushed && pending) {
            flushed = true;
            emit(stripSpeakerLabel(pending, speaker.name));
          }
          if (!full.trim()) throw new LlmError("empty completion", undefined, "AIから返答が得られませんでした。もう一度お試しください。");
        } catch (e) {
          if (req.signal.aborted) break;
          if (live) {
            await logUsage({ userId, characterId: speakerId, purpose: "chat", model: getModelName(), usage, latencyMs: Date.now() - started, success: false, errorMessage: e instanceof Error ? e.message : String(e) });
          }
          console.error("[group] generation failed", e);
          send({ type: "error", message: e instanceof LlmError ? e.userMessage : "エラーが発生しました。もう一度お試しください。" });
          break;
        }

        const saved = await prisma.groupMessage.create({
          data: { groupConversationId: conversation.id, role: "assistant", speakerId, content: full.trim(), origin: live ? "live" : "demo" },
        });
        if (live) {
          await logUsage({ userId, characterId: speakerId, purpose: "chat", model: getModelName(), usage, latencyMs: Date.now() - started, success: true });
        }
        history.push({ speakerId, content: saved.content });
        send({ type: "done", characterId: speakerId, messageId: saved.id, content: saved.content });
        if (voicer) {
          voicer.flush();
          pendingAudio.push(
            voicer
              .finish(userId, speakerId)
              .catch((e: unknown) => console.error("[group] voice failed", e))
              .then(() => send({ type: "audio_end", characterId: speakerId })),
          );
        }
      }

      await Promise.all(pendingAudio);
      if (message !== null) {
        await Promise.all(members.map((m) => recordInteraction(userId, m.id)));
        const updated = await prisma.groupConversation.update({
          where: { id: conversation.id },
          data: { pendingExtractionTurns: { increment: 1 } },
        });
        if (shouldExtract(message, updated.pendingExtractionTurns)) {
          send({ type: "learning" });
          try {
            send({ type: "learned", items: await runGroupLearning(userId, conversation.id, members) });
          } catch (e) {
            console.error("[group] learning failed", e);
            send({ type: "learned", items: [] });
          }
        }
      }
      if (open) controller.close();
    },
  });

  return new Response(stream, { headers: streamHeaders });
}
