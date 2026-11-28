/**
 * After publishing: family updates (4.5), pause, partial withdrawal and full
 * deletion (4.6). The family member owns this data; deletion removes everything,
 * including the stored voice on the provider's side.
 */
import "server-only";
import type { FamilyMember, PersonaUpdate } from "@prisma/client";
import { VOICE_RENEWAL_NOTICE_DAYS } from "@/config/family/consent";
import { prisma } from "../db";
import { getAdapter, voiceProviderFor } from "./adapters";
import { audit } from "./audit";
import { deleteFilesOf } from "./files";
import { applyPersonaUpdate, parsePersona, personaUpdateSchema, type PersonaUpdateProposal } from "./persona";
import { SetupError, activeConsent, syncCharacter } from "./setup";
import { parseJson, voiceRefSchema } from "./types";

// ---------------------------------------------------------------------------
// Updates
// ---------------------------------------------------------------------------

export async function proposeUpdate(member: FamilyMember, text: string): Promise<PersonaUpdate> {
  const persona = parsePersona(member.persona);
  if (!persona) throw new SetupError("キャラクター設定がありません", 409);
  const clean = text.trim().slice(0, 1500);
  if (clean.length < 2) throw new SetupError("近況を少し書いてください");
  const proposal = await getAdapter("persona").proposeUpdate(persona, clean);
  // Superseded proposals are dropped so only one waits for review.
  await prisma.personaUpdate.deleteMany({ where: { familyMemberId: member.id, status: "proposed" } });
  return prisma.personaUpdate.create({ data: { familyMemberId: member.id, rawText: clean, proposedDiff: JSON.stringify(proposal) } });
}

