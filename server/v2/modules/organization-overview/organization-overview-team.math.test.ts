import { describe, it, expect } from "vitest";
import {
  buildHeadline,
  buildProfitTrend,
  buildTeamActivity,
  buildTeamSales,
  conversionRatio,
  shortfall,
} from "./organization-overview-team.math";
import { trendMonths } from "./organization-overview-windows";
import type { AgentPeriodTotals, HeadlineTotals, PeriodFigures } from "./organization-overview-team.types";
import type { AgentPerformanceRow } from "./organization-overview.types";

const fig = (profit: number, sales: number, bookings: number): PeriodFigures => ({ profit, sales, bookings });

function roster(over: Partial<AgentPerformanceRow> & { id: string }): AgentPerformanceRow {
  return {
    name: over.id.toUpperCase(),
    firstName: over.id,
    avatarUrl: null,
    isHomeworker: false,
    branches: [{ id: "b1", name: "Shop", code: null }],
    today: 0, week: 0, month: 0, rangeBookings: 0, rangeCommission: 0, rangeSales: 0, rangeQuotes: 0,
    avgPerBooking: 0, ppb: 0, openDeals: 0, target: 0, achievedPercent: 0,
    ...over,
  };
}

function totals(agentId: string | null, today: PeriodFigures, week: PeriodFigures, month: PeriodFigures): AgentPeriodTotals {
  return { agentId, today, week, month };
}

describe("buildHeadline", () => {
  const zero = { profit: 0, bookings: 0 };
  const base: HeadlineTotals = {
    today: { profit: 100, bookings: 2 },
    todayPrev: { profit: 80, bookings: 1 },
    week: { profit: 500, bookings: 5 },
    weekPrev: zero,
    month: { profit: 3000, bookings: 10 },
    monthPrev: { profit: 2000, bookings: 8 },
    prevFullMonth: { profit: 4000, bookings: 16 },
  };

  it("returns raw current and previous numbers and the working days", () => {
    const h = buildHeadline(base, 12);
    expect(h.today).toEqual({ profit: 100, bookings: 2, previousProfit: 80, previousBookings: 1 });
    expect(h.month).toEqual({ profit: 3000, bookings: 10, previousProfit: 2000, previousBookings: 8 });
    expect(h.avgPerBooking).toEqual({ value: 300, previous: 250 });
    expect(h.workingDaysLeft).toBe(12);
  });

  it("previous is null when there is nothing to compare", () => {
    const h = buildHeadline({ ...base, prevFullMonth: zero }, 0);
    expect(h.week).toEqual({ profit: 500, bookings: 5, previousProfit: null, previousBookings: null });
    expect(h.avgPerBooking.previous).toBeNull();
  });

  it("a previous period with profit but no bookings (upsells only) still compares", () => {
    const h = buildHeadline({ ...base, weekPrev: { profit: 40, bookings: 0 } }, 1);
    expect(h.week.previousProfit).toBe(40);
  });

  it("avg per booking is 0 with no bookings this month", () => {
    expect(buildHeadline({ ...base, month: zero }, 1).avgPerBooking.value).toBe(0);
  });
});

describe("shortfall", () => {
  it("is zero without a target and never negative", () => {
    expect(shortfall(0, 50)).toBe(0);
    expect(shortfall(100, 150)).toBe(0);
    expect(shortfall(100, 40)).toBe(60);
  });
});

