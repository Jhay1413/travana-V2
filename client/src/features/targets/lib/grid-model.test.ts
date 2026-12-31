import { describe, expect, it } from "vitest";
import { DEC, flat, gridRow, series, zeros } from "./grid-test-data";
import { sum } from "./grid-format";
import { companyBreakEven, COMPANY_KEY, biggestMonth, buildGroups, companyRow, companySeries, companyTarget, buildPlanKpis, buildRowModel, buildYearKpis, hasTarget, paceTarget, rowSub, targetOf, yearToDate } from "./grid-model";

const dec = (n: number) => [...Array(11).fill(0), n];

describe("derived bookings targets in the grid", () => {
  const avg = (profitPerBooking: number | null, bookingsCounted = 40) => ({ profitPerBooking, bookingsCounted, profitTotal: (profitPerBooking ?? 0) * bookingsCounted, from: "2025-12-09", to: "2026-12-08" });
  const agentRow = gridRow({
    key: "a",
    profit: series({ target: flat(1250) }), // 15,000 a year
    bookings: { ...series({ target: flat(9), actual: flat(5) }), yearTarget: 100, average: avg(150) },
  });

  it("uses the derived year figure (not the months added up) and states how it was worked out", () => {
    const m = buildRowModel(agentRow, [agentRow], "bookings", "actual", { monthIndex: 5, share: 0.5 });
    expect(m.year.bottom).toBe("30% of 100"); // 6 months x 5 = 30 of the 100 year figure, not of 108
    expect(m.year.title).toBe("100 bookings = £15,000 ÷ £150 average profit per booking (40 bookings, last 12 months)");
    expect(m.cells[0]).toMatchObject({ top: "5", title: "Jan: 5 bookings of 9 bookings (56%)" });
    const plan = buildRowModel(agentRow, [agentRow], "bookings", "plan", DEC);
    expect(plan.year).toMatchObject({ top: "100", bottom: "year target", title: expect.stringContaining("100 bookings = £15,000 ÷ £150") });
  });

  it("one booking is singular in the basis", () => {
    const one = gridRow({ key: "o", profit: series({ target: flat(100) }), bookings: { ...series({ target: flat(1) }), yearTarget: 12, average: avg(100, 1) } });
    expect(buildRowModel(one, [one], "bookings", "plan", DEC).year.title).toContain("(1 booking, last 12 months)");
  });

  it("a row with a profit target but no usable average says 'no bookings target yet' instead of 'not set'", () => {
    const none = gridRow({ key: "n", profit: series({ target: flat(1000) }), bookings: { ...series({ actual: flat(2) }), yearTarget: null, average: avg(null, 0) } });
    const m = buildRowModel(none, [none], "bookings", "actual", { monthIndex: 5, share: 0.5 });
    const note = "No bookings target yet: no bookings in the last 12 months to work out an average.";
    expect(m.year).toEqual({ top: "12", bottom: "no bookings target yet", title: note });
    expect(m.cells[0].title).toBe(`Jan: 2 bookings. ${note}`);
    expect(m.cells[8].title).toBe(`Sep: ${note}`);
    expect(buildRowModel(none, [none], "bookings", "plan", DEC).year).toEqual({ top: "—", bottom: "no bookings target yet", title: note });
    // The profit measure is untouched by it.
    expect(buildRowModel(none, [none], "profit", "plan", DEC).year).toMatchObject({ top: "£12.0k", bottom: "year target" });
  });

  it("a row with no profit target and an average still reads 'not set'", () => {
    const r = gridRow({ key: "r", bookings: { ...series(), yearTarget: null, average: avg(150) } });
    expect(buildRowModel(r, [r], "bookings", "plan", DEC).year).toEqual({ top: "—", bottom: "not set" });
  });

  it("the Company bookings target is the sum of the rows' derived targets; rows without one add nothing", () => {
    const shop = gridRow({ key: "s", kind: "shop", profit: series({ target: flat(1000) }), bookings: { ...series({ target: flat(7), actual: flat(3) }), yearTarget: 80, average: avg(150) } });
    const hwk = gridRow({ key: "h", kind: "homeworker", profit: series({ target: flat(500) }), bookings: { ...series({ target: flat(5), actual: flat(1) }), yearTarget: 58, average: avg(100) } });
    const noAvg = gridRow({ key: "n", kind: "homeworker", profit: series({ target: flat(500) }), bookings: { ...series({ actual: flat(9) }), yearTarget: null, average: avg(null, 0) } });
    const c = companySeries([shop, hwk, noAvg], "bookings");
    expect(c.target).toEqual(flat(12));
    expect(c.yearTarget).toBe(138); // 80 + 58, not 144
    expect(c.actual).toEqual(flat(13));
    expect(companyTarget([shop, hwk, noAvg], "bookings")).toBe(138);
    const kpi = buildYearKpis([shop, hwk, noAvg], "bookings", 2026, DEC).find((k) => k.key === "target");
    expect(kpi?.value).toBe("138 bookings");
    const m = buildRowModel(companyRow([shop, hwk, noAvg]), [], "bookings", "plan", DEC);
    expect(m.year).toMatchObject({ top: "138", bottom: "year target" });
    expect(m.year.title).toBeUndefined();
  });

  it("the Company has no bookings target when none of its rows has one", () => {
    const noAvg = gridRow({ key: "n", kind: "shop", profit: series({ target: flat(500) }), bookings: { ...series(), yearTarget: null, average: avg(null, 0) } });
    expect(companySeries([noAvg], "bookings").target).toBeNull();
    expect(companyTarget([noAvg], "bookings")).toBe(0);
  });
});

