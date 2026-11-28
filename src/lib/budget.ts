/**
 * Cap on Gemini API calls per rolling 24 hours for a public demo
 * (DAILY_API_CALL_LIMIT; empty or 0 = no cap). Every outgoing Gemini request (chat,
 * extraction, TTS, photo reading) counts as one. Once the cap is reached the app falls
 * back to Demo Mode (template replies, browser voice) until old calls leave the window.
 *
 * Counted in memory: the public demo runs as a single instance, and its SQLite database
 * is reset on restart anyway. Also set a quota or budget on the API key itself.
 */

const WINDOW_MS = 86_400_000;
const calls: number[] = [];

export function getDailyApiCallLimit(raw: string | undefined = process.env.DAILY_API_CALL_LIMIT): number | null {
  const n = Number.parseInt(raw?.trim() ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function prune(now: number): void {
  while (calls.length > 0 && calls[0]! <= now - WINDOW_MS) calls.shift();
}

/** Call right before each Gemini request. */
export function recordApiCall(now: number = Date.now()): void {
  if (getDailyApiCallLimit() === null) return;
  prune(now);
  calls.push(now);
}

export function isApiBudgetExhausted(now: number = Date.now()): boolean {
  const limit = getDailyApiCallLimit();
  if (limit === null) return false;
  prune(now);
  return calls.length >= limit;
}

/** Tests only. */
export function resetApiBudgetForTest(): void {
  calls.length = 0;
}
