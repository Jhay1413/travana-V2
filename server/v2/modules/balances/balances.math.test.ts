import { describe, expect, it } from "vitest";
import {
  amountRefusal,
  bucketOf,
  canMoveDue,
  dueMoveRefusal,
  effectiveDue,
  formatLongDate,
  formatPounds,
  latestAllowedDue,
  nextStageOf,
  paidStateOf,
  paymentDateRefusal,
  paymentFits,
  paymentLabels,
  pctPaid,
  penceToDecimal,
  statusOf,
  toPence,
  totalPenceOf,
} from "./balances.math";

describe("pence", () => {
  it("reads numeric(10,2) text and numbers as whole pence, junk as 0", () => {
    expect(toPence("1234.50")).toBe(123450);
    expect(toPence("0.07")).toBe(7);
    expect(toPence(19.99)).toBe(1999);
    expect(toPence(null)).toBe(0);
    expect(toPence("abc")).toBe(0);
  });

  it("writes pence back as two-decimal text", () => {
    expect(penceToDecimal(12050)).toBe("120.50");
    expect(penceToDecimal(5)).toBe("0.05");
    expect(penceToDecimal(100)).toBe("1.00");
  });

  it("formats pounds without pence when whole", () => {
    expect(formatPounds(123400)).toBe("£1,234");
    expect(formatPounds(123450)).toBe("£1,234.50");
    expect(formatPounds(5)).toBe("£0.05");
  });
});

describe("totalPenceOf (sales - discounts + service charge + extras + active upsells)", () => {
  it("adds every part exactly", () => {
    expect(totalPenceOf({ salesPrice: "2000.10", discounts: "100.05", serviceCharge: "25.00", extras: "150.20", upsells: "40.00" })).toBe(211525);
  });
  it("missing parts count as 0 and a booking with no price totals 0", () => {
    expect(totalPenceOf({ salesPrice: null, discounts: null, serviceCharge: null, extras: null, upsells: null })).toBe(0);
  });
  it("is exact where floating point is not (0.1 + 0.2)", () => {
    expect(totalPenceOf({ salesPrice: "0.10", discounts: null, serviceCharge: "0.20", extras: null, upsells: null })).toBe(30);
  });
});

describe("paidStateOf", () => {
  it("paid in full when payments reach a total above 0 (wallet credit is part of paid)", () => {
    expect(paidStateOf({ totalPence: 100000, paidPence: 100000, legacyTick: false })).toMatchObject({ paidInFull: true, paidVia: "payments", stillToPayPence: 0, owing: false });
  });
  it("part paid owes the rest and never shows 100%", () => {
    const s = paidStateOf({ totalPence: 30000, paidPence: 29999, legacyTick: false });
    expect(s).toMatchObject({ paidInFull: false, paidVia: null, stillToPayPence: 1, owing: true, pctPaid: 99 });
  });
  it("the old tick counts when payments do not reach the total", () => {
    expect(paidStateOf({ totalPence: 50000, paidPence: 0, legacyTick: true })).toMatchObject({ paidInFull: true, paidVia: "tick", stillToPayPence: 0 });
  });
  it("payments win over the tick for paidVia", () => {
    expect(paidStateOf({ totalPence: 50000, paidPence: 50000, legacyTick: true }).paidVia).toBe("payments");
  });
  it("a total of 0 is never paid by payments and is 'no price set', outside owing", () => {
    expect(paidStateOf({ totalPence: 0, paidPence: 0, legacyTick: false })).toMatchObject({ paidInFull: false, noTotal: true, owing: false, stillToPayPence: 0 });
    expect(paidStateOf({ totalPence: -500, paidPence: 0, legacyTick: false }).noTotal).toBe(true);
  });
  it("an overpayment (the total fell after payments) is paid, owing nothing", () => {
    expect(paidStateOf({ totalPence: 40000, paidPence: 45000, legacyTick: false })).toMatchObject({ paidInFull: true, stillToPayPence: 0 });
  });
});

describe("pctPaid", () => {
  it("floors, caps at 100 and is 0 for no total", () => {
    expect(pctPaid(1, 3)).toBe(33);
    expect(pctPaid(2, 3)).toBe(66);
    expect(pctPaid(150, 100)).toBe(100);
    expect(pctPaid(50, 0)).toBe(0);
    expect(pctPaid(0, 100)).toBe(0);
  });
});

describe("buckets at the 0 / 6 / 7 / 31 / 32 boundaries", () => {
  it("splits by days to the due date", () => {
    expect(bucketOf(-1)).toBe("overdue");
    expect(bucketOf(0)).toBe("week");
    expect(bucketOf(6)).toBe("week");
    expect(bucketOf(7)).toBe("month");
    expect(bucketOf(31)).toBe("month");
    expect(bucketOf(32)).toBe("later");
  });
  it("status: paid, no price and the buckets", () => {
    const owing = paidStateOf({ totalPence: 100, paidPence: 0, legacyTick: false });
    expect(statusOf(owing, -3)).toBe("overdue");
    expect(statusOf(paidStateOf({ totalPence: 100, paidPence: 100, legacyTick: false }), -3)).toBe("paid");
    expect(statusOf(paidStateOf({ totalPence: 0, paidPence: 0, legacyTick: false }), -3)).toBe("no_total");
  });
});

