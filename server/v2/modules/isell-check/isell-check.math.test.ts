import { describe, expect, it } from "vitest";
import { ukDateString } from "../../utils/london-dates";
import { hay6740030, hay6765189, overview6740030, withPath } from "./isell-check.fixtures";
import { deriveBalanceStatus, deriveDirectDebit, serverFlagsOf } from "./isell-check.math";
import { parseIsellCheck } from "./isell-check.validator";

function input(raw: Record<string, unknown>) {
  const r = parseIsellCheck(raw);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.data;
}

describe("deriveBalanceStatus", () => {
  it("paid when the balance is 0, even with a due date long past", () => {
    expect(deriveBalanceStatus(0, "2026-12-15", "2026-12-18")).toBe("paid");
  });
  it("overdue only when the due date is strictly before today and money is owed", () => {
    expect(deriveBalanceStatus(100, "2026-12-17", "2026-12-18")).toBe("overdue");
    expect(deriveBalanceStatus(100, "2026-12-18", "2026-12-18")).toBe("due");
    expect(deriveBalanceStatus(100, "2026-12-19", "2026-12-18")).toBe("due");
  });
  it("a due booking flips to overdue as the London day rolls over (BST: 23:30 UTC is already tomorrow in London)", () => {
    const dueOn = "2027-06-10";
    expect(deriveBalanceStatus(100, dueOn, ukDateString(new Date("2027-06-10T22:30:00Z")))).toBe("due");
    // 23:30 UTC on the 10th is 00:30 BST on the 11th.
    expect(deriveBalanceStatus(100, dueOn, ukDateString(new Date("2027-06-10T23:30:00Z")))).toBe("overdue");
  });
  it("in winter (GMT) London and UTC dates agree", () => {
    expect(deriveBalanceStatus(100, "2026-12-10", ukDateString(new Date("2026-12-10T23:30:00Z")))).toBe("due");
  });
});

describe("deriveDirectDebit (42 to 56 days before departure, inclusive)", () => {
  const departure = "2027-05-08";
  const dueDaysBefore = (n: number): string => new Date(Date.parse(`${departure}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  it.each([
    [41, false],
    [42, true],
    [49, true],
    [56, true],
    [57, false],
    [0, false],
  ])("due %i days before departure -> %s", (days, expected) => {
    expect(deriveDirectDebit(dueDaysBefore(days), departure)).toBe(expected);
  });
  it("a due date after departure is not direct debit", () => {
    expect(deriveDirectDebit("2027-05-20", departure)).toBe(false);
  });
});

describe("serverFlagsOf", () => {
  it("HAY-6740030: the costings deposit differs from the receipts deposit (totals add up, 4 passengers)", () => {
    expect(serverFlagsOf(input(hay6740030()), { bookingPartySize: 4 })).toEqual(["costings_deposit_mismatch"]);
  });

  it("HAY-6765189: clean (a 0.00 costings deposit on a fully paid booking differs from 2780 and is flagged)", () => {
    expect(serverFlagsOf(input(hay6765189()), { bookingPartySize: 2 })).toEqual(["costings_deposit_mismatch"]);
  });

  it("a null costings deposit is not compared", () => {
    expect(serverFlagsOf(input(withPath(hay6765189(), "payments.costings_deposit", null)), { bookingPartySize: 2 })).toEqual([]);
  });

  it("deposit + balance different from the gross total", () => {
    const c = input(withPath(withPath(hay6765189(), "payments.costings_deposit", null), "payments.balance_due", 10));
    expect(serverFlagsOf(c, { bookingPartySize: 2 })).toEqual(["totals_mismatch"]);
  });

  it("due date after departure", () => {
    const c = input(withPath(withPath(hay6765189(), "payments.costings_deposit", null), "payment_due_date", "2026-12-24"));
    expect(serverFlagsOf(c, { bookingPartySize: 2 })).toEqual(["due_after_departure"]);
  });

  it("passenger numbers that do not add up, and a list with no or two leads", () => {
    const base = withPath(hay6765189(), "payments.costings_deposit", null);
    expect(serverFlagsOf(input(withPath(base, "party.total_passengers", 3)), { bookingPartySize: 3 })).toEqual(["passenger_count_mismatch"]);
    const noLead = withPath(base, "passengers", [
      { first_name: "A", last_name: "B", date_of_birth: "1970-01-07", lead: false },
      { first_name: "C", last_name: "D", date_of_birth: "1973-05-26", lead: false },
    ]);
    expect(serverFlagsOf(input(noLead), { bookingPartySize: 2 })).toEqual(["lead_mismatch"]);
    const twoLeads = withPath(base, "passengers", [
      { first_name: "A", last_name: "B", date_of_birth: "1970-01-07", lead: true },
      { first_name: "C", last_name: "D", date_of_birth: "1973-05-26", lead: true },
    ]);
    expect(serverFlagsOf(input(twoLeads), { bookingPartySize: 2 })).toEqual(["lead_mismatch"]);
  });

  it("iSell party size different from our booking is flagged, not rejected; unknown size is not compared", () => {
    const c = input(withPath(hay6765189(), "payments.costings_deposit", null));
    expect(serverFlagsOf(c, { bookingPartySize: 3 })).toEqual(["party_differs_from_booking"]);
    expect(serverFlagsOf(c, { bookingPartySize: null })).toEqual([]);
  });
});

describe("serverFlagsOf for an overview check", () => {
  it("is quiet for a normal overview (no costings, passenger, lead or party flags)", () => {
    expect(serverFlagsOf(input(overview6740030()), { bookingPartySize: 9, recordedPaidPence: 50000 })).toEqual([]);
  });
  it("flags a due date after departure and paid less than recorded", () => {
    const c = input(withPath(overview6740030(), "payment_due_date", "2027-06-01"));
    expect(serverFlagsOf(c, { bookingPartySize: null, recordedPaidPence: 60000 })).toEqual(["due_after_departure", "paid_less_than_recorded"]);
  });
  it("flags totals_mismatch only when a total was given", () => {
    const withTotal = input(withPath(overview6740030(), "pricing", { gross_total_price: 2000 }));
    expect(serverFlagsOf(withTotal, { bookingPartySize: null })).toEqual(["totals_mismatch"]);
    const matching = input(withPath(overview6740030(), "pricing", { gross_total_price: 1785.08 }));
    expect(serverFlagsOf(matching, { bookingPartySize: null })).toEqual([]);
  });
  it("derives status and direct debit from the dates as for a full check", () => {
    expect(deriveBalanceStatus(128508, "2027-01-30", "2026-12-21")).toBe("due");
    expect(deriveDirectDebit("2027-03-20", "2027-05-08")).toBe(true);
  });
});

describe("no due date from iSell", () => {
  it("makes no due or overdue claim: paid when nothing is owed, otherwise just no status", () => {
    expect(deriveBalanceStatus(0, null, "2026-12-21")).toBe("paid");
    expect(deriveBalanceStatus(144711, null, "2026-12-21")).toBeNull();
    expect(deriveDirectDebit(null, "2027-05-08")).toBe(false);
  });
});
