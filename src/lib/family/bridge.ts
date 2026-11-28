/**
 * Bridge messages (requirements 4.3, 4.4, 5.6).
 *
 * user → family: a worthwhile thing the user said becomes a draft; the character asks
 * "can I tell the real X?"; only an explicit yes (voice or button) sends it. A no
 * deletes the draft at once and the topic is never offered again.
 * family → user: the family member's own recording (or text) is delivered as is.
 */
import "server-only";
import type { BridgeMessage, FamilyMember, Message } from "@prisma/client";
import { prisma } from "../db";
import type { FamilyChatContext } from "./chat";
import { deleteStoredFile, saveFile } from "./files";
import type { Persona } from "./persona";

export class BridgeError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "BridgeError";
  }
}

/** Memory types worth passing on: taught tips, shared memories, the user's own news. */
const BRIDGE_TYPES = ["knowledge_taught", "shared_experience", "user_fact"];
const MIN_IMPORTANCE = 0.6;
/** Unanswered asks expire after this many further user turns (no nagging). */
const ASK_TURNS = 2;

async function pendingDraft(member: FamilyMember): Promise<BridgeMessage | null> {
  return prisma.bridgeMessage.findFirst({ where: { familyMemberId: member.id, direction: "user_to_family", status: "draft" }, orderBy: { createdAt: "desc" } });
}

/** After learning: turn the newest worthwhile memory into a draft (one at a time). */
export async function proposeBridge(member: FamilyMember): Promise<BridgeMessage | null> {
  if (!member.characterId || (await pendingDraft(member))) return null;
  const memory = await prisma.memory.findFirst({
    where: {
      userId: member.userId,
      characterId: member.characterId,
      type: { in: BRIDGE_TYPES },
      isConfirmed: true,
      bridgeState: null,
      importance: { gte: MIN_IMPORTANCE },
      createdAt: { gte: new Date(Date.now() - 86_400_000) },
    },
    orderBy: [{ createdAt: "desc" }],
  });
  if (!memory) return null;
  const claimed = await prisma.memory.updateMany({ where: { id: memory.id, bridgeState: null }, data: { bridgeState: "offered" } });
  if (claimed.count === 0) return null;
  return prisma.bridgeMessage.create({
    data: { userId: member.userId, familyMemberId: member.id, direction: "user_to_family", summaryText: memory.content.slice(0, 200), memoryId: memory.id },
  });
}

function askLine(p: Persona, summary: string): string {
  return `ところで、「${summary}」って、本物の${p.calledAs}にも伝えていい？`;
}

/** The ask appended to the reply, once per draft. Returns null when nothing to ask. */
export async function takeAsk(family: FamilyChatContext): Promise<{ id: string; line: string; summary: string } | null> {
  const draft = await pendingDraft(family.member);
  if (!draft || draft.askedAt) return null;
  await prisma.bridgeMessage.update({ where: { id: draft.id }, data: { askedAt: new Date() } });
  return { id: draft.id, line: askLine(family.persona, draft.summaryText), summary: draft.summaryText };
}

const NO = /(だめ|ダメ|駄目|やめて|やめとこ|いや[だよ。！]?$|^いや|いらない|言わないで|伝えないで|内緒|ないしょ|秘密|ひみつ|恥ずかしい|それはちょっと|遠慮)/;
const YES = /^(うん|ええ|はい|いいよ|いいね|いいわよ|ええよ|もちろん|ぜひ|お願い|おねがい|頼む|たのむ|OK|オッケー|おっけー|どうぞ)|伝えて|教えてあげて|言っといて|言っておいて/;

/** Classify the user's spoken answer to the ask. Refusal wins when both appear. */
export function classifyConsent(text: string): "yes" | "no" | null {
  const t = text.trim();
  if (NO.test(t)) return "no";
  if (YES.test(t)) return "yes";
  return null;
}

/**
 * Apply the user's decision. Approval is the only way a user_to_family message
 * becomes "sent"; a refusal deletes the draft immediately.
 */
