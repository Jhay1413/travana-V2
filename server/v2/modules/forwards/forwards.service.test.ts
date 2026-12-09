import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./forwards.repository", () => ({
  forwardsRepository: {
    getMonthlyTotals: vi.fn(),
    getOperatorBookingCommission: vi.fn(),
    getOperatorUpsellCommission: vi.fn(),
    getAgentTotals: vi.fn(),
    listBookings: vi.fn(),
    getOrgTargetsForYear: vi.fn(),
    getShopBreakEvenTotals: vi.fn(),
  },
}));

import { forwardsService } from "./forwards.service";
import { forwardsRepository as repo } from "./forwards.repository";
import type { MonthlyTotalsRaw, ForwardBookingRaw } from "./forwards.types";

const NOW = new Date("2026-12-08T10:00:00Z");
const admin = { orgId: "o1", branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId: "u1" } as never;
const noOrg = { orgId: "", branchId: null, orgRole: "platform_admin", orgRoles: ["platform_admin"], userId: "u1" } as never;

function t(month: string, over: Partial<MonthlyTotalsRaw> = {}): MonthlyTotalsRaw {
  return { month, bookings: 1, sales: 1000, commission: 100, commissionPaid: 0, bookingsUnpaid: 1, lastUnpaidTravelDate: null, ...over };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repo.getMonthlyTotals).mockResolvedValue([]);
  vi.mocked(repo.getOperatorBookingCommission).mockResolvedValue([]);
  vi.mocked(repo.getOperatorUpsellCommission).mockResolvedValue([]);
  vi.mocked(repo.getAgentTotals).mockResolvedValue([]);
  vi.mocked(repo.getOrgTargetsForYear).mockResolvedValue(new Map());
  vi.mocked(repo.getShopBreakEvenTotals).mockResolvedValue([]);
});

describe("access", () => {
  it("fails closed with 403 and no query when there is no org", async () => {
    await expect(forwardsService.getOverview(noOrg, NOW)).rejects.toMatchObject({ statusCode: 403, code: "NO_ORGANISATION" });
    await expect(forwardsService.getUpcoming(noOrg, 14, NOW)).rejects.toMatchObject({ statusCode: 403, code: "NO_ORGANISATION" });
    await expect(forwardsService.getMonthBookings(noOrg, "2026-12", NOW)).rejects.toMatchObject({ statusCode: 403, code: "NO_ORGANISATION" });
    await expect(forwardsService.exportCsv(noOrg, NOW)).rejects.toMatchObject({ statusCode: 403, code: "NO_ORGANISATION" });
    expect(repo.getMonthlyTotals).not.toHaveBeenCalled();
  });
});

