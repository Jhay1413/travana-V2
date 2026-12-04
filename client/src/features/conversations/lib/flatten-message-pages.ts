import type { SsMessage } from "../api/messages.api";

/** All messages of the loaded pages, each id once (a refetch can overlap two pages); the first occurrence wins. */
export function flattenMessagePages(pages: readonly { items: readonly SsMessage[] }[]): SsMessage[] {
  const seen = new Set<string>();
  const out: SsMessage[] = [];
  for (const page of pages) {
    for (const m of page.items) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      out.push(m);
    }
  }
  return out;
}
