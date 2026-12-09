import { describe, expect, it } from "vitest";
import { buildOperators, sharePercents } from "./operators";

const op = (name: string, commission: number, id: string | null = name) => ({ id, name, commission });

describe("sharePercents", () => {
  it("sums to 100", () => {
    expect(sharePercents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(sharePercents([31240, 21860, 11580, 8570, 12490]).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it("is zeros for a zero total", () => {
    expect(sharePercents([0, 0])).toEqual([0, 0]);
    expect(sharePercents([])).toEqual([]);
  });
});

describe("buildOperators", () => {
  it("groups beyond the top four into Others", () => {
    const m = buildOperators([op("A", 10), op("B", 50), op("C", 40), op("D", 30), op("E", 20), op("F", 5)]);
    expect(m.rows.map((r) => [r.name, r.value])).toEqual([["B", 50], ["C", 40], ["D", 30], ["E", 20], ["Others", 15]].map(([n, v]) => [n, v]));
    expect(m.total).toBe(155);
    expect(m.rows.map((r) => r.colour)).toEqual(["#F59E0B", "#2D4262", "#3B82F6", "#10B981", "#CBD5E1"]);
    expect(m.rows.reduce((s, r) => s + r.pct, 0)).toBe(100);
  });
  it("shows no Others row for four or fewer", () => {
    const m = buildOperators([op("A", 10), op("B", 5)]);
    expect(m.rows.map((r) => r.name)).toEqual(["A", "B"]);
  });
  it("keeps the total equal to the sum of every operator, grouping zero and negative rows into Others", () => {
    const m = buildOperators([op("A", 100), op("B", 0), op("C", -30)]);
    expect(m.total).toBe(70);
    expect(m.rows.map((r) => [r.name, r.value, r.pct])).toEqual([["A", 100, 100], ["Others", -30, 0]]);
    expect(m.empty).toBe(false);
  });
  it("handles empty and all-zero input", () => {
    expect(buildOperators([])).toEqual({ total: 0, empty: true, rows: [] });
    expect(buildOperators([op("A", 0)]).empty).toBe(true);
  });
  it("keeps an unknown operator (null id) as its own row", () => {
    expect(buildOperators([op("Unknown", 5, null)]).rows[0]).toMatchObject({ key: "name:Unknown", pct: 100 });
  });
});