describe("getOverview", () => {
  it("builds 12 months with windows, figures and unpaid split", async () => {
    vi.mocked(repo.getMonthlyTotals).mockResolvedValue([
      t("2026-12", { bookings: 2, sales: 2000.5, commission: 300.1, commissionPaid: 100.05, bookingsUnpaid: 1, lastUnpaidTravelDate: "2027-02-01" }),
      t("2027-01", { commission: 50, lastUnpaidTravelDate: "2027-03-10" }),
    ]);
    const o = await forwardsService.getOverview(admin, NOW);
    expect(o.months).toHaveLength(12);
    expect(o.months[0]).toMatchObject({
      month: "2026-12", travelFrom: "2027-01-26", travelTo: "2027-02-25", bookings: 2, sales: 2000.5,
      commission: 300.1, commissionPaid: 100.05, commissionUnpaid: 200.05, bookingsUnpaid: 1,
    });
    expect(o.months[2]).toMatchObject({ bookings: 0, commission: 0, commissionUnpaid: 0 });
    expect(o.balances).toMatchObject({ bookingsUnpaid: 2, commissionPaid: 100.05, commissionUnpaid: 250.05, lastUnpaidTravelDate: "2027-03-10" });
    expect(o.balances.paidShare).toBeCloseTo(100.05 / 350.1, 10);
  });

  it("uses one wide grouped query spanning last year and the next 12 months", async () => {
    await forwardsService.getOverview(admin, NOW);
    expect(repo.getMonthlyTotals).toHaveBeenCalledTimes(1);
    expect(repo.getMonthlyTotals).toHaveBeenCalledWith("o1", "2026-01-26", "2028-01-25");
  });

  it("splits the current month by the paid tick: in so far = paid commission, to come = unpaid", async () => {
    vi.mocked(repo.getMonthlyTotals).mockResolvedValue([t("2026-12", { commission: 300, commissionPaid: 120, bookingsUnpaid: 1 })]);
    const o = await forwardsService.getOverview(admin, NOW);
    expect(o.currentMonth).toEqual({ month: "2026-12", commission: 300, inSoFar: 120, toCome: 180, bookings: 1 });
    // The Paid / Not paid bar uses the same paid commission, so the two places agree.
    expect(o.balances.commissionPaid).toBe(o.currentMonth.inSoFar);
  });

  it("all paid: nothing to come; none paid: nothing in so far; pence do not drift", async () => {
    vi.mocked(repo.getMonthlyTotals).mockResolvedValue([t("2026-12", { commission: 300, commissionPaid: 300 })]);
    expect((await forwardsService.getOverview(admin, NOW)).currentMonth).toMatchObject({ inSoFar: 300, toCome: 0 });
    vi.mocked(repo.getMonthlyTotals).mockResolvedValue([t("2026-12", { commission: 300.1, commissionPaid: 0 })]);
    expect((await forwardsService.getOverview(admin, NOW)).currentMonth).toMatchObject({ inSoFar: 0, toCome: 300.1 });
    vi.mocked(repo.getMonthlyTotals).mockResolvedValue([t("2026-12", { commission: 300.1, commissionPaid: 100.05 })]);
    expect((await forwardsService.getOverview(admin, NOW)).currentMonth).toMatchObject({ inSoFar: 100.05, toCome: 200.05 });
  });

  it("the payment date does not matter: a month whose payment dates are all past can still have money to come", async () => {
    vi.mocked(repo.getMonthlyTotals).mockResolvedValue([t("2026-12", { commission: 500, commissionPaid: 0 })]);
    expect((await forwardsService.getOverview(admin, NOW)).currentMonth.toCome).toBe(500);
  });

  it("next month and next 12 with last year: null vs 0", async () => {
    vi.mocked(repo.getMonthlyTotals).mockResolvedValue([
      t("2026-12", { commission: 100 }),
      t("2027-01", { commission: 200 }),
      t("2025-12", { bookings: 1, commission: 0 }), // had bookings, 0 commission -> 0
      // 2026-01 has no rows -> null
    ]);
    const o = await forwardsService.getOverview(admin, NOW);
    expect(o.months[0].lastYearCommission).toBe(0);
    expect(o.months[1].lastYearCommission).toBeNull();
    expect(o.nextMonth).toMatchObject({ month: "2027-01", commission: 200, lastYearCommission: null, travelFrom: "2027-02-26", travelTo: "2027-03-28" });
    expect(o.next12.lastYearCommission).toBe(0);
  });

  it("next12.lastYearCommission is null when no last-year month had bookings", async () => {
    vi.mocked(repo.getMonthlyTotals).mockResolvedValue([t("2026-12")]);
    expect((await forwardsService.getOverview(admin, NOW)).next12.lastYearCommission).toBeNull();
  });

  it("biggestMonth: the largest, earliest on a tie, null when all zero", async () => {
    vi.mocked(repo.getMonthlyTotals).mockResolvedValue([t("2026-12", { commission: 10 }), t("2027-02", { commission: 90 }), t("2027-03", { commission: 90 })]);
    expect((await forwardsService.getOverview(admin, NOW)).biggestMonth).toEqual({ month: "2027-02", commission: 90 });
    vi.mocked(repo.getMonthlyTotals).mockResolvedValue([]);
    const o = await forwardsService.getOverview(admin, NOW);
    expect(o.biggestMonth).toBeNull();
    expect(o.balances.paidShare).toBe(0);
    expect(o.balances.lastUnpaidTravelDate).toBeNull();
  });

  it("reconciles months, next12, operators and agents; paid + unpaid = commission", async () => {
    vi.mocked(repo.getMonthlyTotals).mockResolvedValue([
      t("2026-12", { commission: 0.1, commissionPaid: 0.1 }),
      t("2027-01", { commission: 0.2, commissionPaid: 0 }),
      t("2027-02", { commission: 100.07, commissionPaid: 50.03 }),
    ]);
    vi.mocked(repo.getOperatorBookingCommission).mockResolvedValue([
      { id: "op1", name: "Jet2", commission: 60.2 },
      { id: null, name: null, commission: 10 },
    ]);
    vi.mocked(repo.getOperatorUpsellCommission).mockResolvedValue([
      { id: "op1", name: "Jet2", commission: 5 },
      { id: "op2", name: "TUI", commission: 25.17 },
    ]);
    vi.mocked(repo.getAgentTotals).mockResolvedValue([
      { id: "a1", name: "Ann", bookings: 2, commission: 70.27 },
      { id: "a2", name: "Bob", bookings: 1, commission: 30.1 },
    ]);
    const o = await forwardsService.getOverview(admin, NOW);
    const total = 100.37;
    const sum = (xs: number[]) => Math.round(xs.reduce((s, x) => s + Math.round(x * 100), 0)) / 100;
    expect(sum(o.months.map((m) => m.commission))).toBe(total);
    expect(o.next12.commission).toBe(total);
    expect(sum(o.byOperator.map((r) => r.commission))).toBe(total);
    expect(sum(o.byAgent.map((r) => r.commission))).toBe(total);
    for (const m of o.months) expect(Math.round(m.commissionPaid * 100) + Math.round(m.commissionUnpaid * 100)).toBe(Math.round(m.commission * 100));
    expect(o.balances.commissionPaid + o.balances.commissionUnpaid).toBeCloseTo(total, 10);
  });

  it("byOperator merges booking and upsell rows, sorts desc, names Unknown", async () => {
    vi.mocked(repo.getOperatorBookingCommission).mockResolvedValue([
      { id: "op1", name: "Jet2", commission: 60 },
      { id: null, name: null, commission: 10 },
    ]);
    vi.mocked(repo.getOperatorUpsellCommission).mockResolvedValue([{ id: "op2", name: "TUI", commission: 90 }, { id: "op1", name: "Jet2", commission: 5 }]);
    const o = await forwardsService.getOverview(admin, NOW);
    expect(o.byOperator).toEqual([
      { id: "op2", name: "TUI", commission: 90 },
      { id: "op1", name: "Jet2", commission: 65 },
      { id: null, name: "Unknown operator", commission: 10 },
    ]);
  });

  it("byAgent names Unassigned and keeps suspended users' money", async () => {
    vi.mocked(repo.getAgentTotals).mockResolvedValue([
      { id: null, name: null, bookings: 1, commission: 5 },
      { id: "a1", name: "Suspended Sam", bookings: 3, commission: 50 },
    ]);
    const o = await forwardsService.getOverview(admin, NOW);
    expect(o.byAgent).toEqual([
      { id: "a1", name: "Suspended Sam", bookings: 3, commission: 50 },
      { id: null, name: "Unassigned", bookings: 1, commission: 5 },
    ]);
  });

  describe("target from the company monthly target", () => {
    it("fetches each calendar year once and maps across the year boundary", async () => {
      vi.mocked(repo.getOrgTargetsForYear).mockImplementation(async (_o, year) =>
        year === 2026 ? new Map([[12, 4000]]) : new Map([[1, 5000], [2, 0]]),
      );
      const o = await forwardsService.getOverview(admin, NOW);
      expect(repo.getOrgTargetsForYear).toHaveBeenCalledTimes(2);
      expect(repo.getOrgTargetsForYear).toHaveBeenCalledWith("o1", 2026);
      expect(repo.getOrgTargetsForYear).toHaveBeenCalledWith("o1", 2027);
      expect(o.months[0].target).toBe(4000);
      expect(o.months[1].target).toBe(5000);
      expect(o.months[2].target).toBeNull(); // 0 = not set
      expect(o.months[3].target).toBeNull(); // no target
    });
  });
});

