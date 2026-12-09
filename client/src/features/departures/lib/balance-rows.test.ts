import { describe, expect, it } from "vitest";
import { balanceCounts, balanceEmpty, balanceStatusLine, dueBadge, filterBalances, paidPill } from "./balance-rows";
import { makeRow } from "./fixtures";
import { ALL_OPTION } from "./ticket-rows";

const ROWS = [
  makeRow({ bookingId: "a", haysRef: "HAY1", leadPassenger: "Zed Z", clientName: "Zed Z", travelDate: "2026-10-22", destination: "Rhodes", operatorName: "TUI", supplierRef: "TUI-9", dueNow: true, finalBalanceDate: "2026-07-24" }),
  makeRow({ bookingId: "b", haysRef: "HAY2", leadPassenger: "Amy A", clientName: "Amy A", travelDate: "2026-10-29", operatorName: "Jet2holidays", checks: { fullyPaid: true } }),
  makeRow({ bookingId: "c", haysRef: "HAY3", leadPassenger: "Bob B", clientName: "Bob B", travelDate: "2026-11-09", operatorName: "TUI", finalBalanceDate: "2026-08-03", dueNow: true }),
];
const ALL = { show: "all", query: "", supplier: ALL_OPTION } as const;

describe("filterBalances", () => {
  it("shows not paid, paid or all, sorted by date", () => {
    expect(filterBalances(ROWS, { ...ALL, show: "unpaid" }).map((r) => r.bookingId)).toEqual(["a", "c"]);
    expect(filterBalances(ROWS, { ...ALL, show: "paid" }).map((r) => r.bookingId)).toEqual(["b"]);
    expect(filterBalances(ROWS, ALL)).toHaveLength(3);
  });
  it("sorts balance due now first, then soonest departure, then name", () => {
    const rows = [
      makeRow({ bookingId: "early-notdue", travelDate: "2027-03-01", dueNow: false, clientName: "A" }),
      makeRow({ bookingId: "late-due", travelDate: "2026-12-20", dueNow: true, clientName: "B" }),
      makeRow({ bookingId: "soon-due", travelDate: "2026-11-02", dueNow: true, clientName: "C" }),
      makeRow({ bookingId: "soon-due-a", travelDate: "2026-11-02", dueNow: true, clientName: "A" }),
      makeRow({ bookingId: "mid-notdue", travelDate: "2027-01-05", dueNow: false, clientName: "A" }),
    ];
    expect(filterBalances(rows, ALL).map((r) => r.bookingId)).toEqual(["soon-due-a", "soon-due", "late-due", "mid-notdue", "early-notdue"]);
  });
  it("filters by supplier", () => {
    expect(filterBalances(ROWS, { ...ALL, supplier: "TUI" }).map((r) => r.bookingId)).toEqual(["a", "c"]);
  });
  it("searches HAY ref, passenger, destination, supplier and supplier ref", () => {
    expect(filterBalances(ROWS, { ...ALL, query: "hay2" }).map((r) => r.bookingId)).toEqual(["b"]);
    expect(filterBalances(ROWS, { ...ALL, query: "bob" }).map((r) => r.bookingId)).toEqual(["c"]);
    expect(filterBalances(ROWS, { ...ALL, query: "rhodes" }).map((r) => r.bookingId)).toEqual(["a"]);
    expect(filterBalances(ROWS, { ...ALL, query: "tui-9" }).map((r) => r.bookingId)).toEqual(["a"]);
  });
});

describe("counts and copy", () => {
  it("counts paid, unpaid, due now and not due yet", () => {
    expect(balanceCounts(ROWS)).toEqual({ total: 3, paid: 1, unpaid: 2, dueNow: 2, notDueYet: 0 });
    const mixed = [...ROWS, makeRow({ bookingId: "d", dueNow: false, finalBalanceDate: "2027-01-01" })];
    expect(balanceCounts(mixed)).toEqual({ total: 4, paid: 1, unpaid: 3, dueNow: 2, notDueYet: 1 });
  });
  it("writes the status line distinguishing due now from not due yet", () => {
    expect(balanceStatusLine({ total: 10, paid: 3, unpaid: 7, dueNow: 4, notDueYet: 3 })).toBe(
      "10 bookings · 3 fully paid · 7 still to pay: 4 balance due now, 3 not due yet",
    );
  });
  it("picks the empty state", () => {
    expect(balanceEmpty({ ...ALL, show: "unpaid" }).title).toBe("Everything is paid");
    expect(balanceEmpty({ ...ALL, show: "unpaid", supplier: "TUI" }).title).toBe("No bookings match");
  });
});

describe("paidPill", () => {
  it("maps paid, soon and later", () => {
    expect(paidPill(true, 1)).toEqual({ label: "Paid", tone: "good" });
    expect(paidPill(false, 7)).toEqual({ label: "Not paid", tone: "warn" });
    expect(paidPill(false, 8)).toEqual({ label: "Not paid", tone: "plain" });
  });
});

describe("dueBadge", () => {
  it("says Balance due now, or Due <final-balance date>, and nothing once paid; never a pound amount", () => {
    expect(dueBadge({ dueNow: true, finalBalanceDate: "2026-07-24", checks: makeRow().checks })).toEqual({ label: "Balance due", tone: "bad" });
    expect(dueBadge({ dueNow: false, finalBalanceDate: "2027-01-05", checks: makeRow().checks })).toEqual({ label: "Due 5 Jan", tone: "plain" });
    expect(dueBadge({ dueNow: false, finalBalanceDate: "2027-01-05", checks: makeRow({ checks: { fullyPaid: true } }).checks })).toBeNull();
  });
});
