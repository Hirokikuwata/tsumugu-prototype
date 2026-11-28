import "server-only";
import type { Message } from "@prisma/client";
import { prisma } from "../db";
import type { FamilyChatContext } from "./chat";
import { announceReplies } from "./bridge";
import { introductionLine } from "./prompt";

/**
 * Messages a family character says when the chat opens: the one-time AI
 * introduction (requirement 4.2) and news of replies from the real person (4.4).
 */
export async function familyOpeningMessages(family: FamilyChatContext, conversationId: string): Promise<Message[]> {
  const out: Message[] = [];
  if (!family.member.introducedAt) {
    const claimed = await prisma.familyMember.updateMany({ where: { id: family.member.id, introducedAt: null }, data: { introducedAt: new Date() } });
    if (claimed.count > 0) {
      out.push(
        await prisma.message.create({
          data: { conversationId, role: "assistant", origin: "system", content: introductionLine(family.persona) },
        }),
      );
    }
  }
  out.push(...(await announceReplies(family, conversationId)));
  return out;
}
