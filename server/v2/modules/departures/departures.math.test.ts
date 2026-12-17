import { describe, it, expect } from "vitest";
import { balancesDueDates, bucketNotPaid, canComplete, daysUntil, finalBalanceDate, isBalanceDue, patchFor, stampWhat, summarise, toDepartureRow } from "./departures.math";
import type { DepartureChecks, DepartureRow } from "./departures.types";

const NONE: DepartureChecks = { checkIn: false, ticketsInHouse: false, passportInfo: false, ticketsPickUp: false, completed: false, fullyPaid: false };

function row(travelDate: string, checks: Partial<DepartureChecks> = {}, dueNow?: boolean): DepartureRow {
  return {
    bookingId: travelDate, transactionId: "t", clientId: "c", clientName: "A B", leadPassenger: "A B", travelDate,
    nights: 7, travellers: 2, title: null, destination: null, operatorName: null, operatorLogoUrl: null, haysRef: "H", supplierRef: "S",
    checks: { ...NONE, ...checks }, lastChange: null,
    finalBalanceDate: travelDate, effectiveDue: travelDate, paidVia: null, owing: !checks.fullyPaid, dueNow: dueNow ?? !checks.fullyPaid,
  };
}

describe("canComplete", () => {
  it("needs all four checks, ignoring completed and fullyPaid", () => {
    expect(canComplete({ ...NONE, checkIn: true, ticketsInHouse: true, passportInfo: true, ticketsPickUp: true })).toBe(true);
    expect(canComplete({ ...NONE, checkIn: true, ticketsInHouse: true, passportInfo: true })).toBe(false);
    expect(canComplete({ ...NONE, fullyPaid: true, completed: true })).toBe(false);
  });
});

describe("patchFor", () => {
  it("unticking one of the four also clears completed", () => {
    expect(patchFor("checkIn", false)).toEqual({ checkIn: false, completed: false });
  });
  it("other changes write only their own column", () => {
    expect(patchFor("checkIn", true)).toEqual({ checkIn: true });
    expect(patchFor("completed", false)).toEqual({ completed: false });
    expect(patchFor("fullyPaid", false)).toEqual({ fullyPaid: false });
  });
});

describe("stampWhat", () => {
  it("covers every key", () => {
    expect(stampWhat("checkIn", true)).toBe("Check in");
    expect(stampWhat("checkIn", false)).toBe("Check in unticked");
    expect(stampWhat("completed", true)).toBe("Completed");
    expect(stampWhat("completed", false)).toBe("Reopened");
    expect(stampWhat("fullyPaid", true)).toBe("Fully paid");
    expect(stampWhat("fullyPaid", false)).toBe("Marked not paid");
  });
});

describe("daysUntil", () => {
  it("counts whole calendar days, across a DST change", () => {
    expect(daysUntil("2026-10-20", "2026-10-20")).toBe(0);
    expect(daysUntil("2026-10-20", "2026-10-23")).toBe(3);
    expect(daysUntil("2026-10-24", "2026-10-27")).toBe(3);
    expect(daysUntil("2026-10-20", "2026-10-19")).toBe(-1);
  });
});

describe("summarise", () => {
  const TODAY = "2026-10-20";

  it("is all zeros for an empty window", () => {
    expect(summarise([], TODAY, 7)).toEqual({
      days: 7, upcoming: 0, notCompleted: 0, passportMissing: 0, leavingSoonNotCompleted: 0, notPaid: 0, notPaidSoon: 0,
      travellers: 0, missingBeforeTravel: 0, missingBreakdown: { notPaid: 0, ticketsNotIn: 0, passportMissing: 0 },
      balancesDueByDeparture: { within7Days: 0, days8to14: 0, laterThisMonth: 0, afterThisMonth: 0, total: 0 },
    });
  });

  it("counts not completed, passport missing, leaving soon (3 days) and not paid (7 days)", () => {
    const rows = [
      row("2026-10-20"),
      row("2026-10-23", { passportInfo: true }),
      row("2026-10-24", { passportInfo: true, fullyPaid: true }),
      row("2026-10-26", { completed: true, passportInfo: true, fullyPaid: true }),
      row("2026-11-15", { passportInfo: true }),
    ];
    expect(summarise(rows, TODAY, 30)).toEqual({
      days: 30,
      upcoming: 5,
      notCompleted: 4,
      passportMissing: 1,
      leavingSoonNotCompleted: 2,
      notPaid: 3,
      notPaidSoon: 2,
      travellers: 10,
      missingBeforeTravel: 9,
      missingBreakdown: { notPaid: 3, ticketsNotIn: 5, passportMissing: 1 },
      balancesDueByDeparture: { within7Days: 0, days8to14: 0, laterThisMonth: 0, afterThisMonth: 0, total: 0 },
    });
  });

  it("a completed trip leaving tomorrow is not leaving-soon", () => {
    expect(summarise([row("2026-10-21", { completed: true })], TODAY, 7).leavingSoonNotCompleted).toBe(0);
  });
});

