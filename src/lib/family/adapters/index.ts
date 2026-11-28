/**
 * Adapter registry. Every external service the family bridge uses goes through here,
 * so the whole flow runs with mocks when no API key is set (and in tests).
 */
import "server-only";
import { MockAvatarGenerator, type AvatarGenerator } from "./avatar";
import { GeminiAvatarGenerator } from "./gemini-avatar";
import { isApiBudgetExhausted } from "../../budget";
import { isLiveMode } from "../../llm";
import { LlmPersonaGenerator } from "./llm-persona-generator";
import { MockPersonaGenerator, type PersonaGenerator } from "./persona-generator";
import { LocalFileStorage, storageRoot, type StorageAdapter } from "./storage";
import type { VoiceRef } from "../types";
import { GeminiVoiceProvider } from "./gemini-voice";
import { MockVoiceProvider, type VoiceProvider } from "./voice";

interface FamilyAdapters {
  voice: VoiceProvider;
  avatar: AvatarGenerator;
  persona: PersonaGenerator;
  storage: StorageAdapter;
}

type Factory = { [K in keyof FamilyAdapters]: () => FamilyAdapters[K] };

const env = (name: string): string | undefined => process.env[name]?.trim() || undefined;

/** "gemini" when a Gemini key exists (and the daily API budget is not used up); otherwise "mock". */
function providerChoice(variable: string): "gemini" | "mock" {
  const v = env(variable)?.toLowerCase();
  if (v === "mock" || isApiBudgetExhausted()) return "mock";
  return env("GEMINI_API_KEY") ? "gemini" : "mock";
}

function storeMode(): "stored" | "stateless" {
  return env("VOICE_STORE_MODE") === "stateless" ? "stateless" : "stored";
}

const factories: Factory = {
  voice: () => (providerChoice("FAMILY_VOICE_PROVIDER") === "gemini" ? new GeminiVoiceProvider(storeMode()) : new MockVoiceProvider()),
  avatar: () => (providerChoice("FAMILY_AVATAR_PROVIDER") === "gemini" ? new GeminiAvatarGenerator() : new MockAvatarGenerator()),
  persona: () => (isLiveMode() ? new LlmPersonaGenerator() : new MockPersonaGenerator()),
  storage: () => new LocalFileStorage(storageRoot()),
};

/** true when speech is synthesized with Gemini (not the silent mock). */
export function isVoiceSynthesisEnabled(): boolean {
  return providerChoice("FAMILY_VOICE_PROVIDER") === "gemini";
}

let overrides: Partial<FamilyAdapters> = {};

/** Tests can swap any adapter (e.g. a MockVoiceProvider whose calls they inspect). */
export function setFamilyAdaptersForTest(next: Partial<FamilyAdapters>): void {
  overrides = next;
}

export function getAdapter<K extends keyof FamilyAdapters>(key: K): FamilyAdapters[K] {
  return (overrides[key] as FamilyAdapters[K] | undefined) ?? factories[key]();
}

/**
 * The provider that owns an existing voice. Deletion must reach the provider that
 * created the voice even if the configured provider changed since.
 */
export function voiceProviderFor(ref: VoiceRef): VoiceProvider {
  if (overrides.voice) return overrides.voice;
  return ref.provider === "gemini" ? new GeminiVoiceProvider(storeMode()) : new MockVoiceProvider();
}
