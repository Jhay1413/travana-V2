import { describe, expect, it } from "vitest";
import { fieldLabel, summariseRepairCandidates } from "./repair-candidates";

describe("summariseRepairCandidates", () => {
  it("returns nothing when there are no candidates or the shape is wrong", () => {
    expect(summariseRepairCandidates(undefined)).toEqual([]);
    expect(summariseRepairCandidates({})).toEqual([]);
    expect(summariseRepairCandidates({ repairCandidates: [] })).toEqual([]);
    expect(summariseRepairCandidates({ repairCandidates: { resort: "nope" } })).toEqual([]);
  });

  it("counts keys but never exposes them", () => {
    const rows = summariseRepairCandidates({
      repairCandidates: {
        board_basis: [
          {
            strategy: "label-anchored",
            confirmations: 3,
            misses: 1,
            captureKeys: ["aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb"],
            orgKeys: ["cccccccccccccccc"],
            lastSeenAt: "2028-01-02T10:00:00.000Z",
            rule: { regex: "x" },
          },
        ],
      },
    });
    expect(rows).toEqual([
      { field: "board_basis", label: "Board basis", strategy: "label-anchored", confirmations: 3, misses: 1, pages: 2, agencies: 1, lastSeenAt: "2028-01-02T10:00:00.000Z" },
    ]);
    expect(JSON.stringify(rows)).not.toContain("aaaa");
  });

  it("tolerates missing or malformed numbers and dates", () => {
    const [row] = summariseRepairCandidates({ repairCandidates: { resort: [{ confirmations: "3", lastSeenAt: "not a date" }] } });
    expect(row).toMatchObject({ confirmations: 0, misses: 0, pages: 0, agencies: 0, lastSeenAt: null, strategy: "unknown" });
  });

  it("orders by field label, best candidate first", () => {
    const rows = summariseRepairCandidates({
      repairCandidates: {
        resort: [{ strategy: "a", confirmations: 1, misses: 0 }, { strategy: "b", confirmations: 4, misses: 0 }],
        accommodation: [{ strategy: "c", confirmations: 1, misses: 0 }],
      },
    });
    expect(rows.map((r) => r.strategy)).toEqual(["c", "b", "a"]);
  });
});

describe("fieldLabel", () => {
  it("humanises a snake_case key", () => {
    expect(fieldLabel("price_per_person")).toBe("Price per person");
  });
});