export function readProposal(u: PersonaUpdate): PersonaUpdateProposal | null {
  try {
    const parsed = personaUpdateSchema.safeParse(JSON.parse(u.proposedDiff));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Apply (after the family approves, optionally with edits) or reject a proposal. */
export async function decideUpdate(member: FamilyMember, updateId: string, decision: "approve" | "reject", edited?: unknown): Promise<FamilyMember> {
  const update = await prisma.personaUpdate.findFirst({ where: { id: updateId, familyMemberId: member.id, status: "proposed" } });
  if (!update) throw new SetupError("更新案が見つかりません", 404);
  if (decision === "reject") {
    await prisma.personaUpdate.delete({ where: { id: update.id } });
    return member;
  }
  const proposal = edited !== undefined ? personaUpdateSchema.safeParse(edited) : { success: true as const, data: readProposal(update) };
  if (!proposal.success || !proposal.data) throw new SetupError("更新案の内容が正しくありません");
  const persona = parsePersona(member.persona);
  if (!persona) throw new SetupError("キャラクター設定がありません", 409);
  const next = applyPersonaUpdate(persona, proposal.data);
  const updated = await prisma.familyMember.update({ where: { id: member.id }, data: { persona: JSON.stringify(next), lastUpdateAt: new Date() } });
  // Raw update text is not kept once applied.
  await prisma.personaUpdate.delete({ where: { id: update.id } });
  await syncCharacter(updated);
  return updated;
}

/** Gentle reminder on the family page (never pushed, never repeated more than the set interval). */
export function updatePromptDue(member: FamilyMember, now: Date = new Date()): boolean {
  const days = Number(process.env.FAMILY_UPDATE_PROMPT_DAYS ?? "7");
  if (!Number.isFinite(days) || days <= 0) return false;
  const last = member.lastUpdateAt ?? member.publishedAt;
  return !!last && now.getTime() - last.getTime() >= days * 86_400_000;
}

/** The stored voice expires soon: invite the family member to re-consent and re-record. */
export function voiceRenewalDue(member: FamilyMember, now: Date = new Date()): boolean {
  const voice = parseJson(member.voice, voiceRefSchema);
  if (!voice) return false;
  return new Date(voice.expiresAt).getTime() - now.getTime() <= VOICE_RENEWAL_NOTICE_DAYS * 86_400_000;
}

// ---------------------------------------------------------------------------
// Pause
// ---------------------------------------------------------------------------

/** Pause hides the character from the user without deleting anything (e.g. bereavement). */
export async function setPaused(member: FamilyMember, paused: boolean): Promise<FamilyMember> {
  if (member.status !== "active" && member.status !== "paused") throw new SetupError("公開中のキャラクターだけお休みにできます", 409);
  return prisma.familyMember.update({ where: { id: member.id }, data: { status: paused ? "paused" : "active" } });
}

// ---------------------------------------------------------------------------
// Withdrawal and deletion
// ---------------------------------------------------------------------------

async function deleteVoiceOf(member: FamilyMember): Promise<void> {
  const voice = parseJson(member.voice, voiceRefSchema);
  if (voice) {
    // Remote first: if the provider call fails, nothing local is removed and the family can retry.
    try {
      await voiceProviderFor(voice).deleteVoice(voice);
    } catch (e) {
      console.error("[family] remote voice deletion failed", e);
      throw new SetupError("声の削除に失敗しました。時間をおいて、もう一度お試しください。", 502);
    }
    await audit({ action: "voice_deleted", actor: "family", familyMemberId: member.id, scopes: "voice" });
  }
  await deleteFilesOf(member.id, ["source_audio", "consent_audio", "backchannel"]);
}

/**
 * Withdraw part of the consent. Only that element is removed and the character falls
 * back to the default voice / default look. Persona consent cannot be withdrawn alone
 * (the character is made of it), so it means full deletion.
 */
export async function withdrawScopes(member: FamilyMember, scopes: { voice?: boolean; appearance?: boolean }): Promise<FamilyMember> {
  const consent = await activeConsent(member.id);
  if (!consent) throw new SetupError("同意が見つかりません", 409);
  const data: { voice?: null; avatar?: null } = {};
  if (scopes.voice && consent.voice) {
    await deleteVoiceOf(member);
    data.voice = null;
  }
  if (scopes.appearance && consent.appearance) {
    await deleteFilesOf(member.id, ["photo"]);
    data.avatar = null;
  }
  const withdrawn = [scopes.voice && consent.voice ? "voice" : null, scopes.appearance && consent.appearance ? "appearance" : null].filter(Boolean).join(",");
  if (!withdrawn) return member;
  await prisma.$transaction([
    prisma.consent.update({ where: { id: consent.id }, data: { withdrawnAt: new Date() } }),
    prisma.consent.create({
      data: {
        familyMemberId: member.id,
        voice: consent.voice && !scopes.voice,
        appearance: consent.appearance && !scopes.appearance,
        persona: consent.persona,
        version: consent.version,
      },
    }),
  ]);
  await audit({ action: "consent_withdrawn", actor: "family", familyMemberId: member.id, scopes: withdrawn });
  return prisma.familyMember.update({ where: { id: member.id }, data });
}

/**
 * "このキャラを消す": voice (also on the provider), recordings, consent recording, photos,
 * avatar, persona, the character and every bridge message. Only "when and who" remains
 * in the audit log; the member row keeps just enough to say goodbye once.
 */
export async function deleteFamilyMember(member: FamilyMember, actor: "family" | "user" = "family"): Promise<void> {
  await deleteVoiceOf(member);
  await deleteFilesOf(member.id);
  await prisma.$transaction([
    prisma.bridgeMessage.deleteMany({ where: { familyMemberId: member.id } }),
    prisma.personaUpdate.deleteMany({ where: { familyMemberId: member.id } }),
    prisma.consent.updateMany({ where: { familyMemberId: member.id, withdrawnAt: null }, data: { withdrawnAt: new Date() } }),
    prisma.familyMember.update({
      where: { id: member.id },
      data: {
        status: "deleted",
        persona: null,
        voice: null,
        avatar: null,
        interview: "[]",
        relation: "",
        ttsModel: null,
        // A published character is announced as "moved away" once; otherwise nothing to say.
        farewellShownAt: member.characterId ? null : new Date(),
        calledAs: member.characterId ? member.calledAs : "",
        characterId: null,
      },
    }),
    ...(member.characterId ? [prisma.character.deleteMany({ where: { id: member.characterId } })] : []),
  ]);
  await audit({ action: "family_member_deleted", actor, familyMemberId: member.id });
}

/** For the user's home screen: a calm one-time note, then the last name is forgotten too. */
export async function takeFarewells(userId: string): Promise<string[]> {
  const rows = await prisma.familyMember.findMany({ where: { userId, status: "deleted", farewellShownAt: null } });
  if (rows.length === 0) return [];
  await prisma.familyMember.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { farewellShownAt: new Date(), calledAs: "" } });
  return rows.filter((r) => r.calledAs).map((r) => `村の${r.calledAs}は、村から引っ越していきました。これまでたくさんお話ししてくれて、ありがとう。`);
}
