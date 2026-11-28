import { EXTRACTION_TURN_INTERVAL } from "../constants";
import { looksLikeTeaching } from "../demo";

/** Decide whether to run memory extraction after this user turn. */
export function shouldExtract(userMessage: string, pendingTurns: number): boolean {
  if (pendingTurns >= EXTRACTION_TURN_INTERVAL) return true;
  if (looksLikeTeaching(userMessage)) return true;
  return userMessage.trim().length >= 40;
}