describe("buildTeamSales", () => {
  const rows = [
    roster({ id: "a", target: 1000, branches: [{ id: "b1", name: "Shop", code: "S" }] }),
    roster({ id: "b", target: 500, isHomeworker: true }),
    roster({ id: "c", target: 0 }),
  ];
  const data = [
    totals("a", fig(10, 100, 1), fig(50, 500, 2), fig(400, 4000, 4)),
    totals("b", fig(0, 0, 0), fig(20, 200, 1), fig(700, 7000, 5)),
    totals("c", fig(5, 50, 1), fig(5, 50, 1), fig(90, 900, 2)),
    totals("gone", fig(1, 10, 1), fig(2, 20, 1), fig(30, 300, 1)),
    totals(null, fig(2, 20, 1), fig(3, 30, 1), fig(40, 400, 1)),
  ];

  it("reconciles: rows + unassigned equal the sum of every totals row for each period", () => {
    const t = buildTeamSales(rows, data);
    for (const p of ["today", "week", "month"] as const) {
      const expected = data.reduce((s, r) => ({ profit: s.profit + r[p].profit, sales: s.sales + r[p].sales, bookings: s.bookings + r[p].bookings }), fig(0, 0, 0));
      expect(t.totals[p]).toEqual(expected);
      const viaRows = t.rows.reduce((s, r) => s + r[p].profit, 0) + t.unassigned[p].profit;
      expect(viaRows).toBe(expected.profit);
    }
    expect(t.unassigned.month).toEqual(fig(70, 700, 2));
  });

  it("totals toGo is the sum of each agent's own shortfall, not target minus profit", () => {
    const t = buildTeamSales(rows, data);
    // a: 1000-400 = 600; b: 700 > 500 so 0; c has no target so 0.
    // rows are ordered best month profit first: b (700), a (400), c (90)
    expect(t.rows.map((r) => r.toGo)).toEqual([0, 600, 0]);
    expect(t.totals.toGo).toBe(600);
    expect(t.totals.target).toBe(1500);
  });

  it("orders by month profit (best first, then name), flags homeworkers and computes month avg per booking", () => {
    const t = buildTeamSales(rows, data);
    expect(t.rows.map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(t.rows[0].isHomeworker).toBe(true);
    expect(t.rows[1].avgPerBooking).toBe(100);
    expect(t.rows[1].branches).toEqual([{ id: "b1", name: "Shop" }]);
  });

  it("the input order of the roster does not matter and ties fall back to name", () => {
    const tied = [roster({ id: "z" }), roster({ id: "m" })];
    expect(buildTeamSales(tied, []).rows.map((r) => r.id)).toEqual(["m", "z"]);
    expect(buildTeamSales([...rows].reverse(), data).rows.map((r) => r.id)).toEqual(["b", "a", "c"]);
  });

  it("a rostered person with no bookings gets zeros", () => {
    const t = buildTeamSales([roster({ id: "z", target: 100 })], []);
    expect(t.rows[0]).toMatchObject({ month: fig(0, 0, 0), avgPerBooking: 0, toGo: 100 });
    expect(t.unassigned.month).toEqual(fig(0, 0, 0));
  });
});

describe("buildProfitTrend", () => {
  it("fills quiet months with zeros and null targets, across a year boundary", () => {
    const months = trendMonths(3, new Date("2026-01-10T12:00:00Z")); // 2025-11, 2025-12, 2026-01
    const targets = new Map([
      [2025, new Map([[12, 5000]])],
      [2026, new Map([[1, 0]])],
    ]);
    const rows = buildProfitTrend(months, [{ month: "2025-12", commission: 1234.5, bookings: 3 }], targets);
    expect(rows).toEqual([
      { month: "2025-11", profit: 0, bookings: 0, target: null },
      { month: "2025-12", profit: 1234.5, bookings: 3, target: 5000 },
      { month: "2026-01", profit: 0, bookings: 0, target: null },
    ]);
  });
});

describe("conversionRatio", () => {
  it("is bookings over quotes sent, 0 when none were sent", () => {
    expect(conversionRatio(1, 4)).toBe(0.25);
    expect(conversionRatio(3, 0)).toBe(0);
    expect(conversionRatio(0, 0)).toBe(0);
    expect(conversionRatio(5, 2)).toBe(2.5);
  });
});

describe("buildTeamActivity", () => {
  const window = { from: new Date("2026-12-01T00:00:00Z"), to: new Date("2027-01-01T00:00:00Z") };
  const people = [roster({ id: "a" }), roster({ id: "b" })];

  it("joins counts and period bookings, with a totals row", () => {
    const a = buildTeamActivity(
      "month",
      window,
      people,
      [
        { agentId: "a", enquiries: 6, quotesSent: 4, followUpsDone: 9 },
        { agentId: "outsider", enquiries: 100, quotesSent: 100, followUpsDone: 100 },
      ],
      [{ agentId: "a", bookings: 1 }, { agentId: "b", bookings: 2 }, { agentId: null, bookings: 7 }],
    );
    // most bookings first: b (2) then a (1)
    expect(a.rows.map((r) => r.id)).toEqual(["b", "a"]);
    expect(a.rows[1]).toMatchObject({ id: "a", enquiries: 6, quotesSent: 4, followUpsDone: 9, bookings: 1, conversion: 0.25 });
    expect(a.totals).toEqual({ enquiries: 6, quotesSent: 4, followUpsDone: 9, bookings: 3, conversion: 0.75 });
    expect(a.from).toBe(window.from.toISOString());
  });

  it("zero quotes gives zero conversion even with bookings", () => {
    const a = buildTeamActivity("today", window, people, [], [{ agentId: "a", bookings: 2 }]);
    expect(a.rows[0]).toMatchObject({ id: "a", quotesSent: 0, bookings: 2, conversion: 0 });
    expect(a.rows[1]).toMatchObject({ enquiries: 0, bookings: 0, conversion: 0 });
    expect(a.totals.conversion).toBe(0);
  });
});