describe("Company row", () => {
  const shop = gridRow({ key: "s", kind: "shop", profit: series({ target: flat(1000), actual: flat(300) }), bookings: series({ target: flat(10), actual: flat(4) }) });
  const hwk = gridRow({ key: "h", kind: "homeworker", profit: series({ target: flat(400), actual: flat(50) }) });
  const agent = gridRow({ key: "a", profit: series({ target: flat(500), actual: flat(200) }) });
  const rows = [shop, agent, hwk];

  it("is shops plus homeworkers, never the agents inside a shop", () => {
    const c = companySeries(rows, "profit");
    expect(c.target).toEqual(flat(1400));
    expect(c.actual).toEqual(flat(350));
    expect(companySeries(rows, "bookings")).toMatchObject({ target: flat(10), actual: flat(4) });
  });

  it("has no target (not set) only when none of its parts has one, and still sums actuals", () => {
    const none = [gridRow({ key: "s", kind: "shop", profit: series({ actual: flat(10) }) }), gridRow({ key: "h", kind: "homeworker" })];
    expect(companySeries(none, "profit")).toMatchObject({ target: null, actual: flat(10) });
    expect(companySeries([], "profit").target).toBeNull();
  });

  it("a part without a target adds nothing to a month, the others still count", () => {
    const part = [shop, gridRow({ key: "h", kind: "homeworker" })];
    expect(companySeries(part, "profit").target).toEqual(flat(1000));
  });

  it("goes through the normal row rules: cells, bars, tooltips, year cell and the sub-line", () => {
    const c = companyRow(rows);
    expect(c.key).toBe(COMPANY_KEY);
    const m = buildRowModel(c, rows, "profit", "actual", { monthIndex: 5, share: 0.5 });
    expect(m.name).toBe("Company");
    expect(m.sub).toBe("Shops plus homeworkers");
    expect(m.cells[0]).toMatchObject({ top: "£350", title: "Jan: £350 of £1,400 (25%)" });
    expect(m.cells[0].bar?.tone).toBe("short");
    expect(m.cells[5].bar?.tone).toBe("live");
    expect(m.cells[6]).toMatchObject({ top: "£1.4k", srText: "target", bar: null });
    expect(m.year).toEqual({ top: "£2.1k", bottom: "13% of £16.8k" });
    const none = buildRowModel(companyRow([]), [], "profit", "actual", DEC);
    expect(none.year.bottom).toBe("no target");
  });

  it("the headline Company target equals the Company row's year target", () => {
    for (const metric of ["profit", "bookings"] as const) {
      const kpi = buildYearKpis(rows, metric, 2026, DEC).find((k) => k.key === "target");
      expect(kpi?.value).toBe(metric === "profit" ? "£16,800" : "120 bookings");
      expect(companyTarget(rows, metric)).toBe(sum(companySeries(rows, metric).target ?? []));
    }
  });

  it("is on top of the Company view only, with the other groups as before", () => {
    expect(buildGroups(rows, "all")[0]).toMatchObject({ kind: "company", label: "COMPANY" });
    expect(buildGroups(rows, "all")[0].rows.map((r) => r.key)).toEqual([COMPANY_KEY]);
    for (const v of ["agent", "shop", "homeworker"] as const) expect(buildGroups(rows, v).some((g) => g.kind === "company")).toBe(false);
  });

  it("works on next year's plan view too", () => {
    const m = buildRowModel(companyRow(rows), rows, "profit", "plan", DEC);
    expect(m.cells[0]).toMatchObject({ top: "£1.4k", title: "Jan target: £1,400" });
    expect(m.year).toEqual({ top: "£16.8k", bottom: "year target" });
  });
});