export async function decide(userId: string, id: string, decision: "yes" | "no"): Promise<BridgeMessage | null> {
  const draft = await prisma.bridgeMessage.findFirst({ where: { id, userId, direction: "user_to_family", status: "draft" } });
  if (!draft) throw new BridgeError("この伝言は見つかりません", 404);
  if (decision === "no") {
    await prisma.bridgeMessage.delete({ where: { id } });
    if (draft.memoryId) await prisma.memory.updateMany({ where: { id: draft.memoryId }, data: { bridgeState: "declined" } });
    return null;
  }
  const sent = await prisma.bridgeMessage.update({ where: { id }, data: { approvedByUser: true, status: "sent" } });
  if (draft.memoryId) await prisma.memory.updateMany({ where: { id: draft.memoryId }, data: { bridgeState: "sent" } });
  return sent;
}

/** Server-side guard used by every path that delivers user → family messages. */
export function assertDeliverable(m: BridgeMessage): void {
  if (m.direction === "user_to_family" && !m.approvedByUser) throw new BridgeError("ご本人の許可がない伝言は送れません", 403);
}

interface TurnDecision {
  id: string;
  decision: "yes" | "no";
  summary: string;
}

/**
 * Before replying: if an ask is open, read the user's answer. Unanswered asks expire
 * quietly after a couple of turns and are not offered again.
 */
export async function handleUserTurn(family: FamilyChatContext, userMessage: string): Promise<TurnDecision | null> {
  const draft = await pendingDraft(family.member);
  if (!draft?.askedAt) return null;
  const decision = classifyConsent(userMessage);
  if (decision) {
    await decide(family.member.userId, draft.id, decision);
    return { id: draft.id, decision, summary: draft.summaryText };
  }
  const turnsSince = await prisma.message.count({
    where: { conversation: { userId: family.member.userId, characterId: family.member.characterId ?? "" }, role: "user", createdAt: { gt: draft.askedAt } },
  });
  if (turnsSince > ASK_TURNS) {
    await prisma.bridgeMessage.delete({ where: { id: draft.id } });
    if (draft.memoryId) await prisma.memory.updateMany({ where: { id: draft.memoryId }, data: { bridgeState: "expired" } });
  }
  return null;
}

export function decisionLine(p: Persona, d: TurnDecision): string {
  return d.decision === "yes" ? `わかった。「${d.summary}」って、本物の${p.calledAs}に伝えるね。` : "うん、わかった。伝えないでおくね。";
}

/** Prompt section so the model does not repeat or question the decision. */
export function bridgePromptSection(p: Persona, d: TurnDecision | null): string {
  const base = `# 本物の${p.calledAs}への伝言について
- 伝言は、${p.callsUserAs}が「いいよ」と言ったときだけ届く。あなたから「伝えておいたよ」などと勝手に言わない。
- ${p.callsUserAs}が伝えないと決めた話は、二度と持ち出さない。`;
  if (!d) return base;
  return `${base}
- 今の発言で${p.callsUserAs}は伝言を${d.decision === "yes" ? "許可した。返答はすでに「伝えるね」と伝えてあるので、その話はくり返さず会話を続ける" : "断った。返答はすでに受け止めてあるので、その話には触れず会話を続ける"}。`;
}

// ---------------------------------------------------------------------------
// family → user
// ---------------------------------------------------------------------------

