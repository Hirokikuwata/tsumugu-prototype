import { prisma } from "../db";

type AuditAction =
  | "family_member_deleted"
  | "consent_withdrawn"
  | "voice_deleted"
  | "voice_chosen"
  | "source_audio_deleted"
  | "photo_deleted";

/** Record only when and who. Never store the content that was deleted. */
export async function audit(args: { action: AuditAction; actor: "family" | "user" | "system"; familyMemberId?: string; scopes?: string }): Promise<void> {
  await prisma.auditLog.create({ data: args });
}
