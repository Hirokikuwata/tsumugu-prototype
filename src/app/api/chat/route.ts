import { z } from "zod";
import { jsonError, validationError } from "@/lib/api";
import { builtinVoiceRef } from "@/lib/builtin-voices";
import { getCharacter, listCharacters } from "@/lib/characters";
import { findHandoffCharacter, parseHandoffRequest } from "@/lib/chat-handoff";
import { buildChatContext, getOrCreateConversation } from "@/lib/context";
import { LlmError, getModelName, isLiveMode, streamComplete, type LlmUsage } from "@/lib/llm";
import { prisma } from "@/lib/db";
import { demoReply } from "@/lib/demo";
import { bridgePromptSection, decisionLine, handleUserTurn, proposeBridge, takeAsk } from "@/lib/family/bridge";
import { familyReply, getFamilyChatContext } from "@/lib/family/chat";
import { SentenceVoicer } from "@/lib/family/voice-pipeline";
import { usableVoice } from "@/lib/family/voice-service";
import { runLearning } from "@/lib/learning";
import { inBackground, refreshPortraitIfNeeded } from "@/lib/memory/consolidate";
import { shouldExtract } from "@/lib/memory/policy";
import { buildChatMessages } from "@/lib/prompt";
import { getRelationship, recordInteraction } from "@/lib/relationship";
import { encodeSse } from "@/lib/sse";
import type { ChatStreamEvent } from "@/lib/types";
import { hasReachedDailyLimit } from "@/lib/limits";
import { logUsage } from "@/lib/usage";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  characterId: z.string().min(1).max(64),
  message: z.string().trim().min(1, "メッセージを入力してください").max(2000, "メッセージが長すぎます"),
});

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const streamHeaders = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
};

