import { describe, expect, it } from "vitest";
import {
  chunkDeals,
  combineImportFiles,
  failedBatchResult,
  importRowTitle,
  importTotalsText,
  MAX_IMPORT_DEALS,
  mergeImportResults,
  offsetImportResult,
  sortImportRows,
} from "./import-json";
import type { CommunityImportRow } from "../types";

const file = (name: string, value: unknown) => ({ name, text: typeof value === "string" ? value : JSON.stringify(value) });
const row = (index: number, outcome: CommunityImportRow["outcome"], title: string | null = null): CommunityImportRow => ({
  index,
  externalId: null,
  title,
  outcome,
  warnings: [],
});

describe("combineImportFiles", () => {
  it("accepts an object, an array and { deals } across files", () => {
    const res = combineImportFiles([file("a.json", { id: 1 }), file("b.json", [{ id: 2 }, { id: 3 }]), file("c.json", { deals: [{ id: 4 }] })]);
    expect(res).toEqual({ ok: true, deals: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }] });
  });
  it("names the file that is not valid JSON", () => {
    const res = combineImportFiles([file("ok.json", [{}]), file("bad.json", "{nope")]);
    expect(res).toEqual({ ok: false, error: "bad.json is not valid JSON." });
  });
  it("rejects a file that is not an object or array", () => {
    const res = combineImportFiles([file("n.json", "5")]);
    expect(res.ok).toBe(false);
  });
  it("rejects an empty set", () => {
    expect(combineImportFiles([file("e.json", [])]).ok).toBe(false);
  });
  it("rejects more than the limit without sending", () => {
    const many = Array.from({ length: MAX_IMPORT_DEALS + 1 }, (_, i) => ({ i }));
    const res = combineImportFiles([file("a.json", many.slice(0, 30)), file("b.json", many.slice(30))]);
    expect(res.ok).toBe(false);
    expect(combineImportFiles([file("a.json", many.slice(0, MAX_IMPORT_DEALS))]).ok).toBe(true);
  });
});

describe("batching", () => {
  it("chunks into groups of the given size", () => {
    expect(chunkDeals([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
    expect(chunkDeals([], 3)).toEqual([]);
    expect(chunkDeals(Array.from({ length: 48 }, (_, i) => i)).length).toBe(16);
  });
  it("offsets row indexes and merges totals in whole-list order", () => {
    const a = { results: [row(0, "created"), row(1, "failed")], totals: { received: 2, created: 1, updated: 0, ignored: 0, failed: 1 } };
    const b = { results: [row(0, "updated")], totals: { received: 1, created: 0, updated: 1, ignored: 0, failed: 0 } };
    const merged = mergeImportResults([offsetImportResult(a, 0), offsetImportResult(b, 2)]);
    expect(merged.results.map((r) => [r.index, r.outcome])).toEqual([[0, "created"], [1, "failed"], [2, "updated"]]);
    expect(merged.totals).toEqual({ received: 3, created: 1, updated: 1, ignored: 0, failed: 1 });
  });
  it("marks a whole lost batch as failed rows with the error", () => {
    const lost = failedBatchResult(3, 2, "Network down");
    expect(lost.results.map((r) => [r.index, r.outcome, r.error])).toEqual([[3, "failed", "Network down"], [4, "failed", "Network down"]]);
    expect(lost.totals.failed).toBe(2);
  });
});

describe("sortImportRows / titles / totals", () => {
  it("puts failed rows first and keeps file order otherwise", () => {
    const sorted = sortImportRows([row(0, "created"), row(1, "failed"), row(2, "updated"), row(3, "failed")]);
    expect(sorted.map((r) => r.index)).toEqual([1, 3, 0, 2]);
  });
  it("falls back to Deal N", () => {
    expect(importRowTitle(row(2, "created"))).toBe("Deal 3");
    expect(importRowTitle(row(0, "created", "Bali"))).toBe("Bali");
  });
  it("writes the totals line", () => {
    expect(importTotalsText({ received: 5, created: 3, updated: 1, ignored: 0, failed: 1 })).toBe("3 created · 1 updated · 1 failed");
    expect(importTotalsText({ received: 0, created: 0, updated: 0, ignored: 0, failed: 0 })).toBe("Nothing imported");
  });
});