export async function familyInbox(member: FamilyMember) {
  const rows = await prisma.bridgeMessage.findMany({
    where: { familyMemberId: member.id, direction: "user_to_family", status: { in: ["sent", "delivered", "played"] } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  for (const r of rows) assertDeliverable(r);
  const replies = await prisma.bridgeMessage.findMany({ where: { familyMemberId: member.id, direction: "family_to_user" }, orderBy: { createdAt: "asc" } });
  // Opening the family page counts as delivery of the user's messages.
  await prisma.bridgeMessage.updateMany({ where: { id: { in: rows.filter((r) => r.status === "sent").map((r) => r.id) } }, data: { status: "delivered" } });
  return rows.map((r) => ({
    id: r.id,
    summaryText: r.summaryText,
    createdAt: r.createdAt,
    replies: replies.filter((x) => x.replyToId === r.id).map((x) => ({ id: x.id, text: x.audioFileId ? null : x.summaryText, isRealVoice: x.isRealVoice, status: x.status, createdAt: x.createdAt })),
  }));
}

export async function createFamilyReply(member: FamilyMember, input: { replyToId?: string; text?: string; audio?: { data: Uint8Array; mimeType: string } }): Promise<BridgeMessage> {
  if (!input.text?.trim() && !input.audio) throw new BridgeError("返事を録音するか、文字で書いてください");
  if (input.replyToId) {
    const target = await prisma.bridgeMessage.findFirst({ where: { id: input.replyToId, familyMemberId: member.id, direction: "user_to_family" } });
    if (!target) throw new BridgeError("返事をする伝言が見つかりません", 404);
    assertDeliverable(target);
  }
  const file = input.audio ? await saveFile({ familyMemberId: member.id, kind: "reply_audio", data: input.audio.data, mimeType: input.audio.mimeType }) : null;
  return prisma.bridgeMessage.create({
    data: {
      userId: member.userId,
      familyMemberId: member.id,
      direction: "family_to_user",
      summaryText: input.text?.trim().slice(0, 500) || "（声の返事）",
      audioFileId: file?.id,
      isRealVoice: !!file,
      approvedByUser: false,
      status: "sent",
      replyToId: input.replyToId,
    },
  });
}

export async function deleteFamilyReply(member: FamilyMember, id: string): Promise<void> {
  const m = await prisma.bridgeMessage.findFirst({ where: { id, familyMemberId: member.id, direction: "family_to_user" } });
  if (!m) throw new BridgeError("見つかりません", 404);
  if (m.audioFileId) await deleteStoredFile(m.audioFileId);
  await prisma.bridgeMessage.delete({ where: { id } });
}

/** Replies for the user's chat screen (delivered, not yet played first). */
export async function userInbox(userId: string, member: FamilyMember) {
  const rows = await prisma.bridgeMessage.findMany({
    where: { userId, familyMemberId: member.id, direction: "family_to_user", status: { in: ["sent", "delivered"] } },
    orderBy: { createdAt: "asc" },
  });
  const ids = rows.filter((r) => r.status === "sent").map((r) => r.id);
  if (ids.length) await prisma.bridgeMessage.updateMany({ where: { id: { in: ids } }, data: { status: "delivered" } });
  return rows.map((r) => ({ id: r.id, text: r.audioFileId ? null : r.summaryText, hasAudio: !!r.audioFileId, isRealVoice: r.isRealVoice, createdAt: r.createdAt }));
}

export async function markPlayed(userId: string, id: string): Promise<void> {
  const res = await prisma.bridgeMessage.updateMany({ where: { id, userId, direction: "family_to_user" }, data: { status: "played" } });
  if (res.count === 0) throw new BridgeError("見つかりません", 404);
}

/** On chat open: the character announces new replies from the real person (once each). */
export async function announceReplies(family: FamilyChatContext, conversationId: string): Promise<Message[]> {
  const fresh = await prisma.bridgeMessage.findMany({ where: { familyMemberId: family.member.id, direction: "family_to_user", status: "sent" }, select: { audioFileId: true } });
  if (fresh.length === 0) return [];
  const hasVoice = fresh.some((f) => f.audioFileId);
  const p = family.persona;
  return [
    await prisma.message.create({ data: { conversationId, role: "event", origin: "system", content: `本物の${p.calledAs}から返事が届きました` } }),
    await prisma.message.create({
      data: { conversationId, role: "assistant", origin: "system", content: `${p.callsUserAs}、本物の${p.calledAs}から返事が来てるよ。${hasVoice ? `下のカードを押すと、本物の${p.calledAs}の声で聞けるよ。` : "下のカードで読めるよ。"}` },
    }),
  ];
}