export async function POST(req: Request): Promise<Response> {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const { characterId, message } = parsed.data;

  const userId = await getCurrentUserId();
  const profile = await getCharacter(characterId, userId);
  if (!profile) return jsonError("キャラクターが見つかりません", 404);

  const handoff = parseHandoffRequest(message);
  if (handoff) {
    if (handoff.name === null) {
      const event: ChatStreamEvent = { type: "handoff", characterId: null, text: "わかりました。受付にお戻りくださいね。" };
      return new Response(encodeSse(event), { headers: streamHeaders });
    }
    const target = findHandoffCharacter(handoff.name, await listCharacters(userId));
    if (target && target.id !== characterId) {
      const event: ChatStreamEvent = { type: "handoff", characterId: target.id, text: `わかりました。${target.name}につなぎますね。` };
      return new Response(encodeSse(event), { headers: streamHeaders });
    }
  }

  if (await hasReachedDailyLimit(userId)) {
    return jsonError("今日の会話の上限に達しました。時間をおいて、また明日お話しください。", 429);
  }

  const conversation = await getOrCreateConversation(userId, characterId);
  const before = await getRelationship(userId, characterId);
  const previousInteractionAt = before && before.interactionCount > 0 ? before.lastInteractionAt : null;

  const userMessage = await prisma.message.create({
    data: { conversationId: conversation.id, role: "user", content: message, origin: "user" },
  });
  await recordInteraction(userId, characterId);

  const family = await getFamilyChatContext(userId, profile);
  // Family bridge: an open "can I tell the real X?" is answered by this message (yes / no / not yet).
  const bridgeDecision = family ? await handleUserTurn(family, message) : null;
  const resolvedDraftId = bridgeDecision ? bridgeDecision.id : undefined;
  const ctx = await buildChatContext({
    userId,
    profile,
    conversationId: conversation.id,
    query: message,
    excludeMessageId: userMessage.id,
    previousInteractionAt,
    extraSections: family ? [bridgePromptSection(family.persona, bridgeDecision)] : undefined,
  });
  const live = isLiveMode();
  const turn = before?.interactionCount ?? 0;
  const familyVoice = family ? await usableVoice(family.member) : null;
  const builtinVoice = family ? null : builtinVoiceRef(profile.id);
  const requestStarted = Date.now();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      let open = true;
      const send = (event: ChatStreamEvent): void => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(encodeSse(event)));
        } catch {
          open = false;
        }
      };

      send({
        type: "meta",
        mode: live ? "live" : "demo",
        userMessageId: userMessage.id,
        ...(family ? { voice: !!familyVoice, ...(resolvedDraftId ? { bridgeResolved: resolvedDraftId } : {}) } : builtinVoice ? { voice: true } : {}),
      });
      const voicer = family && familyVoice
        ? new SentenceVoicer(family.member, familyVoice, send, requestStarted)
        : builtinVoice
          ? SentenceVoicer.forVoice(builtinVoice, send, requestStarted)
          : null;

      let full = "";
      let usage: LlmUsage | null = null;
      const started = Date.now();
      try {
        if (family && bridgeDecision) {
          // Read the decision back before anything else ("「…」って伝えるね").
          const line = decisionLine(family.persona, bridgeDecision);
          full += line;
          send({ type: "delta", text: line });
          voicer?.push(line);
        }
        if (family) {
          // Family characters: sentence-by-sentence with guardrails (lib/family/chat.ts).
          for await (const chunk of familyReply({
            persona: family.persona,
            messages: buildChatMessages(ctx.systemPrompt, ctx.history, message),
            userMessage: message,
            live,
            turn,
          })) {
            if (chunk.text) {
              full += chunk.text;
              send({ type: "delta", text: chunk.text });
              voicer?.push(chunk.text);
            }
            if (chunk.usage) usage = chunk.usage;
          }
        } else if (live) {
          for await (const chunk of streamComplete({
            messages: buildChatMessages(ctx.systemPrompt, ctx.history, message),
            temperature: 0.85,
            maxTokens: 500,
            timeoutMs: 60_000,
          })) {
            if (chunk.text) {
              full += chunk.text;
              send({ type: "delta", text: chunk.text });
              voicer?.feed(chunk.text);
            }
            if (chunk.usage) usage = chunk.usage;
          }
        } else {
          const text = demoReply(profile, message, ctx.knowledge, turn);
          for (const piece of text.match(/.{1,4}/gsu) ?? []) {
            full += piece;
            send({ type: "delta", text: piece });
            voicer?.feed(piece);
            await sleep(30);
          }
        }
        if (!family) voicer?.flush();
        if (!full.trim()) throw new LlmError("empty completion", undefined, "AIから返答が得られませんでした。もう一度お試しください。");
      } catch (e) {
        const userMsg = e instanceof LlmError ? e.userMessage : "エラーが発生しました。もう一度お試しください。";
        if (live) {
          await logUsage({ userId, characterId, purpose: "chat", model: getModelName(), usage, latencyMs: Date.now() - started, success: false, errorMessage: e instanceof Error ? e.message : String(e) });
        }
        console.error("[chat] generation failed", e);
        send({ type: "error", message: userMsg });
        if (open) controller.close();
        return;
      }

      const assistant = await prisma.message.create({
        data: {
          conversationId: conversation.id,
          role: "assistant",
          content: full.trim(),
          origin: live ? "live" : "demo",
          promptTokens: usage?.promptTokens,
          completionTokens: usage?.completionTokens,
        },
      });
      if (live) {
        await logUsage({ userId, characterId, purpose: "chat", model: getModelName(), usage, latencyMs: Date.now() - started, success: true });
      }
      send({ type: "done", messageId: assistant.id, content: assistant.content });

      const updated = await prisma.conversation.update({
        where: { id: conversation.id },
        data: { pendingExtractionTurns: { increment: 1 } },
      });
      if (shouldExtract(message, updated.pendingExtractionTurns)) {
        send({ type: "learning" });
        try {
          const items = await runLearning(userId, profile, conversation.id);
          send({ type: "learned", items });
          // New or invalidated memories may make the portrait stale; rebuild off the reply path.
          inBackground("portrait", () => refreshPortraitIfNeeded(userId, profile));
        } catch (e) {
          console.error("[chat] learning failed", e);
          send({ type: "learned", items: [] });
        }
      }
      if (family && !bridgeDecision) {
        // Something worth passing on was just learned: ask right away, once.
        try {
          await proposeBridge(family.member);
          const ask = await takeAsk(family);
          if (ask) {
            await prisma.message.update({ where: { id: assistant.id }, data: { content: `${assistant.content}${ask.line}` } });
            send({ type: "append", messageId: assistant.id, text: ask.line });
            send({ type: "bridge_ask", id: ask.id, summary: ask.summary });
            voicer?.push(ask.line);
          }
        } catch (e) {
          console.error("[chat] bridge proposal failed", e);
        }
      }
      await voicer?.finish(userId, characterId);
      if (open) controller.close();
    },
  });

  return new Response(stream, { headers: streamHeaders });
}
