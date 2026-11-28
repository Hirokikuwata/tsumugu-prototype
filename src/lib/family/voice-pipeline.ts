import "server-only";
import type { FamilyMember } from "@prisma/client";
import type { ChatStreamEvent } from "../types";
import { getConversationEngine } from "./adapters/engine";
import { takeSentences } from "./chat";
import type { VoiceRef } from "./types";
import { recordVoiceTurn, synthesizeVoiceWav, synthesizeWav } from "./voice-service";

export type AudioClipEvent = Extract<ChatStreamEvent, { type: "audio" }>;

/**
 * Cascade TTS for one turn: each sentence is synthesized as soon as it is complete
 * (in parallel with the rest of the text generation), and clips are sent strictly
 * in order. Measures time to first audio, total time and synthesized seconds.
 * `member` is the family member whose voice is used, or null for a built-in character.
 * granularity "line" synthesizes the whole line in one request instead (Gemini TTS is
 * rate limited per request, e.g. 10 per minute on Tier 1).
 */
export class SentenceVoicer {
  private seq = 0;
  private chain: Promise<void> = Promise.resolve();
  private firstAudioMs: number | null = null;
  private seconds = 0;
  private buffer = "";

  constructor(
    private readonly member: FamilyMember | null,
    private readonly voice: VoiceRef,
    private readonly send: (e: AudioClipEvent) => void,
    private readonly startedAt: number,
    private readonly granularity: "sentence" | "line" = "sentence",
  ) {}

  /** Voicer for a built-in character's fixed prebuilt voice. */
  static forVoice(voice: VoiceRef, send: (e: AudioClipEvent) => void, startedAt: number): SentenceVoicer {
    return new SentenceVoicer(null, voice, send, startedAt, "line");
  }

  /** Synthesize one complete sentence. */
  push(text: string): void {
    const seq = this.seq++;
    const synth = this.member ? synthesizeWav(this.member, this.voice, text) : synthesizeVoiceWav(this.voice, text);
    const pending = synth.catch((e: unknown) => {
      console.warn("[voice] tts failed; client falls back to the default voice", e instanceof Error ? e.message : e);
      return null;
    });
    this.chain = this.chain.then(async () => {
      const r = await pending;
      if (r) {
        this.seconds += r.seconds;
        this.firstAudioMs ??= Date.now() - this.startedAt;
      }
      this.send({ type: "audio", seq, text, data: r ? Buffer.from(r.wav).toString("base64") : null, mime: "audio/wav" });
    });
  }

  /** Streamed text: synthesize each sentence as soon as it is complete. */
  feed(delta: string): void {
    if (this.granularity === "line") {
      this.buffer += delta;
      return;
    }
    const { sentences, rest } = takeSentences(this.buffer + delta);
    this.buffer = rest;
    for (const s of sentences) this.push(s);
  }

  /** Synthesize whatever is left after the stream ended. */
  flush(): void {
    const rest = this.buffer.trim();
    this.buffer = "";
    if (rest) this.push(rest);
  }

  async finish(userId: string, characterId: string): Promise<void> {
    await this.chain;
    await recordVoiceTurn({
      userId,
      characterId,
      engine: getConversationEngine().mode,
      ttsModel: this.member?.ttsModel ?? this.voice.model,
      firstAudioMs: this.firstAudioMs,
      totalMs: Date.now() - this.startedAt,
      synthesizedSeconds: this.seconds,
    });
  }
}