function raw(over: Partial<ForwardBookingRaw> = {}): ForwardBookingRaw {
  return {
    bookingId: "b1", clientId: "c1", transactionId: "t1", firstName: "Ann", surename: "Lee", title: "Crete", destination: "Crete",
    travelDate: "2027-02-03", operatorName: "Jet2", commission: 100, sales: 1000, fullyPaid: false, agentName: "Bob", ...over,
  };
}

describe("getUpcoming", () => {
  it("queries payment dates [today, today+days] as travel dates + 56 and totals them", async () => {
    vi.mocked(repo.listBookings).mockResolvedValue([raw(), raw({ bookingId: "b2", fullyPaid: true, commission: 50.5, travelDate: "2027-02-04" })]);
    const r = await forwardsService.getUpcoming(admin, 14, NOW);
    expect(repo.listBookings).toHaveBeenCalledWith("o1", "2027-02-02", "2027-02-15");
    expect(r.bookings[0]).toMatchObject({ clientName: "Ann Lee", paymentDate: "2026-12-09", fullyPaid: false });
    expect(r.totals).toEqual({ bookings: 2, commission: 150.5, bookingsUnpaid: 1 });
    expect(r.from).toBe("2026-12-08");
    expect(r.to).toBe("2026-12-21");
  });
});

