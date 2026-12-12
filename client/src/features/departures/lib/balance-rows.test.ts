import { describe, expect, it } from "vitest";
import { balanceEmpty, balanceStatusLine, dueBadge, paidPill } from "./balance-rows";
import { makeRow } from "./fixtures";
import { ALL_OPTION } from "./ticket-rows";

const ALL = { show: "all", query: "", supplier: ALL_OPTION } as const;

describe("copy", () => {
  it("writes the status line distinguishing due now from not due yet", () => {
    expect(balanceStatusLine({ total: 10, paid: 3, unpaid: 7, dueNow: 4, notDueYet: 3 })).toBe(
      "10 bookings · 3 fully paid · 7 still to pay: 4 balance due now, 3 not due yet",
    );
    expect(balanceStatusLine({ total: 1, paid: 0, unpaid: 1, dueNow: 1, notDueYet: 0 })).toBe(
      "1 booking · 0 fully paid · 1 still to pay: 1 balance due now, 0 not due yet",
    );
  });
  it("picks the empty state", () => {
    expect(balanceEmpty({ ...ALL, show: "unpaid" }).title).toBe("Everything is paid");
    expect(balanceEmpty({ ...ALL, show: "unpaid", supplier: "TUI" }).title).toBe("No bookings match");
    expect(balanceEmpty({ ...ALL, show: "unpaid", query: "x" }).title).toBe("No bookings match");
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
