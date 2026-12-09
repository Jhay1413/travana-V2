import { describe, expect, it } from "vitest";
import { buildAgentRows } from "./agents";

describe("buildAgentRows", () => {
  it("scales bars to the top agent and writes the sub line", () => {
    const rows = buildAgentRows([
      { id: "a", name: "James", bookings: 162, commission: 300 },
      { id: "b", name: "Tina", bookings: 1, commission: 100 },
    ]);
    expect(rows.map((r) => r.barPct)).toEqual([100, 33]);
    expect(rows[0].sub).toBe("162 bookings · 75% of the forwards");
    expect(rows[1].sub).toBe("1 booking · 25% of the forwards");
  });
  it("puts Unassigned last even if it is biggest", () => {
    const rows = buildAgentRows([
      { id: null, name: "Unassigned", bookings: 5, commission: 900 },
      { id: "a", name: "James", bookings: 1, commission: 100 },
    ]);
    expect(rows.map((r) => r.name)).toEqual(["James", "Unassigned"]);
    expect(rows[1].barPct).toBe(100);
    expect(rows[0].barPct).toBe(11);
  });
  it("copes with no data and zero commission", () => {
    expect(buildAgentRows([])).toEqual([]);
    const z = buildAgentRows([{ id: "a", name: "A", bookings: 0, commission: 0 }]);
    expect(z[0]).toMatchObject({ barPct: 0, sub: "0 bookings · 0% of the forwards" });
  });
});