describe("getUpcoming window", () => {
  it("covers N calendar dates: payment today+13 is in, today+14 is out (days=14)", async () => {
    vi.mocked(repo.listBookings).mockResolvedValue([]);
    await forwardsService.getUpcoming(admin, 14, NOW);
    const [, from, to] = vi.mocked(repo.listBookings).mock.calls[0];
    // payment date = travel - 56; today = 2026-12-08, so today+13 = 2026-12-21 pays from travel 2027-02-15
    expect(to).toBe("2027-02-15");
    expect(to).not.toBe("2027-02-16");
    expect(from).toBe("2027-02-02");
  });
  it("days=1 is today only", async () => {
    vi.mocked(repo.listBookings).mockResolvedValue([]);
    const r = await forwardsService.getUpcoming(admin, 1, NOW);
    expect(r.from).toBe(r.to);
    expect(vi.mocked(repo.listBookings).mock.calls[0][1]).toBe(vi.mocked(repo.listBookings).mock.calls[0][2]);
  });
});

describe("operator labels", () => {
  it("keeps distinct operators with empty names apart and the null id as one row", async () => {
    vi.mocked(repo.getOperatorBookingCommission).mockResolvedValue([
      { id: "aaaaaaaa-1111", name: "", commission: 1 },
      { id: "bbbbbbbb-2222", name: null, commission: 2 },
      { id: null, name: null, commission: 3 },
    ]);
    vi.mocked(repo.getOperatorUpsellCommission).mockResolvedValue([{ id: null, name: null, commission: 4 }]);
    const o = await forwardsService.getOverview(admin, NOW);
    expect(o.byOperator).toEqual([
      { id: null, name: "Unknown operator", commission: 7 },
      { id: "bbbbbbbb-2222", name: "Operator bbbbbbbb", commission: 2 },
      { id: "aaaaaaaa-1111", name: "Operator aaaaaaaa", commission: 1 },
    ]);
  });
});

describe("getMonthBookings", () => {
  it("returns rows with agent names and totals", async () => {
    vi.mocked(repo.listBookings).mockResolvedValue([raw(), raw({ bookingId: "b2", fullyPaid: true, commission: 50, sales: 500 })]);
    const r = await forwardsService.getMonthBookings(admin, "2026-12", NOW);
    expect(repo.listBookings).toHaveBeenCalledWith("o1", "2027-01-26", "2027-02-25");
    expect(r.bookings[0].agentName).toBe("Bob");
    expect(r.totals).toEqual({ bookings: 2, commission: 150, commissionPaid: 50, commissionUnpaid: 100, sales: 1500 });
  });
  it("accepts a month from last year, rejects others with 400", async () => {
    vi.mocked(repo.listBookings).mockResolvedValue([]);
    await expect(forwardsService.getMonthBookings(admin, "2026-01", NOW)).resolves.toBeDefined();
    await expect(forwardsService.getMonthBookings(admin, "2027-12", NOW)).rejects.toMatchObject({ statusCode: 400 });
    await expect(forwardsService.getMonthBookings(admin, "2025-11", NOW)).rejects.toMatchObject({ statusCode: 400 });
    await expect(forwardsService.getMonthBookings(admin, "2020-01", NOW)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("exportCsv", () => {
  it("names the file with the London date", async () => {
    const r = await forwardsService.exportCsv(admin, new Date("2026-06-30T23:30:00Z"));
    expect(r.filename).toBe("forwards-2026-07-01.csv");
    expect(r.csv.split("\r\n")).toHaveLength(15); // header + 12 + total + trailing
  });

  describe("breakEven from the active shops", () => {
    it("one query spans both calendar years and maps rows onto the rolling months", async () => {
      vi.mocked(repo.getShopBreakEvenTotals).mockResolvedValue([
        { year: 2026, month: 12, total: 1500.1 },
        { year: 2027, month: 1, total: 2000 },
        { year: 2027, month: 3, total: 0 },
      ]);
      const o = await forwardsService.getOverview(admin, NOW);
      expect(repo.getShopBreakEvenTotals).toHaveBeenCalledTimes(1);
      expect(repo.getShopBreakEvenTotals).toHaveBeenCalledWith("o1", 202612, 202711);
      expect(o.months[0].breakEven).toBe(1500.1);
      expect(o.months[1].breakEven).toBe(2000);
      expect(o.months[2].breakEven).toBeNull(); // total <= 0 = not set
      expect(o.months[3].breakEven).toBeNull();
    });
    it("is null everywhere when nothing is set, and the target is unaffected", async () => {
      vi.mocked(repo.getOrgTargetsForYear).mockImplementation(async (_o, year) => (year === 2026 ? new Map([[12, 4000]]) : new Map()));
      const o = await forwardsService.getOverview(admin, NOW);
      expect(o.months.every((m) => m.breakEven === null)).toBe(true);
      expect(o.months[0].target).toBe(4000);
    });
  });
});
