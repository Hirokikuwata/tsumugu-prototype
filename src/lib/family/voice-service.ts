/**
 * Family character voice: synthesis for the cascade engine, cached backchannels,
 * per-turn latency/cost metrics and voice expiry.
 */
import "server-only";
import type { FamilyMember } from "@prisma/client";
import { prisma } from "../db";
import { getAdapter } from "./adapters";
import { pcm16ToWav, pcmDurationSeconds } from "./audio";
import { deleteFilesOf, saveFile } from "./files";
import { parseJson, voiceRefSchema, type VoiceRef } from "./types";

const BACKCHANNELS = ["うんうん。", "へえ。", "なるほどね。", "そっかそっか。"];

/** Hourly output-audio prices (USD) from the requirements; override with env when they change. */
function hourlyUsd(model: string): number {
  const flash = Number(process.env.TTS_USD_PER_HOUR_FLASH ?? "1.6");
  const lite = Number(process.env.TTS_USD_PER_HOUR_LITE ?? "1.1");
  return model.includes("lite") ? lite : flash;
}

/** The usable voice of a member, or null (no consent, no voice, expired). */
export async function usableVoice(member: FamilyMember): Promise<VoiceRef | null> {
  const voice = parseJson(member.voice, voiceRefSchema);
  if (!voice) return null;
  if (new Date(voice.expiresAt).getTime() <= Date.now()) return null;
  const consent = await prisma.consent.findFirst({ where: { familyMemberId: member.id, withdrawnAt: null }, orderBy: { agreedAt: "desc" } });
  return consent?.voice ? voice : null;
}

export interface SynthResult {
  wav: Uint8Array;
  seconds: number;
}

/** Synthesize one sentence with any voice. Returns null when the provider produced no audio (e.g. mock). */
export async function synthesizeVoiceWav(voice: VoiceRef, text: string): Promise<SynthResult | null> {
  const parts: Uint8Array[] = [];
  let rate = 24_000;
  for await (const chunk of getAdapter("voice").synthesizeStream({ voice, text })) {
    parts.push(chunk.pcm);
    rate = chunk.sampleRate;
  }
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  if (total === 0) return null;
  const pcm = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    pcm.set(p, offset);
    offset += p.byteLength;
  }
  return { wav: pcm16ToWav(pcm, rate), seconds: pcmDurationSeconds(total, rate) };
}

/** Synthesize one sentence in a family member's voice. */
export async function synthesizeWav(member: FamilyMember, voice: VoiceRef, text: string): Promise<SynthResult | null> {
  const result = await synthesizeVoiceWav(member.ttsModel ? { ...voice, model: member.ttsModel } : voice, text);
  if (result) await touchVoice(member, voice);
  return result;
}

/** Stored voices expire one year after last use; keep our copy of the date in step (at most daily). */
async function touchVoice(member: FamilyMember, voice: VoiceRef): Promise<void> {
  if (voice.kind !== "stored") return;
  const next = Date.now() + 365 * 86_400_000;
  if (next - new Date(voice.expiresAt).getTime() < 86_400_000) return;
  await prisma.familyMember.update({ where: { id: member.id }, data: { voice: JSON.stringify({ ...voice, expiresAt: new Date(next).toISOString() }) } });
}

/** Pre-synthesize short backchannels so they can play the moment the user stops talking. */
export async function cacheBackchannels(member: FamilyMember): Promise<number> {
  const voice = await usableVoice(member);
  await deleteFilesOf(member.id, ["backchannel"]);
  if (!voice) return 0;
  let n = 0;
  for (const text of BACKCHANNELS) {
    try {
      const r = await synthesizeWav(member, voice, text);
      if (!r) continue;
      await saveFile({ familyMemberId: member.id, kind: "backchannel", data: r.wav, mimeType: "audio/wav" });
      n++;
    } catch (e) {
      console.warn("[family] backchannel synthesis failed", e instanceof Error ? e.message : e);
    }
  }
  return n;
}

export async function recordVoiceTurn(args: {
  userId: string;
  characterId: string;
  engine: string;
  ttsModel: string;
  firstAudioMs: number | null;
  totalMs: number;
  synthesizedSeconds: number;
}): Promise<void> {
  console.info(
    `[voice-turn] character=${args.characterId} engine=${args.engine} model=${args.ttsModel} first_audio_ms=${args.firstAudioMs ?? "-"} total_ms=${args.totalMs} synthesized_sec=${args.synthesizedSeconds.toFixed(2)}`,
  );
  try {
    await prisma.voiceTurnMetric.create({ data: args });
  } catch (e) {
    console.error("[voice-turn] failed to record", e);
  }
}

/** Monthly synthesized audio and estimated cost for one user (UTC month). */
export async function monthlyVoiceCost(userId: string, month: Date = new Date()) {
  const start = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1));
  const end = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1));
  const rows = await prisma.voiceTurnMetric.findMany({ where: { userId, createdAt: { gte: start, lt: end } } });
  const seconds = rows.reduce((s, r) => s + r.synthesizedSeconds, 0);
  const usd = rows.reduce((s, r) => s + (r.synthesizedSeconds / 3600) * hourlyUsd(r.ttsModel), 0);
  const withFirst = rows.filter((r) => r.firstAudioMs !== null);
  return {
    month: start.toISOString().slice(0, 7),
    turns: rows.length,
    synthesizedSeconds: Math.round(seconds * 10) / 10,
    estimatedUsd: Math.round(usd * 1e6) / 1e6,
    avgFirstAudioMs: withFirst.length ? Math.round(withFirst.reduce((s, r) => s + (r.firstAudioMs ?? 0), 0) / withFirst.length) : null,
  };
}
