import { describe, it, expect } from "vitest";
import { planCoverMove, type CoverRow } from "./quote-image-cover";

const rows: CoverRow[] = [
  { id: "1", url: "a", position: 0, isPrimary: true },
  { id: "2", url: "b", position: 1, isPrimary: false },
  { id: "3", url: "c", position: 2, isPrimary: null },
  { id: "4", url: "d", position: 3, isPrimary: false },
];

function apply(list: CoverRow[], updates: NonNullable<ReturnType<typeof planCoverMove>>): CoverRow[] {
  const byId = new Map(updates.map((u) => [u.id, u]));
  return list
    .map((row) => (byId.has(row.id) ? { ...row, ...byId.get(row.id)! } : row))
    .sort((x, y) => x.position - y.position);
}

describe("planCoverMove", () => {
  it("moves the chosen image to the front as the only primary, keeping the others in order", () => {
    const result = apply(rows, planCoverMove(rows, "c")!);
    expect(result.map((r) => r.url)).toEqual(["c", "a", "b", "d"]);
    expect(result.map((r) => r.isPrimary)).toEqual([true, false, false, false]);
    expect(result.map((r) => r.position)).toEqual([0, 1, 2, 3]);
  });

  it("only returns the rows that change (the tail after the moved image is untouched)", () => {
    const updates = planCoverMove(rows, "b")!;
    expect(updates.map((u) => u.id).sort()).toEqual(["1", "2"]);
  });

  it("is a no-op for an image that is already the front primary", () => {
    expect(planCoverMove(rows, "a")).toEqual([]);
  });

  it("returns null when the quote has no image with that url", () => {
    expect(planCoverMove(rows, "zzz")).toBeNull();
  });

  it("resolves a url on several rows to the first of them", () => {
    const dup: CoverRow[] = [...rows, { id: "5", url: "b", position: 4, isPrimary: false }];
    const result = apply(dup, planCoverMove(dup, "b")!);
    expect(result.map((r) => r.id)).toEqual(["2", "1", "3", "4", "5"]);
    expect(result.filter((r) => r.isPrimary).map((r) => r.id)).toEqual(["2"]);
  });
});
