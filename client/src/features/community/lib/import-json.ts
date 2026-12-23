import type { CommunityImportOutcome, CommunityImportResult, CommunityImportRow } from "../types";

/** The most deals one file selection may hold (sent in small batches, so the server cap of 50 per request is never hit). */
export const MAX_IMPORT_DEALS = 500;

/** Deals per request: small enough that progress moves every few seconds. */
export const IMPORT_BATCH_SIZE = 3;

export interface ImportFileText {
  name: string;
  text: string;
}

export type CombineResult = { ok: true; deals: unknown[] } | { ok: false; error: string };

function dealsOf(parsed: unknown): unknown[] | null {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    const inner = (parsed as { deals?: unknown }).deals;
    if (Array.isArray(inner)) return inner;
    return [parsed];
  }
  return null;
}

/** Parses every file (object, array or { deals }) and joins the deals; stops at the first bad file or when over the limit. */
export function combineImportFiles(files: ImportFileText[]): CombineResult {
  const deals: unknown[] = [];
  for (const file of files) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(file.text);
    } catch {
      return { ok: false, error: `${file.name} is not valid JSON.` };
    }
    const found = dealsOf(parsed);
    if (!found) return { ok: false, error: `${file.name} must hold a deal, a list of deals or { "deals": [...] }.` };
    deals.push(...found);
  }
  if (deals.length === 0) return { ok: false, error: "No deals found in the selected file(s)." };
  if (deals.length > MAX_IMPORT_DEALS) {
    return { ok: false, error: `${deals.length} deals selected. Import at most ${MAX_IMPORT_DEALS} at a time.` };
  }
  return { ok: true, deals };
}

/** Splits the deals into consecutive groups of at most `size`. */
export function chunkDeals<T>(deals: T[], size: number = IMPORT_BATCH_SIZE): T[][] {
  const step = Math.max(1, Math.floor(size));
  const chunks: T[][] = [];
  for (let i = 0; i < deals.length; i += step) chunks.push(deals.slice(i, i + step));
  return chunks;
}

/** One batch's answer with every row index moved by `offset` (the batch's start in the whole list). */
export function offsetImportResult(result: CommunityImportResult, offset: number): CommunityImportResult {
  return { totals: result.totals, results: result.results.map((r) => ({ ...r, index: r.index + offset })) };
}

/** A batch that never got an answer: every deal in it is a failed row carrying the error. */
export function failedBatchResult(offset: number, count: number, error: string): CommunityImportResult {
  const results: CommunityImportRow[] = Array.from({ length: count }, (_, i) => ({
    index: offset + i,
    externalId: null,
    title: null,
    outcome: "failed",
    error,
    warnings: [],
  }));
  return { results, totals: { received: count, created: 0, updated: 0, ignored: 0, failed: count } };
}

/** Joins batch results (already offset) into one result: rows in index order, totals summed. */
export function mergeImportResults(parts: CommunityImportResult[]): CommunityImportResult {
  const totals = { received: 0, created: 0, updated: 0, ignored: 0, failed: 0 };
  const results: CommunityImportRow[] = [];
  for (const part of parts) {
    totals.received += part.totals.received;
    totals.created += part.totals.created;
    totals.updated += part.totals.updated;
    totals.ignored += part.totals.ignored;
    totals.failed += part.totals.failed;
    results.push(...part.results);
  }
  results.sort((a, b) => a.index - b.index);
  return { results, totals };
}

/** Failed rows first, then the rest in file order. */
export function sortImportRows(rows: CommunityImportRow[]): CommunityImportRow[] {
  return [...rows].sort((a, b) => Number(b.outcome === "failed") - Number(a.outcome === "failed") || a.index - b.index);
}

export function importRowTitle(row: CommunityImportRow): string {
  return row.title?.trim() || `Deal ${row.index + 1}`;
}

export const IMPORT_OUTCOME_LABEL: Record<CommunityImportOutcome, string> = {
  created: "Created",
  updated: "Updated",
  ignored: "Ignored",
  failed: "Failed",
};

/** "3 created · 1 updated · 1 failed" (zero counts left out). */
export function importTotalsText(totals: CommunityImportResult["totals"]): string {
  const parts = (["created", "updated", "ignored", "failed"] as const).filter((k) => totals[k] > 0).map((k) => `${totals[k]} ${k}`);
  return parts.length ? parts.join(" · ") : "Nothing imported";
}
