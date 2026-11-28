import type { VoiceRef } from "../types";

export interface AudioChunk {
  /** Raw PCM (16-bit little-endian, mono) at `sampleRate`. */
  pcm: Uint8Array;
  sampleRate: number;
}

export interface CreateVoiceInput {
  sourceAudio: Uint8Array;
  sourceMimeType: string;
  consentAudio: Uint8Array;
  consentMimeType: string;
  locale: "ja-JP";
  displayName: string;
  model: string;
}

export interface VoiceProvider {
  readonly name: "gemini" | "mock";
  createReplicatedVoice(input: CreateVoiceInput): Promise<VoiceRef>;
  /** Yields nothing when no audio can be produced (the client then uses its default voice). */
  synthesizeStream(input: { voice: VoiceRef; text: string; styleHint?: string }): AsyncIterable<AudioChunk>;
  deleteVoice(voice: VoiceRef): Promise<void>;
}

export class VoiceLimitError extends Error {
  constructor(message = "voice limit reached") {
    super(message);
    this.name = "VoiceLimitError";
  }
}

const YEAR_MS = 365 * 86_400_000;

/**
 * Mock provider: no network, no audio. Records calls so tests can check that
 * deletion really asks the provider to delete the stored voice.
 */
export class MockVoiceProvider implements VoiceProvider {
  readonly name = "mock" as const;
  readonly created: VoiceRef[] = [];
  readonly deleted: string[] = [];
  private counter = 0;

  async createReplicatedVoice(input: CreateVoiceInput): Promise<VoiceRef> {
    const now = new Date();
    const ref: VoiceRef = {
      provider: "mock",
      kind: "stored",
      id: `mock-voice-${now.getTime()}-${this.counter++}`,
      model: input.model,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + YEAR_MS).toISOString(),
    };
    this.created.push(ref);
    return ref;
  }

  // eslint-disable-next-line require-yield, @typescript-eslint/no-unused-vars
  async *synthesizeStream(_input: { voice: VoiceRef; text: string; styleHint?: string }): AsyncIterable<AudioChunk> {
    return;
  }

  async deleteVoice(voice: VoiceRef): Promise<void> {
    this.deleted.push(voice.id);
  }
}
