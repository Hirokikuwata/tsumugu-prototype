import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, validationError } from "@/lib/api";
import { getCharacter } from "@/lib/characters";
import { buildChatContext, getOrCreateConversation } from "@/lib/context";
import { complete, getModelName, isLiveMode } from "@/lib/llm";
import { prisma } from "@/lib/db";
import { demoOpening } from "@/lib/demo";
import { deliverDueEvents, topicFromEvent } from "@/lib/events";
import { getFamilyChatContext } from "@/lib/family/chat";
import { familyOpeningMessages } from "@/lib/family/opening";
import { inBackground, refreshPortraitIfNeeded, summarizeEndedSessions } from "@/lib/memory/consolidate";
import { refreshContributions } from "@/lib/relationship";
import { logUsage } from "@/lib/usage";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ characterId: z.string().min(1).max(64) });

/**
 * Called when the chat screen opens. Delivers follow-up events whose due date has
 * passed and, if any, lets the character start the conversation referring to them.
 */
export async function POST(req: Request): Promise<NextResponse> {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const userId = await getCurrentUserId();
  const profile = await getCharacter(parsed.data.characterId, userId);
  if (!profile) return jsonError("キャラクターが見つかりません", 404);

  const conversation = await getOrCreateConversation(userId, profile.id);
  const family = await getFamilyChatContext(userId, profile);
  const familyMessages = family ? await familyOpeningMessages(family, conversation.id) : [];
  // Catch up on sessions that ended without a finalize (closed tab, lost beacon).
  inBackground("open", async () => {
    await summarizeEndedSessions(userId, profile, conversation.id);
    await refreshPortraitIfNeeded(userId, profile);
  });
  const due = await deliverDueEvents(userId, profile.id);
  if (due.length === 0) return NextResponse.json({ messages: familyMessages.map(serialize) });
  await refreshContributions(userId, profile.id);

  const topics = due.filter((e) => e.kind === "organized").map(topicFromEvent);
  const created = [];
  if (topics.length > 0) {
    created.push(
      await prisma.message.create({
        data: {
          conversationId: conversation.id,
          role: "event",
          origin: "system",
          content: `${profile.name}の${profile.notebookName}が更新されました：${topics.map((t) => `「${t}」`).join("、")}`,
        },
      }),
    );
  }

  const relationship = await prisma.relationship.findUnique({ where: { userId_characterId: { userId, characterId: profile.id } } });
  const ctx = await buildChatContext({
    userId,
    profile,
    conversationId: conversation.id,
    query: topics.join(" "),
    previousInteractionAt: relationship && relationship.interactionCount > 0 ? relationship.lastInteractionAt : null,
  });

  let opening: string | null = null;
  let origin: "live" | "demo" = "demo";
  let usage = null;
  if (isLiveMode()) {
    const started = Date.now();
    try {
      const res = await complete({
        messages: [
          { role: "system", content: ctx.systemPrompt },
          ...ctx.history,
          {
            role: "user",
            content: `（システムからの指示・ユーザーの発言ではありません）ユーザーがアプリを開きました。前回のあと、次のことがありました: ${due.map((e) => e.title).join(" / ")}。これを踏まえて、あなたから自然に話しかけてください。2〜3文、質問は1つまで。待っていた・寂しかったなど罪悪感を与える表現は使わない。`,
          },
        ],
        temperature: 0.8,
        maxTokens: 300,
        timeoutMs: 30_000,
      });
      opening = res.content.trim() || null;
      usage = res.usage;
      origin = "live";
      await logUsage({ userId, characterId: profile.id, purpose: "opening", model: getModelName(), usage, latencyMs: Date.now() - started, success: true });
    } catch (e) {
      await logUsage({ userId, characterId: profile.id, purpose: "opening", model: getModelName(), usage: null, latencyMs: Date.now() - started, success: false, errorMessage: e instanceof Error ? e.message : String(e) });
      console.error("[open] opening generation failed", e);
    }
  } else if (topics.length > 0) {
    opening = demoOpening(profile, topics);
  }

  if (opening) {
    created.push(
      await prisma.message.create({
        data: {
          conversationId: conversation.id,
          role: "assistant",
          origin,
          content: opening,
          promptTokens: usage?.promptTokens,
          completionTokens: usage?.completionTokens,
        },
      }),
    );
  }

  return NextResponse.json({ messages: [...familyMessages, ...created].map(serialize) });
}

function serialize(m: { id: string; role: string; content: string; origin: string; createdAt: Date }) {
  return { id: m.id, role: m.role, content: m.content, origin: m.origin, createdAt: m.createdAt };
}
