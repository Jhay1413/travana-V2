import { describe, expect, it } from "vitest";
import type { PeriodFigures, TeamSalesResponse, TeamSalesRow } from "../types";
import {
  avgText,
  buildShopSalesView,
  buildTeamSalesView,
  combinedTargetLine,
  effectiveView,
  percentOfTarget,
  shopViewAvailable,
  filterTeamRows,
  memberTag,
  metricText,
  resolveShop,
  shopOptions,
  sortTeamRows,
  targetProgress,
  teamSubtitle,
} from "./team-sales-model";

const fig = (profit: number, sales: number, bookings: number): PeriodFigures => ({ profit, sales, bookings });
const HOUGHTON = { id: "b1", name: "Houghton" };
const DURHAM = { id: "b2", name: "Durham" };

function row(over: Partial<TeamSalesRow> & Pick<TeamSalesRow, "id" | "name">): TeamSalesRow {
  return {
    isHomeworker: false,
    branches: [HOUGHTON],
    today: fig(0, 0, 0),
    week: fig(0, 0, 0),
    month: fig(0, 0, 0),
    avgPerBooking: 0,
    target: 0,
    toGo: 0,
    ...over,
  };
}

const rows: TeamSalesRow[] = [
  row({ id: "1", name: "James Love", today: fig(214, 1860, 1), week: fig(520, 4520, 3), month: fig(1120, 9640, 6), target: 3000, toGo: 1880 }),
  row({ id: "2", name: "Tina Hay", today: fig(198, 1540, 1), week: fig(480, 3980, 2), month: fig(940, 8150, 5), target: 3000, toGo: 2060 }),
  row({ id: "3", name: "Sam Patel", branches: [DURHAM], week: fig(286, 2410, 2), month: fig(610, 5020, 3), target: 2000, toGo: 1390 }),
  row({ id: "4", name: "Priya Shah", isHomeworker: true, branches: [], month: fig(270, 2780, 2), target: 2000, toGo: 1730 }),
];

const data: TeamSalesResponse = {
  rows,
  unassigned: { today: fig(0, 0, 0), week: fig(0, 0, 0), month: fig(0, 0, 0) },
  totals: {
    today: fig(412, 3400, 2),
    week: fig(1286, 10910, 7),
    month: fig(2940, 25590, 16),
    avgPerBooking: 183.75,
    target: 10000,
    toGo: 7060,
  },
};

describe("shops and tags", () => {
  it("lists distinct non-homeworker shops alphabetically", () => {
    expect(shopOptions(rows)).toEqual([DURHAM, HOUGHTON]);
  });

  it("defaults to the first shop and keeps a valid selection", () => {
    const shops = shopOptions(rows);
    expect(resolveShop(shops, null)).toBe("b2");
    expect(resolveShop(shops, "b1")).toBe("b1");
    expect(resolveShop(shops, "gone")).toBe("b2");
    expect(resolveShop([], "b1")).toBeNull();
  });

  it("tags members", () => {
    expect(memberTag(rows[0])).toEqual({ kind: "shop", label: "Houghton shop" });
    expect(memberTag(rows[3])).toEqual({ kind: "home", label: "Homeworker" });
    expect(memberTag(row({ id: "9", name: "X", branches: [] }))).toBeNull();
  });
});

describe("filtering and sorting", () => {
  it("filters by view", () => {
    expect(filterTeamRows(rows, "all", null)).toHaveLength(4);
    expect(filterTeamRows(rows, "agency", null).map((r) => r.id)).toEqual(["1", "2", "3"]);
    expect(filterTeamRows(rows, "home", null).map((r) => r.id)).toEqual(["4"]);
    expect(filterTeamRows(rows, "shop", "b1").map((r) => r.id)).toEqual(["1", "2"]);
  });

  it("sorts highest month profit first", () => {
    expect(sortTeamRows(rows).map((r) => r.name)).toEqual(["James Love", "Tina Hay", "Sam Patel", "Priya Shah"]);
  });
});

describe("cells", () => {
  it("shows the chosen metric", () => {
    expect(metricText(fig(412, 3400, 2), "profit")).toBe("£412");
    expect(metricText(fig(412, 3400, 2), "sales")).toBe("£3,400");
    expect(metricText(fig(412, 3400, 2), "bookings")).toBe("2");
  });

  it("shows the average or a dash", () => {
    expect(avgText(fig(1120, 9640, 6))).toBe("£186.67");
    expect(avgText(fig(0, 0, 0))).toBe("–");
  });

  it("builds the target line, capped bar, and no-target case", () => {
    expect(targetProgress(rows[0])).toEqual({ pct: 37, barPct: 37, line: "37% of £3,000 · £1,880 to go" });
    expect(targetProgress(row({ id: "x", name: "X", month: fig(4000, 0, 1), target: 3000, toGo: 0 }))).toMatchObject({ pct: 133, barPct: 100 });
    expect(targetProgress(row({ id: "x", name: "X" }))).toBeNull();
  });
});