describe("summarise missing items", () => {
  const TODAY = "2026-10-20";
  it("counts each outstanding item kind and sums them", () => {
    const rows = [
      row("2026-10-21", { ticketsInHouse: true, passportInfo: true, fullyPaid: true }),
      row("2026-10-22", { ticketsInHouse: true, passportInfo: true }),
      row("2026-10-23", { fullyPaid: true }),
    ];
    const s = summarise(rows, TODAY, 7);
    expect(s.missingBreakdown).toEqual({ notPaid: 1, ticketsNotIn: 1, passportMissing: 1 });
    expect(s.missingBeforeTravel).toBe(3);
    expect(s.travellers).toBe(6);
    expect(s.upcoming).toBe(3);
  });

  it("an empty window is all zero", () => {
    const s = summarise([], TODAY, 14);
    expect(s).toMatchObject({ upcoming: 0, travellers: 0, missingBeforeTravel: 0 });
  });
});

describe("bucketNotPaid", () => {
  const TODAY = "2026-10-20";
  // TODAY is 2026-10-20; the month ends on 2026-10-31 (11 days away).
  it("splits on the 7/8 and 14/15 day boundaries", () => {
    const b = bucketNotPaid(["2026-10-20", "2026-10-27", "2026-10-28", "2026-11-03", "2026-11-04"], TODAY);
    expect(b).toEqual({ within7Days: 2, days8to14: 2, laterThisMonth: 0, afterThisMonth: 1, total: 5 });
  });

  it("day 15 in the same month is later this month; the month end counts, the 1st after does not", () => {
    const b = bucketNotPaid(["2026-10-31", "2026-11-01"], "2026-10-10");
    expect(b).toEqual({ within7Days: 0, days8to14: 0, laterThisMonth: 1, afterThisMonth: 1, total: 2 });
  });

  it("ignores past dates and handles an empty list", () => {
    expect(bucketNotPaid(["2026-10-19"], TODAY).total).toBe(0);
    expect(bucketNotPaid([], TODAY)).toEqual({ within7Days: 0, days8to14: 0, laterThisMonth: 0, afterThisMonth: 0, total: 0 });
  });
});

describe("balancesDueDates", () => {
  const TODAY = "2026-10-20";
  // 14 weeks = 98 days: 2027-01-26 is exactly 98 days after TODAY. 16 weeks = 112 days: 2027-02-09.
  const c = (travelDate: string, balanceDueWeeks: number | null) => ({ travelDate, effectiveDue: finalBalanceDate(travelDate, balanceDueWeeks) });

  it("a 14 week operator is due on the boundary day and not one day earlier", () => {
    expect(balancesDueDates([c("2027-01-26", 14)], TODAY)).toEqual(["2027-01-26"]);
    expect(balancesDueDates([c("2027-01-27", 14)], TODAY)).toEqual([]);
  });

  it("a 16 week operator is due 14 days earlier than the 14 week default would be", () => {
    expect(balancesDueDates([c("2027-02-09", 16)], TODAY)).toEqual(["2027-02-09"]);
    expect(balancesDueDates([c("2027-02-10", 16)], TODAY)).toEqual([]);
    // 100 days away: outside 14 weeks, inside 16 weeks.
    expect(balancesDueDates([c("2027-01-28", 14), c("2027-01-28", 16)], TODAY)).toEqual(["2027-01-28"]);
  });

  it("no operator or no org_tour_operator row falls back to 14 weeks", () => {
    expect(balancesDueDates([c("2027-01-26", null), c("2027-01-27", null)], TODAY)).toEqual(["2027-01-26"]);
  });

  it("departing today counts, departed yesterday does not", () => {
    expect(balancesDueDates([c("2026-10-20", 14), c("2026-10-19", 14)], TODAY)).toEqual(["2026-10-20"]);
  });
});

