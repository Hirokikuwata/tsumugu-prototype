import "server-only";
import { NextResponse } from "next/server";
import type { FamilyMember } from "@prisma/client";
import { prisma } from "../db";
import { BridgeError } from "./bridge";
import { purgeExpiredPhotos } from "./files";
import { getCurrentUserId } from "../user";
import { isFamilyBridgeEnabled } from "./flags";
import { parsePersona } from "./persona";
import { updatePromptDue, voiceRenewalDue } from "./lifecycle";
import { SetupError, activeConsent, getMember, interviewOf, voiceMode } from "./setup";
import { avatarParamsSchema, parseJson, voiceRefSchema } from "./types";

/** Run a family route: 404 while the flag is off, SetupError → JSON error. */
export async function familyRoute(fn: (userId: string) => Promise<NextResponse | Response>): Promise<NextResponse | Response> {
  if (!isFamilyBridgeEnabled()) return NextResponse.json({ error: "見つかりません" }, { status: 404 });
  try {
    await purgeExpiredPhotos().catch((e: unknown) => console.error("[family] photo purge failed", e));
    return await fn(await getCurrentUserId());
  } catch (e) {
    if (e instanceof SetupError || e instanceof BridgeError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[family] request failed", e);
    return NextResponse.json({ error: "エラーが発生しました。もう一度お試しください。" }, { status: 500 });
  }
}

export async function memberRoute(
  params: Promise<{ id: string }>,
  fn: (member: FamilyMember, userId: string) => Promise<NextResponse | Response>,
): Promise<NextResponse | Response> {
  return familyRoute(async (userId) => fn(await getMember(userId, (await params).id), userId));
}

export type MemberView = Awaited<ReturnType<typeof memberView>>;

/** What the family pages need. Never includes file bytes or storage keys. */
export async function memberView(member: FamilyMember) {
  const [consent, files] = await Promise.all([
    activeConsent(member.id),
    prisma.storedFile.groupBy({ by: ["kind"], where: { familyMemberId: member.id }, _count: true }),
  ]);
  const count = (kind: string): number => files.find((f) => f.kind === kind)?._count ?? 0;
  const voice = parseJson(member.voice, voiceRefSchema);
  return {
    id: member.id,
    relation: member.relation,
    calledAs: member.calledAs,
    status: member.status,
    setupStep: member.setupStep,
    isAdultConfirmed: member.isAdultConfirmed,
    consent: consent ? { voice: consent.voice, appearance: consent.appearance, persona: consent.persona, version: consent.version, hasConsentAudio: !!consent.consentAudioId } : null,
    files: { consentAudio: count("consent_audio"), sourceAudio: count("source_audio"), photos: count("photo") },
    interview: interviewOf(member),
    persona: parsePersona(member.persona),
    avatar: parseJson(member.avatar, avatarParamsSchema),
    voiceMode: voiceMode(),
    // A prebuilt voice's name is not personal data; a replicated voice's id stays on the server.
    voice: voice ? { provider: voice.provider, kind: voice.kind, name: voice.kind === "prebuilt" ? voice.id : null, model: voice.model, expiresAt: voice.expiresAt } : null,
    ttsModel: member.ttsModel,
    characterId: member.characterId,
    publishedAt: member.publishedAt,
    updatePromptDue: updatePromptDue(member),
    voiceRenewalDue: voiceRenewalDue(member),
  };
}
