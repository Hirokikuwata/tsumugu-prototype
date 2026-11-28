import "server-only";
import { randomBytes } from "node:crypto";
import type { StoredFile } from "@prisma/client";
import { prisma } from "../db";
import { getAdapter } from "./adapters";
import type { StoredFileKind } from "./types";

export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

const ALLOWED_MIME: Record<"audio" | "image", RegExp> = {
  audio: /^audio\/(wav|x-wav|wave|webm|ogg|mp4|mpeg|aac)(;.*)?$/,
  image: /^image\/(jpeg|png|webp|heic)$/,
};

export function isAllowedMime(kind: StoredFileKind, mimeType: string): boolean {
  return (kind === "photo" ? ALLOWED_MIME.image : ALLOWED_MIME.audio).test(mimeType);
}

export async function saveFile(args: {
  familyMemberId: string | null;
  kind: StoredFileKind;
  data: Uint8Array;
  mimeType: string;
}): Promise<StoredFile> {
  const key = `${args.kind}/${randomBytes(16).toString("hex")}`;
  await getAdapter("storage").put(key, args.data);
  return prisma.storedFile.create({
    data: { familyMemberId: args.familyMemberId, kind: args.kind, storageKey: key, mimeType: args.mimeType, bytes: args.data.byteLength },
  });
}

export async function readStoredFile(id: string): Promise<{ file: StoredFile; data: Uint8Array } | null> {
  const file = await prisma.storedFile.findUnique({ where: { id } });
  if (!file) return null;
  const data = await getAdapter("storage").get(file.storageKey);
  return data ? { file, data } : null;
}

/** Delete the bytes first, then the row, so a failure never leaves orphaned bytes unlisted. */
export async function deleteStoredFile(id: string): Promise<void> {
  const file = await prisma.storedFile.findUnique({ where: { id } });
  if (!file) return;
  await getAdapter("storage").delete(file.storageKey);
  await prisma.storedFile.delete({ where: { id } }).catch(() => undefined);
}

export async function deleteFilesOf(familyMemberId: string, kinds?: StoredFileKind[]): Promise<number> {
  const files = await prisma.storedFile.findMany({
    where: { familyMemberId, ...(kinds ? { kind: { in: kinds } } : {}) },
  });
  for (const f of files) await deleteStoredFile(f.id);
  return files.length;
}

export async function latestFile(familyMemberId: string, kind: StoredFileKind): Promise<StoredFile | null> {
  return prisma.storedFile.findFirst({ where: { familyMemberId, kind }, orderBy: { createdAt: "desc" } });
}

/**
 * PHOTO_RETENTION_HOURS > 0 keeps setup photos for a while; there is no background
 * job, so expired photos are purged whenever a family route runs.
 */
export async function purgeExpiredPhotos(now: Date = new Date()): Promise<number> {
  const hours = Number(process.env.PHOTO_RETENTION_HOURS ?? "0");
  if (!Number.isFinite(hours) || hours <= 0) return 0;
  const old = await prisma.storedFile.findMany({ where: { kind: "photo", createdAt: { lt: new Date(now.getTime() - hours * 3_600_000) } } });
  for (const f of old) await deleteStoredFile(f.id);
  return old.length;
}