describe("finalBalanceDate and isBalanceDue", () => {
  const TODAY = "2026-10-20";
  it("subtracts whole weeks from the travel date, 14 when the operator is unknown", () => {
    expect(finalBalanceDate("2027-01-26", 14)).toBe("2026-10-20");
    expect(finalBalanceDate("2027-02-09", 16)).toBe("2026-10-20");
    expect(finalBalanceDate("2027-01-26", null)).toBe("2026-10-20");
    expect(finalBalanceDate("2026-10-23", 0)).toBe("2026-10-23");
  });

  it("is due on the final-balance day, not the day before; never once departed", () => {
    expect(isBalanceDue("2027-01-26", 14, TODAY)).toBe(true);
    expect(isBalanceDue("2027-01-27", 14, TODAY)).toBe(false);
    expect(isBalanceDue("2026-10-20", 14, TODAY)).toBe(true);
    expect(isBalanceDue("2026-10-19", 14, TODAY)).toBe(false);
  });

  it("0 weeks: a booking 3 days out is not due, the day itself is", () => {
    expect(isBalanceDue("2026-10-23", 0, TODAY)).toBe(false);
    expect(isBalanceDue("2026-10-20", 0, TODAY)).toBe(true);
  });

  it("16 weeks is due 14 days earlier than 14 weeks", () => {
    expect(isBalanceDue("2027-02-09", 16, TODAY)).toBe(true);
    expect(isBalanceDue("2027-02-09", 14, TODAY)).toBe(false);
  });

  it("toDepartureRow marks dueNow only for unpaid bookings", () => {
    const raw = {
      bookingId: "b", transactionId: "t", clientId: "c", firstName: "A", surename: "B", travelDate: "2026-10-25", nights: 7, travellers: 2,
      title: null, destination: null, operatorName: null, operatorLogoUrl: null, haysRef: "H", supplierRef: "S",
      checkIn: null, ticketsInHouse: null, passportInfo: null, ticketsPickUp: null, completed: null, fullyPaid: null,
      lastChangeBy: null, lastChangeByName: null, lastChangeAt: null, lastChangeWhat: null, balanceDueWeeks: 14,
      effectiveDue: "2026-07-19", paidVia: null, owing: true,
    };
    expect(toDepartureRow(raw, TODAY)).toMatchObject({ dueNow: true, finalBalanceDate: "2026-07-19", effectiveDue: "2026-07-19", paidVia: null });
    expect(toDepartureRow({ ...raw, fullyPaid: true, paidVia: "payments", owing: false }, TODAY)).toMatchObject({ dueNow: false, paidVia: "payments" });
    // A booking with no price is never owing, so never due, however late its date.
    expect(toDepartureRow({ ...raw, fullyPaid: false, owing: false }, TODAY)).toMatchObject({ dueNow: false, owing: false });
  });

  it("a moved due date drives dueNow: not due before it, due on it", () => {
    const raw = {
      bookingId: "b", transactionId: "t", clientId: "c", firstName: "A", surename: "B", travelDate: "2026-12-25", nights: 7, travellers: 2,
      title: null, destination: null, operatorName: null, operatorLogoUrl: null, haysRef: "H", supplierRef: "S",
      checkIn: null, ticketsInHouse: null, passportInfo: null, ticketsPickUp: null, completed: null, fullyPaid: false,
      lastChangeBy: null, lastChangeByName: null, lastChangeAt: null, lastChangeWhat: null, balanceDueWeeks: 14,
      effectiveDue: "2026-10-21", paidVia: null, owing: true,
    };
    expect(toDepartureRow(raw, TODAY).dueNow).toBe(false);
    expect(toDepartureRow({ ...raw, effectiveDue: "2026-10-20" }, TODAY).dueNow).toBe(true);
  });
});