describe("targets and pace", () => {
  it("treats null and all-zero targets as not set", () => {
    expect(hasTarget(series())).toBe(false);
    expect(hasTarget(series({ target: zeros() }))).toBe(false);
    expect(hasTarget(series({ target: flat(1) }))).toBe(true);
    expect(targetOf(gridRow({ key: "a", profit: series({ target: zeros() }) }), "profit")).toBeNull();
  });

  it("pace is the full past months plus the share of the current month", () => {
    expect(paceTarget(flat(1000), DEC)).toBe(11000 + 250);
    expect(paceTarget(flat(1000), { monthIndex: 0, share: 0.5 })).toBe(500);
  });

  it("year to date runs to the current month", () => {
    expect(yearToDate(flat(10), DEC)).toBe(120);
    expect(yearToDate(flat(10), { monthIndex: 2, share: 0 })).toBe(30);
  });
});

describe("row sub-line", () => {
  const agents = [gridRow({ key: "a", branchId: "b1" }), gridRow({ key: "b", branchId: "b1" }), gridRow({ key: "c", branchId: "b2" })];
  it("names the shop, the homeworker label or the agent count", () => {
    expect(rowSub(agents[0], agents)).toBe("Houghton");
    expect(rowSub(gridRow({ key: "h", kind: "homeworker" }), agents)).toBe("Homeworker");
    expect(rowSub(gridRow({ key: "s", kind: "shop", branchId: "b1", memberCount: 2 }), agents)).toBe("2 agents");
    expect(rowSub(gridRow({ key: "s", kind: "shop", branchId: "b2", memberCount: 1 }), agents)).toBe("1 agent");
    expect(rowSub(gridRow({ key: "s", kind: "shop", branchId: "b1", memberCount: null }), agents)).toBe("2 agents");
  });
});

describe("this year row model", () => {
  const row = gridRow({ key: "a", profit: series({ target: flat(1000), actual: [1200, 950, ...Array(9).fill(500), 100] }) });

  it("shows actuals with bars: hit is gold, short is grey, the current month is live", () => {
    const m = buildRowModel(row, [row], "profit", "actual", DEC);
    expect(m.cells[0]).toMatchObject({ top: "£1.2k", bar: { tone: "gold" } });
    expect(m.cells[1].bar?.tone).toBe("short");
    expect(m.cells[11].bar).toMatchObject({ tone: "live", pct: 10 });
    expect(m.cells[11].title).toContain("Dec so far");
    expect(m.cells[0].title).toBe("Jan: £1,200 of £1,000 (120%)");
  });

  it("year cell shows the total so far and the share of the year target", () => {
    const m = buildRowModel(row, [row], "profit", "actual", DEC);
    expect(m.year.top).toBe("£6.8k");
    expect(m.year.bottom).toBe("56% of £12.0k");
  });

  it("has no bar and a 'no target' note when no target is set", () => {
    const none = gridRow({ key: "n", profit: series({ actual: flat(100) }) });
    const m = buildRowModel(none, [none], "profit", "actual", DEC);
    expect(m.cells[0].bar).toBeNull();
    expect(m.cells[0].title).toBe("Jan: £100, no target set");
    expect(m.year.bottom).toBe("no target");
  });

  it("shows the target figure for future months, with no bar and a target tooltip", () => {
    const m = buildRowModel(row, [row], "profit", "actual", { monthIndex: 5, share: 0.5 });
    expect(m.cells[6]).toMatchObject({ top: "£1.0k", muted: true, srText: "target", bar: null, title: "Jul target: £1,000" });
    expect(m.cells[11]).toMatchObject({ top: "£1.0k", bar: null });
  });

  it("leaves past and current months as actual plus progress bar", () => {
    const m = buildRowModel(row, [row], "profit", "actual", { monthIndex: 5, share: 0.5 });
    expect(m.cells[4].bar).not.toBeNull();
    expect(m.cells[4].top).toBe("£500");
    expect(m.cells[5].bar?.tone).toBe("live");
  });

  it("keeps a dash for future months when the row has no target", () => {
    const none = gridRow({ key: "n", profit: series({ actual: flat(100) }) });
    const m = buildRowModel(none, [none], "profit", "actual", { monthIndex: 5, share: 0.5 });
    expect(m.cells[6]).toMatchObject({ top: "—", muted: true, bar: null, title: "Jul: no target set" });
  });

  it("shows future bookings targets as whole numbers", () => {
    const b = gridRow({ key: "b", bookings: series({ target: flat(20), actual: flat(25) }) });
    const m = buildRowModel(b, [b], "bookings", "actual", { monthIndex: 5, share: 0.5 });
    expect(m.cells[7]).toMatchObject({ top: "20", bar: null, title: "Aug target: 20 bookings" });
    const none = gridRow({ key: "n" });
    expect(buildRowModel(none, [none], "bookings", "actual", { monthIndex: 5, share: 0.5 }).cells[7].top).toBe("—");
  });

  it("formats bookings as whole numbers", () => {
    const b = gridRow({ key: "b", bookings: series({ target: flat(20), actual: flat(25) }) });
    const m = buildRowModel(b, [b], "bookings", "actual", DEC);
    expect(m.cells[0].top).toBe("25");
    expect(m.cells[0].title).toBe("Jan: 25 bookings of 20 bookings (125%)");
  });
});

