/**
 * Split a (possibly still streaming) character line into short "pages" for the
 * speech bubble. A complete sentence that would overflow the current page starts
 * a new page, so pages that have been closed never change while text streams in.
 */
const SENTENCE = /[^。！？!?\n]*(?:[。！？!?]+|\n|$)/g;
const TERMINATOR = /[。！？!?]/;

export function splitIntoPages(text: string, maxChars = 34): string[] {
  const pages: string[] = [];
  let current = "";
  for (const match of text.matchAll(SENTENCE)) {
    const raw = match[0];
    if (!raw) continue;
    const sentence = raw.replace(/\n/g, "");
    const complete = /[。！？!?\n]$/.test(raw);
    if (complete && current && Array.from(current + sentence).length > maxChars) {
      pages.push(current.trim());
      current = "";
    }
    current += sentence;
  }
  if (current.trim()) pages.push(current.trim());
  return pages;
}

/** A page is final when a later page exists or the stream has finished. */
export function isPageFinal(pageIndex: number, pageCount: number, streamDone: boolean): boolean {
  return pageIndex < pageCount - 1 || streamDone;
}

/**
 * Number of characters in `page` up to its last complete sentence. While streaming,
 * only this prefix is revealed so a sentence never jumps to the next page mid-reveal.
 */
export function completePrefixLength(page: string): number {
  const chars = Array.from(page);
  for (let i = chars.length - 1; i >= 0; i--) {
    if (TERMINATOR.test(chars[i] ?? "")) {
      let end = i + 1;
      while (end < chars.length && TERMINATOR.test(chars[end] ?? "")) end++;
      return end;
    }
  }
  return 0;
}