describe("due dates", () => {
  it("a moved date wins, else travel date minus the operator's weeks (14 when none)", () => {
    expect(effectiveDue("2027-01-05", "2027-03-01", 14)).toBe("2027-01-05");
    expect(effectiveDue(null, "2027-03-01", 14)).toBe("2026-11-23");
    expect(effectiveDue(null, "2027-03-01", null)).toBe("2026-11-23");
    expect(effectiveDue(null, "2027-03-01", 8)).toBe("2027-01-04");
  });

  it("the latest allowed date is 14 days before travel, across a BST change", () => {
    expect(latestAllowedDue("2027-03-29")).toBe("2027-03-15");
    expect(latestAllowedDue("2027-01-10")).toBe("2026-12-27");
  });

  it("can be moved only while the latest allowed day is still ahead", () => {
    expect(canMoveDue("2027-01-10", "2026-12-26")).toBe(true);
    expect(canMoveDue("2027-01-10", "2026-12-27")).toBe(false);
  });

  const base = { currentDue: "2026-12-20", travelDate: "2027-02-01", todayYmd: "2026-12-17" };
  it("refuses today or earlier, later than 2 weeks before travel, the same date, and a booking too close to travel", () => {
    expect(dueMoveRefusal({ ...base, newDue: "2026-12-17" })).toMatchObject({ status: 400, message: "Pick a new date after today." });
    expect(dueMoveRefusal({ ...base, newDue: "2027-01-19" })).toMatchObject({ status: 400 });
    expect(dueMoveRefusal({ ...base, newDue: "2027-01-19" })?.message).toContain("2 weeks before they travel");
    expect(dueMoveRefusal({ ...base, newDue: "2026-12-20" })).toMatchObject({ status: 400, message: "That is already the due date." });
    expect(dueMoveRefusal({ ...base, travelDate: "2026-12-30", newDue: "2026-12-18" })).toMatchObject({ status: 409 });
  });
  it("allows earlier dates and the latest allowed date itself", () => {
    expect(dueMoveRefusal({ ...base, newDue: "2026-12-18" })).toBeNull();
    expect(dueMoveRefusal({ ...base, newDue: "2027-01-18" })).toBeNull();
  });
  it("writes the date long", () => {
    expect(formatLongDate("2027-03-14")).toBe("14 March 2027");
  });
});

describe("payment rules", () => {
  it("refuses 0, negative, fractional and oversized amounts", () => {
    expect(amountRefusal(0)).not.toBeNull();
    expect(amountRefusal(-5)).not.toBeNull();
    expect(amountRefusal(10.5)).not.toBeNull();
    expect(amountRefusal(100_000_000)).not.toBeNull();
    expect(amountRefusal(1)).toBeNull();
    expect(amountRefusal(99_999_999)).toBeNull();
  });

  it("dates run from the booking's day to today, never the future", () => {
    expect(paymentDateRefusal("2026-12-18", "2026-12-17", "2026-12-01")).toMatch(/future/);
    expect(paymentDateRefusal("2026-11-30", "2026-12-17", "2026-12-01")).toMatch(/before the booking/);
    expect(paymentDateRefusal("2026-12-01", "2026-12-17", "2026-12-01")).toBeNull();
    expect(paymentDateRefusal("2026-12-17", "2026-12-17", null)).toBeNull();
  });

  it("a payment fits up to the total; an edit that does not raise the amount always fits", () => {
    expect(paymentFits(5000, 10000, 5000)).toBe(true);
    expect(paymentFits(5001, 10000, 5000)).toBe(false);
    expect(paymentFits(3000, 10000, 9000, 4000)).toBe(true);
    // Edit up to the old amount plus what is still to pay.
    expect(paymentFits(5000, 10000, 5000, 4000)).toBe(true);
    expect(paymentFits(5001, 10000, 5000, 4000)).toBe(false);
  });

  it("labels: first is the Deposit, the one that reaches the total is the Balance, others Part payment", () => {
    const labels = paymentLabels(
      [
        { id: "c", amountPence: 4000, paidAt: "2026-12-10", createdAt: "2026-12-10T10:00:00Z" },
        { id: "a", amountPence: 2000, paidAt: "2026-12-01", createdAt: "2026-12-01T10:00:00Z" },
        { id: "b", amountPence: 2000, paidAt: "2026-12-05", createdAt: "2026-12-05T10:00:00Z" },
      ],
      8000,
    );
    expect(labels.get("a")).toBe("Deposit");
    expect(labels.get("b")).toBe("Part payment");
    expect(labels.get("c")).toBe("Balance");
  });

  it("wallet credit counts before the first payment", () => {
    const labels = paymentLabels([{ id: "a", amountPence: 5000, paidAt: "2026-12-01", createdAt: null }], 8000, 3000);
    expect(labels.get("a")).toBe("Balance");
  });
});

describe("reminder stages", () => {
  it("the next stage follows the reminders sent in the cycle and ends after the third", () => {
    expect([0, 1, 2, 3, 4].map(nextStageOf)).toEqual([1, 2, 3, null, null]);
  });
});