describe("next year row model", () => {
  it("shows targets only", () => {
    const row = gridRow({ key: "a", profit: series({ target: flat(2000) }) });
    const m = buildRowModel(row, [row], "profit", "plan", DEC);
    expect(m.cells[3]).toMatchObject({ top: "£2.0k", bar: null, title: "Apr target: £2,000" });
    expect(m.year).toEqual({ top: "£24.0k", bottom: "year target" });
  });

  it("shows a dash for a target that is not set", () => {
    const row = gridRow({ key: "a" });
    const m = buildRowModel(row, [row], "profit", "plan", DEC);
    expect(m.cells[0]).toMatchObject({ top: "—", title: "Jan: no target set" });
    expect(m.year).toEqual({ top: "—", bottom: "not set" });
  });
});

describe("groups", () => {
  const rows = [gridRow({ key: "s", kind: "shop" }), gridRow({ key: "a" }), gridRow({ key: "h", kind: "homeworker" })];
  it("shows all three groups, or just the chosen one", () => {
    expect(buildGroups(rows, "all").map((g) => g.label)).toEqual(["COMPANY", "SHOPS", "SHOP AGENTS", "HOMEWORKERS"]);
    expect(buildGroups(rows, "agent").map((g) => g.rows.map((r) => r.key))).toEqual([["a"]]);
    expect(buildGroups(rows, "shop")[0].note).toBe("Shops can carry more than one target");
  });
});

describe("this year KPIs", () => {
  const rows = [
    gridRow({ key: "shop", kind: "shop", profit: series({ target: flat(1000), actual: flat(1100) }) }),
    gridRow({ key: "agent", kind: "agent", profit: series({ target: flat(500), actual: flat(10000) }) }),
    gridRow({ key: "home", kind: "homeworker", profit: series({ target: flat(200), actual: flat(100) }) }),
    gridRow({ key: "none", kind: "homeworker" }),
  ];
  const kpis = buildYearKpis(rows, "profit", 2026, DEC);
  const by = (k: string) => kpis.find((x) => x.key === k);

  it("adds shops and homeworkers only (agents are inside shops)", () => {
    expect(by("target")).toMatchObject({ label: "Company target 2026", value: "£14,400", tone: "gold" });
    expect(by("achieved")?.value).toBe("£14,400");
    expect(by("achieved")?.sub).toBe("100% of the year target");
  });

  it("pace uses the share of the current month", () => {
    // pace = (11 + 0.25) * (1000 + 200) = 13500; achieved 14400
    expect(by("pace")).toMatchObject({ value: "+7%", tone: "good" });
  });

  it("counts on-or-ahead people across every row with a target", () => {
    expect(by("on-pace")?.value).toBe("2 of 3");
  });

  it("shows the current month so far", () => {
    expect(by("month")).toMatchObject({ label: "December so far", value: "£1,200", sub: "of £1,200 this month" });
  });

  it("is red and signed when behind pace", () => {
    const behind = buildYearKpis([gridRow({ key: "s", kind: "shop", profit: series({ target: flat(1000), actual: flat(500) }) })], "profit", 2026, DEC);
    expect(behind.find((k) => k.key === "pace")).toMatchObject({ value: "-47%", tone: "bad" });
  });

  it("degrades with no targets", () => {
    const empty = buildYearKpis([gridRow({ key: "s", kind: "shop" })], "profit", 2026, DEC);
    expect(empty.find((k) => k.key === "pace")?.value).toBe("—");
    expect(empty.find((k) => k.key === "achieved")?.sub).toBe("No year target set");
  });
});

