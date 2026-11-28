/**
 * The measured samples of the prebuilt voices, written by scripts/build-voice-catalog.ts
 * to public/voice-samples/ (catalog.json + one WAV per voice). Generated, not committed:
 * without it, match mode has no candidates and characters use the device voice.
 */
import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { PREBUILT_VOICES, type PrebuiltVoiceName } from "@/config/family/prebuilt-voices";
import { rankVoices, type VoiceFeatures } from "./voice-features";

const CATALOG_DIR = path.join(process.cwd(), "public", "voice-samples");

const featuresSchema = z.object({
  pitch: z.number(),
  pitchRange: z.number(),
  brightness: z.number(),
  rate: z.number(),
  voicedSec: z.number(),
});

const catalogSchema = z.object({
  model: z.string(),
  text: z.string(),
  createdAt: z.string(),
  voices: z.array(z.object({ name: z.string(), features: featuresSchema, file: z.string() })),
});
export type VoiceCatalog = z.infer<typeof catalogSchema>;

export interface VoiceCandidate {
  name: PrebuiltVoiceName;
  trait: string;
  sampleUrl: string;
  distance: number;
}

export async function loadCatalog(dir = CATALOG_DIR): Promise<VoiceCatalog | null> {
  try {
    const parsed = catalogSchema.safeParse(JSON.parse(await readFile(path.join(dir, "catalog.json"), "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The closest prebuilt voices to the measured recording (only names we know). */
export function candidatesFrom(catalog: VoiceCatalog, features: VoiceFeatures, n = 3): VoiceCandidate[] {
  const known = new Map<string, string>(PREBUILT_VOICES.map((v) => [v.name, v.trait]));
  const usable = catalog.voices.filter((v) => known.has(v.name));
  return rankVoices(features, usable, n).map((v) => ({
    name: v.name as PrebuiltVoiceName,
    trait: known.get(v.name)!,
    sampleUrl: `/voice-samples/${v.file}`,
    distance: Math.round(v.distance * 100) / 100,
  }));
}
