/**
 * Gemini voice replication (Voices API + Interactions API).
 * Checked against https://aistudio.google.com/docs/voice-replication and
 * https://aistudio.google.com/api-reference/voices on 2026-11-18:
 *   POST   /v1beta/voices            { store, voice: { type: "replicated", model, display_name, replicated: { source_audio, consent_audio } } }
 *   POST   /v1beta/interactions      { model, input, response_format: { type: "audio" }, generation_config: { speech_config: [{ voice }] } }
 *   DELETE /v1beta/voices/{id}       (stored voices only; stateless keys expire after 7 days)
 * Response field names are read defensively because the REST shapes are only partly documented.
 */
import "server-only";
import { recordApiCall } from "../../budget";
import { TARGET_SAMPLE_RATE } from "../audio";
import type { VoiceRef } from "../types";
import { VoiceLimitError, type AudioChunk, type CreateVoiceInput, type VoiceProvider } from "./voice";

const YEAR_MS = 365 * 86_400_000;
const WEEK_MS = 7 * 86_400_000;

const b64 = (data: Uint8Array): string => Buffer.from(data).toString("base64");

function baseUrl(): string {
  return (process.env.GEMINI_NATIVE_BASE_URL?.trim() || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
}

function apiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  return key;
}

async function call(path: string, init: RequestInit & { timeoutMs?: number }): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 30_000);
  recordApiCall();
  try {
    return await fetch(`${baseUrl()}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey(), ...(init.headers ?? {}) },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/** Accept both the bare Voice resource and wrapped variants ({ voice } / { replicated_voice }). */
export function parseCreatedVoice(raw: unknown): { id?: string; key?: string; expireTime?: string } {
  const top = obj(raw);
  for (const v of [top, obj(top.voice), obj(top.replicated_voice), obj(top.replicatedVoice)]) {
    const id = str(v.id) ?? str(v.name)?.replace(/^voices\//, "");
    const key = str(v.key);
    if (id || key) return { id, key, expireTime: str(v.expire_time) ?? str(v.expireTime) };
  }
  return {};
}

/** Find the audio in an Interactions response (REST steps[] or SDK-style output_audio). */
export function extractAudio(raw: unknown): { data: string; mimeType: string } | null {
  const top = obj(raw);
  const direct = obj(top.output_audio ?? top.outputAudio);
  if (str(direct.data)) return { data: direct.data as string, mimeType: str(direct.mime_type) ?? str(direct.mimeType) ?? "audio/pcm" };
  const steps = Array.isArray(top.steps) ? top.steps : Array.isArray(top.outputs) ? top.outputs : [];
  let found: { data: string; mimeType: string } | null = null;
  for (const step of steps) {
    const s = obj(step);
    const contents = Array.isArray(s.content) ? s.content : [s];
    for (const c of contents) {
      const item = obj(c);
      if (item.type === "audio" && str(item.data)) found = { data: item.data as string, mimeType: str(item.mime_type) ?? str(item.mimeType) ?? "audio/pcm" };
    }
  }
  return found;
}

/** Convert WAV or raw L16 PCM into an AudioChunk. */
export function toPcmChunk(bytes: Uint8Array, mimeType: string): AudioChunk {
  if (mimeType.includes("wav") || (bytes.length > 44 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF")) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { pcm: bytes.slice(44), sampleRate: v.getUint32(24, true) || TARGET_SAMPLE_RATE };
  }
  const rate = Number(/rate=(\d+)/.exec(mimeType)?.[1] ?? TARGET_SAMPLE_RATE);
  return { pcm: bytes, sampleRate: rate };
}

async function errorText(res: Response): Promise<string> {
  return (await res.text().catch(() => "")).slice(0, 400);
}

export class GeminiVoiceProvider implements VoiceProvider {
  readonly name = "gemini" as const;

  constructor(private readonly store: "stored" | "stateless" = "stored") {}

  async createReplicatedVoice(input: CreateVoiceInput): Promise<VoiceRef> {
    const res = await call("/voices", {
      method: "POST",
      timeoutMs: 60_000,
      body: JSON.stringify({
        store: this.store === "stored",
        voice: {
          type: "replicated",
          model: input.model,
          display_name: input.displayName,
          language_code: input.locale,
          replicated: {
            source_audio: { mime_type: input.sourceMimeType, data: b64(input.sourceAudio) },
            consent_audio: { mime_type: input.consentMimeType, data: b64(input.consentAudio) },
          },
        },
      }),
    });
    if (!res.ok) {
      const detail = await errorText(res);
      if (res.status === 429 || /limit|quota|maximum|exceed/i.test(detail)) throw new VoiceLimitError(`voices: ${res.status} ${detail}`);
      throw new Error(`voices: ${res.status} ${detail}`);
    }
    const created = parseCreatedVoice(await res.json());
    const now = new Date();
    const id = created.id ?? created.key;
    if (!id) throw new Error("voices: response had no voice id or key");
    return {
      provider: "gemini",
      kind: created.id ? "stored" : "stateless",
      id,
      model: input.model,
      createdAt: now.toISOString(),
      expiresAt: created.expireTime ?? new Date(now.getTime() + (created.id ? YEAR_MS : WEEK_MS)).toISOString(),
    };
  }

  async *synthesizeStream(input: { voice: VoiceRef; text: string; styleHint?: string }): AsyncIterable<AudioChunk> {
    const res = await call("/interactions", {
      method: "POST",
      timeoutMs: 30_000,
      body: JSON.stringify({
        model: input.voice.model,
        input: [
          {
            type: "user_input",
            content: [
              {
                type: "text",
                text: input.text,
                ...(input.styleHint ? { annotations: [{ type: "speech_metadata", style: input.styleHint }] } : {}),
              },
            ],
          },
        ],
        response_format: { type: "audio" },
        generation_config: { speech_config: [{ voice: input.voice.id }] },
      }),
    });
    if (!res.ok) throw new Error(`interactions: ${res.status} ${await errorText(res)}`);
    const audio = extractAudio(await res.json());
    if (!audio) throw new Error("interactions: no audio in response");
    yield toPcmChunk(new Uint8Array(Buffer.from(audio.data, "base64")), audio.mimeType);
  }

  async deleteVoice(voice: VoiceRef): Promise<void> {
    if (voice.provider !== "gemini" || voice.kind !== "stored") return; // stateless keys expire on their own
    const res = await call(`/voices/${encodeURIComponent(voice.id)}`, { method: "DELETE" });
    if (!res.ok && res.status !== 404) throw new Error(`delete voice: ${res.status} ${await errorText(res)}`);
  }
}