describe("next year KPIs", () => {
  const next = [
    gridRow({ key: "shop", kind: "shop", profit: series({ target: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 12000] }), bookings: series({ target: flat(10) }) }),
    gridRow({ key: "home", kind: "homeworker", profit: series({ target: flat(1000) }) }),
    gridRow({ key: "agent", kind: "agent" }),
  ];
  const last = [gridRow({ key: "shop", kind: "shop", profit: series({ target: flat(1000) }) })];
  const kpis = buildPlanKpis(next, last, "profit", 2027);
  const by = (k: string) => kpis.find((x) => x.key === k);

  it("compares with this year's company target", () => {
    expect(by("target")?.value).toBe("£24,000");
    expect(by("change")).toMatchObject({ label: "Change on 2026 target", value: "+100%", sub: "from £12,000", tone: "good" });
  });

  it("counts profit targets only (bookings targets cannot be set)", () => {
    // 3 rows; set: shop profit and home profit = 2; the shop's bookings target does not count
    expect(by("set")?.value).toBe("2 of 3");
    expect(by("unset")).toMatchObject({ value: "1", tone: "bad" });
  });

  it("finds the biggest month by company target", () => {
    expect(by("peak")).toMatchObject({ value: "December", sub: "Peak booking season" });
    expect(biggestMonth(next, "profit")).toBe(11);
    expect(biggestMonth(next, "bookings")).toBe(0);
  });

  it("shows a dash when nothing is set", () => {
    expect(biggestMonth([gridRow({ key: "s", kind: "shop" })], "profit")).toBeNull();
    expect(buildPlanKpis([gridRow({ key: "s", kind: "shop" })], [], "profit", 2027).find((k) => k.key === "peak")?.value).toBe("—");
  });

  it("ignores agents when finding the peak", () => {
    expect(biggestMonth([gridRow({ key: "a", profit: series({ target: dec(5000) }) })], "profit")).toBeNull();
  });
});

describe("agent sub-line marks hand-set figures", () => {
  it("adds 'set by hand' only while a month is set by hand", () => {
    const a = gridRow({ key: "a", profit: series({ handSetMonths: [2] }) });
    expect(rowSub(a, [a])).toBe("Houghton · set by hand");
    expect(rowSub(gridRow({ key: "b", profit: series({ handSetMonths: [] }) }), [])).toBe("Houghton");
  });
});

describe("break-even in the grid", () => {
  const be = [...Array<number>(11).fill(8333), 8337];
  const shop = gridRow({ key: "s", kind: "shop", memberCount: 2, profit: series({ target: flat(1000), actual: zeros() }), breakEven: be });
  const shop2 = gridRow({ key: "t", kind: "shop", breakEven: flat(1000) });
  const plain = gridRow({ key: "p", kind: "shop" });

  it("adds it to a shop's sub-line and month tooltips on profit only", () => {
    const m = buildRowModel(shop, [shop], "profit", "plan", DEC);
    expect(m.sub).toBe("2 agents · break-even £100.0k");
    expect(m.cells[0].title).toBe("Jan target: £1,000 · break-even £8,333");
    expect(m.cells[11].title).toBe("Dec target: £1,000 · break-even £8,337");
    const b = buildRowModel(shop, [shop], "bookings", "plan", DEC);
    expect(b.sub).toBe("2 agents");
    expect(b.cells[0].title).not.toContain("break-even");
  });

  it("leaves a shop without one, and any non-shop row, as they were", () => {
    expect(buildRowModel(plain, [plain], "profit", "plan", DEC).sub).not.toContain("break-even");
    const agentRow = gridRow({ key: "a" });
    expect(buildRowModel(agentRow, [agentRow], "profit", "plan", DEC).cells[0].title).not.toContain("break-even");
  });

  it("sums the shops for the Company row, only when a shop has one", () => {
    expect(companyBreakEven([shop, shop2, plain])).toBe(100000 + 12000);
    expect(companyBreakEven([plain])).toBe(0);
    const rows = [shop, shop2, plain];
    const company = buildRowModel(companyRow(rows), rows, "profit", "plan", DEC);
    expect(company.sub).toBe("Shops plus homeworkers · shops' break-even £112.0k");
    expect(company.cells[0].title).toContain("· shops' break-even £9,333");
    expect(buildRowModel(companyRow([plain]), [plain], "profit", "plan", DEC).sub).toBe("Shops plus homeworkers");
  });
});

describe("a pending agent in the grid model", () => {
  it("sits in the shop agents group, keeps its flag and counts towards the shop", () => {
    const rows = [gridRow({ key: "s", kind: "shop", memberCount: null }), gridRow({ key: "p", pending: true })];
    expect(buildGroups(rows, "agent")[0].rows).toEqual([expect.objectContaining({ key: "p", pending: true })]);
    expect(rowSub(rows[0], rows)).toBe("1 agent");
  });
});
