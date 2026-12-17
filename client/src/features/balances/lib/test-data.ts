import type { BalanceDetail, BalanceRow, BalanceSummary } from "../types";

/** Fixtures for the unit tests. Today in these is Tue 15 Dec 2026. */
export const TODAY = "2026-12-15";

export function row(patch: Partial<BalanceRow> = {}): BalanceRow {
  return {
    bookingId: "b1",
    transactionId: "t1",
    clientId: "c1",
    clientName: "Karen Lowe",
    destination: "New York",
    haysRef: "HAY10418",
    passengers: 2,
    agent: { id: "u1", name: "Tina" },
    travelDate: "2027-02-10",
    daysToTravel: 57,
    dueDate: "2026-12-17",
    defaultDueDate: "2026-12-17",
    movedFrom: null,
    daysToDue: 2,
    totalPence: 320000,
    paidPence: 180000,
    stillToPayPence: 140000,
    pctPaid: 56,
    status: "week",
    paidVia: null,
    lastPayment: { paidAt: "2026-10-30", method: "bank_transfer" },
    reminders: { cycle: 0, sent: [], nextStage: 1 },
    ...patch,
  };
}

export function detail(patch: Partial<BalanceDetail> = {}): BalanceDetail {
  return {
    ...row(),
    payments: [],
    dueChanges: [],
    latestAllowedDue: "2027-01-27",
    canMoveDue: true,
    legacyTick: null,
    ...patch,
  };
}

export function summary(patch: Partial<BalanceSummary> = {}): BalanceSummary {
  return {
    today: TODAY,
    monthLabel: "December",
    totalOwingPence: 1234550,
    owingCount: 12,
    overduePence: 420000,
    overdueCount: 3,
    collectedThisMonthPence: 2146000,
    buckets: {
      overdue: { pence: 420000, count: 3, travelWithin14: 1 },
      week: { pence: 300000, count: 2 },
      month: { pence: 514550, count: 5 },
      later: { pence: 0, count: 0 },
    },
    paidInFullCount: 4,
    noTotalCount: 1,
    bulkEligibleCount: 3,
    bulkCap: 200,
    bulkWillSendCount: 3,
    agents: [
      { id: "u2", name: "Sam" },
      { id: "u1", name: "Priya" },
    ],
    ...patch,
  };
}
