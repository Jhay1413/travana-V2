import { describe, it, expect } from "vitest";
import {
  barHeightPx, formatDay, formatDayMonth, formatGbp, formatMonthYear, formatPeriod, formatPlanPrice, freeMonths, invoiceStatusPill, joinAddress,
  methodBadge, monthlyTotals, paymentKind, usageBarPercent, usageTone, yearlySavingsCents,
} from "./billing-format";

describe("money", () => {
  it("formats pence as pounds with two decimals and thousands separators", () => {
    expect(formatGbp(0)).toBe("£0.00");
    expect(formatGbp(5)).toBe("£0.05");
    expect(formatGbp(118800)).toBe("£1,188.00");
    expect(formatGbp(-2500)).toBe("-£25.00");
  });

  it("shows plan prices as whole pounds unless there are pence", () => {
    expect(formatPlanPrice(9900)).toBe("£99");
    expect(formatPlanPrice(99000)).toBe("£990");
    expect(formatPlanPrice(9950)).toBe("£99.50");
  });
});

describe("dates (UK time)", () => {
  it("formats day, day + month and month + year", () => {
    expect(formatDay("2027-01-01T00:00:00Z")).toBe("1 Jan 2027");
    expect(formatDayMonth("2027-01-01T00:00:00Z")).toBe("1 January");
    expect(formatMonthYear("2024-03-10T12:00:00Z")).toBe("March 2024");
    expect(formatDay(null)).toBe("");
  });

  it("uses the UK calendar day: 23:30 UTC in summer is already the next day in London", () => {
    expect(formatDay("2026-06-30T23:30:00Z")).toBe("1 Jul 2026");
  });

  it("describes a period within a month, across months, on one day, or unknown", () => {
    expect(formatPeriod("2026-11-01T12:00:00Z", "2026-11-30T12:00:00Z")).toBe("1 to 30 Nov 2026");
    expect(formatPeriod("2026-11-15T12:00:00Z", "2026-12-14T12:00:00Z")).toBe("15 Nov 2026 to 14 Dec 2026");
    expect(formatPeriod("2026-11-01T12:00:00Z", "2026-11-01T13:00:00Z")).toBe("1 Nov 2026");
    expect(formatPeriod(null, "2026-11-01T12:00:00Z")).toBe("1 Nov 2026");
    expect(formatPeriod(null, null)).toBe("");
  });
});

describe("yearly saving", () => {
  it("counts free months and the saving against twelve monthly payments", () => {
    expect(freeMonths(9900, 99000)).toBe(2);
    expect(yearlySavingsCents(9900, 99000)).toBe(19800);
    expect(freeMonths(9900, null)).toBe(0);
    expect(yearlySavingsCents(9900, null)).toBe(0);
  });

  it("never goes negative when the yearly price is higher than twelve months", () => {
    expect(freeMonths(1000, 15000)).toBe(0);
    expect(yearlySavingsCents(1000, 15000)).toBe(0);
  });
});

describe("usage bars", () => {
  it("picks the tone: none without a limit, ok, warn above 85%, over past the limit", () => {
    expect(usageTone(5, null)).toBe("none");
    expect(usageTone(5, 0)).toBe("none");
    expect(usageTone(50, 100)).toBe("ok");
    expect(usageTone(85, 100)).toBe("ok");
    expect(usageTone(86, 100)).toBe("warn");
    expect(usageTone(100, 100)).toBe("warn");
    expect(usageTone(101, 100)).toBe("over");
  });

  it("clamps the bar width to 0-100 and is empty without a limit", () => {
    expect(usageBarPercent(50, 100)).toBe(50);
    expect(usageBarPercent(250, 100)).toBe(100);
    expect(usageBarPercent(5, null)).toBe(0);
    expect(usageBarPercent(0, 10)).toBe(0);
  });
});

describe("invoice chart", () => {
  const inv = (issuedAt: string | null, totalCents: number, status: "paid" | "void" | "draft" | "open" = "paid") => ({ issuedAt, totalCents, status });

  it("sums per UTC month of the chosen year and ignores other years, void, draft and undated invoices", () => {
    const totals = monthlyTotals(
      [inv("2026-01-05T00:00:00Z", 1000), inv("2026-01-20T00:00:00Z", 500), inv("2026-12-01T00:00:00Z", 700, "open"), inv("2025-12-31T23:00:00Z", 9999), inv("2026-03-01T00:00:00Z", 4000, "void"), inv("2026-04-01T00:00:00Z", 4000, "draft"), inv(null, 4000)],
      2026,
    );
    expect(totals).toHaveLength(12);
    expect(totals[0]).toBe(1500);
    expect(totals[11]).toBe(700);
    expect(totals.reduce((a, b) => a + b, 0)).toBe(2200);
  });

  it("scales bars to the biggest month, with a 4px stub for an empty month", () => {
    expect(barHeightPx(1000, 1000)).toBe(62);
    expect(barHeightPx(500, 1000)).toBe(31);
    expect(barHeightPx(1, 1000)).toBe(4);
    expect(barHeightPx(0, 1000)).toBe(4);
    expect(barHeightPx(500, 0)).toBe(4);
    expect(barHeightPx(500, 1000, 100)).toBe(50);
  });
});

describe("labels", () => {
  it("joins the address lines on one line, skipping blanks", () => {
    expect(joinAddress({ addressLine1: "1 High St", addressLine2: null, city: "Leeds", postalCode: "LS1 1AA" })).toBe("1 High St, Leeds, LS1 1AA");
    expect(joinAddress({ addressLine1: " ", addressLine2: null, city: null, postalCode: null })).toBe("");
  });

  it("names the payment kind and badge", () => {
    expect(paymentKind("bacs_debit")).toBe("Direct Debit");
    expect(paymentKind("card")).toBe("card");
    expect(paymentKind(null)).toBe("card");
    expect(methodBadge("card", "Visa ending 4242")).toBe("VISA");
    expect(methodBadge("card", "Mastercard ending 1")).toBe("MAST");
    expect(methodBadge("bacs_debit", "Bacs Direct Debit ending 1234")).toBe("DD");
  });

  it("maps invoice status to the design's pills", () => {
    expect(invoiceStatusPill({ status: "paid", paidLate: false })).toEqual({ label: "Paid", tone: "paid" });
    expect(invoiceStatusPill({ status: "paid", paidLate: true })).toEqual({ label: "Paid late", tone: "late" });
    expect(invoiceStatusPill({ status: "open", paidLate: false })).toEqual({ label: "Due", tone: "due" });
    expect(invoiceStatusPill({ status: "uncollectible", paidLate: false })).toEqual({ label: "Unpaid", tone: "due" });
    expect(invoiceStatusPill({ status: "void", paidLate: false })).toEqual({ label: "Void", tone: "void" });
  });
});