describe("buildTeamSalesView", () => {
  it("builds the All view: subtitle, total and combined target", () => {
    const v = buildTeamSalesView(data, "all", null);
    expect(v.subtitle).toBe("Everyone · 4 people · highest this month first");
    expect(v.totalLabel).toBe("Total, everyone");
    expect(v).not.toHaveProperty("unassigned");
    expect(v.totals.today).toEqual(fig(412, 3400, 2));
    expect(v.totals.month).toEqual(fig(2940, 25590, 16));
    expect(v.totals.avgText).toBe("£183.75");
    expect(v.totals.target).toBe(10000);
    expect(v.totals.targetLine).toBe("29% of £10,000 combined");
  });

  it("sums each row's own shortfall, not target minus profit", () => {
    const over = [
      row({ id: "a", name: "A", month: fig(5000, 0, 2), target: 3000, toGo: 0 }),
      row({ id: "b", name: "B", month: fig(1000, 0, 1), target: 3000, toGo: 2000 }),
    ];
    const v = buildTeamSalesView({ ...data, rows: over }, "all", null);
    expect(v.totals.toGo).toBe(2000); // 6000 target - 6000 profit would be 0
  });

  it("has no unassigned row but keeps unassigned figures in the All total", () => {
    const withUnassigned: TeamSalesResponse = { ...data, unassigned: { today: fig(50, 400, 1), week: fig(50, 400, 1), month: fig(100, 800, 1) } };
    const v = buildTeamSalesView(withUnassigned, "all", null);
    expect(v).not.toHaveProperty("unassigned");
    expect(v.rows).toHaveLength(4);
    expect(v.totals.month).toEqual(fig(3040, 26390, 17));
    expect(v.totals.today).toEqual(fig(462, 3800, 3));
    // Other views never add it.
    expect(buildTeamSalesView(withUnassigned, "agency", null).totals.month).toEqual(fig(2670, 22810, 14));
  });

  it("names the shop view and the singular person", () => {
    const v = buildTeamSalesView(data, "shop", "b2");
    expect(v.name).toBe("Durham shop");
    expect(v.totalLabel).toBe("Total, durham shop");
    expect(v.subtitle).toBe("Durham shop · 1 person · highest this month first");
    expect(teamSubtitle("Homeworkers", 0)).toBe("Homeworkers · 0 people · highest this month first");
  });

  it("has no combined target line when nobody has a target", () => {
    const v = buildTeamSalesView({ ...data, rows: [row({ id: "z", name: "Z" })] }, "all", null);
    expect(v.totals.targetLine).toBe("No targets set");
  });
});

describe("combined target line", () => {
  it("leaves out people without a target", () => {
    const a = row({ id: "a", name: "A", month: fig(1000, 0, 1), target: 10000, toGo: 9000 });
    const b = row({ id: "b", name: "B", month: fig(9000, 0, 3) });
    expect(combinedTargetLine([a, b])).toBe("10% of £10,000 combined");
    expect(buildTeamSalesView({ ...data, rows: [a, b] }, "all", null).totals.targetLine).toBe("10% of £10,000 combined");
  });
  it("says so when nobody has a target", () => {
    expect(combinedTargetLine([row({ id: "b", name: "B" })])).toBe("No targets set");
  });
});

describe("percent rounding", () => {
  it("never shows 100% while something is still to go", () => {
    expect(percentOfTarget(996, 1000)).toBe(99);
    expect(percentOfTarget(1000, 1000)).toBe(100);
    expect(percentOfTarget(1204, 1000)).toBe(120);
  });
  it("clamps negative profit to 0%", () => {
    expect(percentOfTarget(-500, 1000)).toBe(0);
    expect(targetProgress(row({ id: "n", name: "N", month: fig(-500, 0, 1), target: 1000, toGo: 1500 }))).toMatchObject({ pct: 0, barPct: 0 });
    expect(targetProgress(row({ id: "n", name: "N", month: fig(996, 0, 1), target: 1000, toGo: 4 }))?.pct).toBe(99);
  });
});

describe("shop view", () => {
  it("is hidden and falls back to All when the page is scoped to a branch", () => {
    expect(shopViewAvailable(undefined)).toBe(true);
    expect(shopViewAvailable("b1")).toBe(false);
    expect(effectiveView("shop", "b1")).toBe("all");
    expect(effectiveView("shop", undefined)).toBe("shop");
    expect(effectiveView("agency", "b1")).toBe("agency");
  });

  it("renders the shop response with its own totals and the shop tag", () => {
    const shopData: TeamSalesResponse = {
      rows: [row({ id: "1", name: "James Love", branches: [HOUGHTON, DURHAM], month: fig(300, 2000, 2), target: 3000, toGo: 2700 })],
      unassigned: { today: fig(0, 0, 0), week: fig(0, 0, 0), month: fig(50, 400, 1) },
      totals: { today: fig(0, 0, 0), week: fig(0, 0, 0), month: fig(350, 2400, 3), avgPerBooking: 116.67, target: 3000, toGo: 2700 },
    };
    const v = buildShopSalesView(shopData, "Durham");
    expect(v.totalLabel).toBe("Total, durham shop");
    expect(v.totals.month).toEqual(fig(350, 2400, 3));
    expect(v).not.toHaveProperty("unassigned");
    expect(v.totals.targetLine).toBe("10% of £3,000 combined");
    expect(memberTag(v.rows[0], "Durham")).toEqual({ kind: "shop", label: "Durham shop" });
    expect(memberTag(row({ id: "h", name: "H", isHomeworker: true }), "Durham")?.kind).toBe("home");
  });
});
