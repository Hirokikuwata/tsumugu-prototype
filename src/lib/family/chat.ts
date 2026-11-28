/**
 * Conversation for family characters ("cascade" engine, text part): the reply is
 * streamed sentence by sentence and every sentence passes the guardrails before
 * it reaches the user (and the TTS).
 */
import "server-only";
import type { FamilyMember } from "@prisma/client";
import { complete, streamComplete, type LlmMessage, type LlmUsage } from "../llm";
import { prisma } from "../db";
import { looksLikeTeaching } from "../demo";
import type { CharacterProfile } from "../types";
import { asksIfReal, bridgeOffer, correctionInstruction, findViolations, honestAnswer, sanitizeReply, splitSentences } from "./guardrails";
import { parsePersona, type Persona } from "./persona";
import { isFamilyBridgeEnabled } from "./flags";

export interface FamilyChatContext {
  member: FamilyMember;
  persona: Persona;
}

export async function getFamilyChatContext(userId: string, profile: CharacterProfile): Promise<FamilyChatContext | null> {
  if (profile.kind !== "family" || !isFamilyBridgeEnabled()) return null;
  const member = await prisma.familyMember.findFirst({ where: { userId, characterId: profile.id, status: "active" } });
  const persona = parsePersona(member?.persona);
  return member && persona ? { member, persona } : null;
}

const ASKS_PROMISE = /(会いに来て|来てくれる|来てほしい|電話して|電話くれ|今度いつ|いつ来る|帰ってくる|買ってきて|連れて行って|遊びに来)/;
const ASKS_ABOUT_THEM = /(最近どう|元気(にして|か|？|\?)|何してる|どうしてる|仕事は|学校は|調子は)/;

/** Template replies without an API key. Still passes the same guardrails. */
export function demoFamilyReply(p: Persona, message: string, turn: number): string {
  if (ASKS_PROMISE.test(message)) return `会いたい気持ち、うれしいな。${bridgeOffer(p)}`;
  if (looksLikeTeaching(message)) return `なるほど！${p.callsUserAs}、教えてくれてありがとう。${p.calledAs}ノートに書いておくね。`;
  if (ASKS_ABOUT_THEM.test(message)) {
    return p.recentNews
      ? `本物の${p.calledAs}は、「${p.recentNews.text}」って話してたよ。くわしくは本物の${p.calledAs}に聞いてみよう。`
      : `それは本物の${p.calledAs}に聞いてみよう。伝えようか？`;
  }
  const learn = p.wantsToLearnFromUser[turn % Math.max(1, p.wantsToLearnFromUser.length)];
  const memory = p.sharedMemories[turn % Math.max(1, p.sharedMemories.length)];
  const options = [
    learn ? `ねえ${p.callsUserAs}、${learn}のこと、教えてくれる？` : `${p.callsUserAs}の得意なこと、教えてほしいな。`,
    memory ? `そういえば、「${memory.text}」って本物の${p.calledAs}が話してたよ。${p.callsUserAs}は覚えてる？` : `${p.callsUserAs}の話、もっと聞かせて。`,
    `へえ、そうなんだ。${p.callsUserAs}、もう少しくわしく聞かせて。`,
  ];
  return options[turn % options.length]!;
}

interface ReplyChunk {
  text?: string;
  usage?: LlmUsage;
}

/** Split streamed text into complete sentences (the rest stays buffered). */
export function takeSentences(buffer: string): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let rest = buffer;
  const re = /^[^。！？!?\n]*[。！？!?\n]+/;
  for (let m = re.exec(rest); m; m = re.exec(rest)) {
    const s = m[0].trim();
    if (s) sentences.push(s);
    rest = rest.slice(m[0].length);
  }
  return { sentences, rest };
}

/**
 * Produce the family character's reply. Sentences are emitted only after passing the
 * guardrails. On a violation before anything was sent, the reply is regenerated once
 * with a correction; otherwise the violating part becomes an offer to tell the real person.
 */
export async function* familyReply(args: {
  persona: Persona;
  messages: LlmMessage[];
  userMessage: string;
  live: boolean;
  turn: number;
}): AsyncGenerator<ReplyChunk> {
  const { persona: p } = args;
  if (asksIfReal(args.userMessage)) {
    yield { text: honestAnswer(p) };
    return;
  }
  if (!args.live) {
    for (const s of splitSentences(sanitizeReply(demoFamilyReply(p, args.userMessage, args.turn), p))) yield { text: s };
    return;
  }

  let buffer = "";
  let sent = 0;
  let violated = false;
  let violating = "";
  const controller = new AbortController();
  try {
    for await (const chunk of streamComplete({ messages: args.messages, temperature: 0.8, maxTokens: 400, timeoutMs: 60_000, signal: controller.signal })) {
      if (chunk.usage) yield { usage: chunk.usage };
      if (!chunk.text) continue;
      buffer += chunk.text;
      const { sentences, rest } = takeSentences(buffer);
      buffer = rest;
      for (const s of sentences) {
        if (findViolations(s).length > 0) {
          violated = true;
          violating = s;
          break;
        }
        sent++;
        yield { text: s };
      }
      if (violated) break;
    }
  } finally {
    controller.abort();
  }
  if (!violated && buffer.trim()) {
    if (findViolations(buffer).length === 0) {
      yield { text: buffer.trim() };
      return;
    }
    violated = true;
    violating = buffer;
  }
  if (!violated) return;

  if (sent === 0) {
    const res = await complete({
      messages: [...args.messages, { role: "user", content: correctionInstruction(p, findViolations(violating)) }],
      temperature: 0.6,
      maxTokens: 300,
      timeoutMs: 30_000,
    });
    if (res.usage) yield { usage: res.usage };
    for (const s of splitSentences(sanitizeReply(res.content, p))) yield { text: s };
    return;
  }
  yield { text: bridgeOffer(p) };
}
