/**
 * ConversationEngine selection (requirement 5.3).
 *
 * - "cascade" (default): browser speech recognition → text model (lib/family/chat.ts,
 *   sentence by sentence with guardrails) → replicated-voice TTS per sentence.
 * - "live": Gemini Live API. Not available yet: the voice-replication docs (checked
 *   2026-11-18) do not say replicated voices work with Live, and Vertex AI reportedly
 *   needs allow-listing. Requests for "live" fall back to "cascade" with a warning.
 */
type EngineMode = "cascade" | "live";

interface ConversationEngine {
  readonly mode: EngineMode;
}

const CASCADE: ConversationEngine = { mode: "cascade" };

let warned = false;

export function getConversationEngine(): ConversationEngine {
  const requested = process.env.CONVERSATION_ENGINE?.trim().toLowerCase();
  if (requested === "live" && !warned) {
    warned = true;
    console.warn("[family] CONVERSATION_ENGINE=live is not available yet (replicated voices are unverified on the Live API); using cascade.");
  }
  return CASCADE;
}
