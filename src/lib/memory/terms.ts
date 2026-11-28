/**
 * Lightweight term extraction for Japanese/English text.
 * Kanji/Katakana runs are split into bigrams; Latin words are kept whole.
 * Pure hiragana runs are ignored because they are mostly particles and inflections.
 */
export function extractTerms(text: string): Set<string> {
  const norm = text.normalize("NFKC").toLowerCase();
  const terms = new Set<string>();
  const runs = norm.match(/[\p{Script=Han}\p{Script=Katakana}ー々]+|[a-z0-9]+/gu) ?? [];
  for (const run of runs) {
    if (/^[a-z0-9]+$/.test(run)) {
      if (run.length >= 2) terms.add(run);
      continue;
    }
    const chars = Array.from(run);
    if (chars.length === 1) {
      terms.add(run);
      continue;
    }
    for (let i = 0; i < chars.length - 1; i++) terms.add(`${chars[i]}${chars[i + 1]}`);
  }
  return terms;
}

/** Jaccard similarity of term sets; used to avoid saving duplicate memories. */
export function similarity(a: string, b: string): number {
  const ta = extractTerms(a);
  const tb = extractTerms(b);
  if (ta.size === 0 || tb.size === 0) return normalizeForCompare(a) === normalizeForCompare(b) ? 1 : 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}

export function normalizeForCompare(text: string): string {
  return text.normalize("NFKC").replace(/[\s、。！？!?,.「」『』（）()・]/g, "").toLowerCase();
}
