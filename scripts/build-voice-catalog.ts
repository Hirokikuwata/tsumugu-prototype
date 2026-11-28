/**
 * Make the sample of every Gemini prebuilt voice and measure it, for "match" mode:
 *
 *   npm run voices:catalog                 # all 30 voices (skips ones already made)
 *   npm run voices:catalog -- --force      # remake all
 *   npm run voices:catalog -- --only Kore,Puck
 *
 * Writes public/voice-samples/<Name>.wav and catalog.json. Uses GEMINI_API_KEY from
 * .env: 30 short syntheses with the TTS model in GEMINI_TTS_MODEL (Flash-Lite by default).
 * Requests are spaced to stay under the per-minute limit (VOICE_CATALOG_RPM, default 9),
 * and a 429 waits for the time the API asks for, then retries.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import { PREBUILT_VOICES, VOICE_CATALOG_SAMPLE_TEXT } from "../src/config/family/prebuilt-voices";
import { GeminiVoiceProvider } from "../src/lib/family/adapters/gemini-voice";
import { pcm16ToWav } from "../src/lib/family/audio";
import { extractVoiceFeatures } from "../src/lib/family/voice-features";
import type { VoiceCatalog } from "../src/lib/family/voice-catalog";

const root = path.resolve(import.meta.dirname, "..");
loadEnvConfig(root, true, { info: () => {}, error: console.error });

const dir = path.join(root, "public", "voice-samples");
const args = process.argv.slice(2);
const force = args.includes("--force");
const onlyArg = args[args.indexOf("--only") + 1];
const only = args.includes("--only") && onlyArg ? new Set(onlyArg.split(",").map((s) => s.trim())) : null;
const model = process.env.GEMINI_TTS_MODEL?.trim() || "gemini-3.8-flash-lite-tts";

if (!process.env.GEMINI_API_KEY?.trim()) {
  console.error("GEMINI_API_KEY が .env にありません。");
  process.exit(1);
}

const rpm = Math.max(1, Number(process.env.VOICE_CATALOG_RPM ?? "9") || 9);
const gapMs = Math.ceil(60_000 / rpm);
const MAX_TRIES = 4;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** "Please retry in 42s" → 42000 ms (plus a little); null when it is not a rate limit. */
function retryAfterMs(message: string): number | null {
  if (!/\b429\b|rate limit|too_many_requests/i.test(message)) return null;
  const sec = Number(/retry in (\d+(?:\.\d+)?)s/i.exec(message)?.[1] ?? "60");
  return Math.ceil(sec * 1000) + 2000;
}

function pcmToFloat(pcm: Uint8Array): Float32Array {
  const v = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const out = new Float32Array(Math.floor(pcm.byteLength / 2));
  for (let i = 0; i < out.length; i++) out[i] = v.getInt16(i * 2, true) / 0x8000;
  return out;
}

async function main(): Promise<void> {
  await mkdir(dir, { recursive: true });
  let catalog: VoiceCatalog = { model, text: VOICE_CATALOG_SAMPLE_TEXT, createdAt: new Date().toISOString(), voices: [] };
  try {
    const old = JSON.parse(await readFile(path.join(dir, "catalog.json"), "utf8")) as VoiceCatalog;
    if (!force && old.model === model && old.text === VOICE_CATALOG_SAMPLE_TEXT) catalog = { ...old, voices: old.voices };
  } catch {
    // first run
  }

  const provider = new GeminiVoiceProvider();
  const now = new Date().toISOString();
  for (const v of PREBUILT_VOICES) {
    if (only && !only.has(v.name)) continue;
    if (!force && !only && catalog.voices.some((c) => c.name === v.name)) {
      console.log(`- ${v.name}: あり（スキップ）`);
      continue;
    }
    let lastError = "";
    for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
      const started = Date.now();
      try {
        const parts: Uint8Array[] = [];
        let rate = 24_000;
        for await (const chunk of provider.synthesizeStream({
          voice: { provider: "gemini", kind: "prebuilt", id: v.name, model, createdAt: now, expiresAt: now },
          text: VOICE_CATALOG_SAMPLE_TEXT,
        })) {
          parts.push(chunk.pcm);
          rate = chunk.sampleRate;
        }
        const pcm = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
        let offset = 0;
        for (const p of parts) {
          pcm.set(p, offset);
          offset += p.byteLength;
        }
        const features = extractVoiceFeatures(pcmToFloat(pcm), rate);
        if (!features) throw new Error("声を測れませんでした（音声が短すぎるか無音）");
        const file = `${v.name}.wav`;
        await writeFile(path.join(dir, file), pcm16ToWav(pcm, rate));
        catalog.voices = [...catalog.voices.filter((c) => c.name !== v.name), { name: v.name, features, file }];
        console.log(`✓ ${v.name}（${v.trait}）: 高さ ${features.pitch.toFixed(1)} / 幅 ${features.pitchRange.toFixed(1)} / 明るさ ${Math.round(features.brightness)}Hz`);
        lastError = "";
        await sleep(Math.max(0, gapMs - (Date.now() - started)));
        break;
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        const wait = retryAfterMs(lastError);
        if (wait === null || attempt === MAX_TRIES) break;
        console.log(`… ${v.name}: 回数の上限に達したので ${Math.round(wait / 1000)} 秒待って再試行します（${attempt}/${MAX_TRIES - 1}）`);
        await sleep(wait);
      }
    }
    if (lastError) console.error(`✖ ${v.name}: ${lastError.slice(0, 200)}`);
    // Save after every voice, so an interrupted run keeps what it made.
    await writeFile(path.join(dir, "catalog.json"), `${JSON.stringify({ ...catalog, createdAt: new Date().toISOString() }, null, 2)}\n`);
  }
  console.log(`\n${catalog.voices.length} / ${PREBUILT_VOICES.length} 声の見本があります（${dir}）`);
}

void main();
