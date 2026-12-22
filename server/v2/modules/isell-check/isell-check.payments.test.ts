import { describe, expect, it } from "vitest";
import { mapDepositMethod, paidLessMessage, paidOnOf, paymentNote, planTopUp, unreadFactsOf } from "./isell-check.payments";

describe("planTopUp: top Travana up to iSell's total", () => {
  it("staff recorded £500, iSell says £1,864.56 paid: one payment of £1,364.56", () => {
    expect(planTopUp(186456, 50000)).toEqual({ kind: "insert", amountPence: 136456 });
  });
  it("nothing recorded: the whole iSell figure", () => {
    expect(planTopUp(278000, 0)).toEqual({ kind: "insert", amountPence: 278000 });
  });
  it("equal: nothing", () => {
    expect(planTopUp(50000, 50000)).toEqual({ kind: "none" });
  });
  it("iSell shows LESS than recorded: nothing is changed, a warning is raised", () => {
    expect(planTopUp(50000, 60000)).toEqual({ kind: "less", isellPence: 50000, recordedPence: 60000 });
  });
  it("replaying the same figures is naturally safe: once topped up, the next plan is none", () => {
    const first = planTopUp(186456, 50000);
    const recordedAfter = 50000 + (first.kind === "insert" ? first.amountPence : 0);
    expect(planTopUp(186456, recordedAfter)).toEqual({ kind: "none" });
  });
  it("iSell paid nothing: nothing to add", () => {
    expect(planTopUp(0, 0)).toEqual({ kind: "none" });
  });
});

describe("paidLessMessage", () => {
  it("names both figures", () => {
    expect(paidLessMessage(50000, 60000)).toBe("iSell shows £500 paid, Travana has £600 recorded");
    expect(paidLessMessage(128508, 150000)).toBe("iSell shows £1,285.08 paid, Travana has £1,500 recorded");
  });
});

describe("mapDepositMethod", () => {
  it.each([
    ["Cash", "cash"],
    ["cash payment", "cash"],
    ["Visa Debit", "card"],
    ["Mastercard", "card"],
    ["AMEX", "card"],
    ["Credit Card", "card"],
    ["Debit", "card"],
    ["Bank Transfer", "bank_transfer"],
    ["BACS", "bank_transfer"],
    ["Faster Payment", "bank_transfer"],
    ["Cheque", "bank_transfer"],
  ])("%s is %s", (raw, method) => {
    expect(mapDepositMethod(raw)).toEqual({ method, mapped: true });
  });

  it("unknown or missing text falls back to card and says it was not mapped (the raw text then goes in the note)", () => {
    expect(mapDepositMethod("Voucher")).toEqual({ method: "card", mapped: false });
    expect(mapDepositMethod(null)).toEqual({ method: "card", mapped: false });
    expect(mapDepositMethod("")).toEqual({ method: "card", mapped: false });
  });

  it("cash wins over a card word in the same text, and bank over card", () => {
    expect(mapDepositMethod("Cash (card machine broken)").method).toBe("cash");
    expect(mapDepositMethod("Bank transfer by debit").method).toBe("bank_transfer");
  });
});

describe("paidOnOf", () => {
  const checkedAt = new Date("2026-12-18T09:18:00Z");
  it("iSell's deposit date when it has one", () => {
    expect(paidOnOf("2026-11-26", checkedAt)).toBe("2026-11-26");
  });
  it("otherwise the London day of the check", () => {
    expect(paidOnOf(null, checkedAt)).toBe("2026-12-18");
    // 23:30 UTC in summer is already the next London day.
    expect(paidOnOf(null, new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
  });
  it("never later than the day of the check (no payment in the future)", () => {
    expect(paidOnOf("2027-01-05", checkedAt)).toBe("2026-12-18");
  });
});

describe("paymentNote", () => {
  const at = new Date("2026-12-18T09:18:00Z");
  it("names the check day", () => {
    expect(paymentNote(at, "Visa Debit", true)).toBe("From iSell check 18 Dec 2026");
  });
  it("keeps the raw method text only when it could not be mapped", () => {
    expect(paymentNote(at, "Voucher", false)).toBe("From iSell check 18 Dec 2026 (method: Voucher)");
    expect(paymentNote(at, null, false)).toBe("From iSell check 18 Dec 2026");
  });
  it("says what an overview check did not read", () => {
    expect(paymentNote(at, null, false, { method: true, date: true })).toBe("From iSell check 18 Dec 2026 — method and date not read from iSell");
    expect(paymentNote(at, null, false, { method: true, date: false })).toBe("From iSell check 18 Dec 2026 — method not read from iSell");
    expect(paymentNote(at, "Cash", true, { method: false, date: true })).toBe("From iSell check 18 Dec 2026 — date not read from iSell");
    expect(paymentNote(at, "Cash", true, { method: false, date: false })).toBe("From iSell check 18 Dec 2026");
  });
  it("unreadFactsOf: only an overview check can have unread facts; a full check never does", () => {
    expect(unreadFactsOf("overview", null, null)).toEqual({ method: true, date: true });
    expect(unreadFactsOf("overview", "Cash", null)).toEqual({ method: false, date: true });
    expect(unreadFactsOf("overview", "Cash", "2026-12-01")).toEqual({ method: false, date: false });
    expect(unreadFactsOf("full", null, null)).toEqual({ method: false, date: false });
  });
  it("fits the 200 character column", () => {
    expect(paymentNote(at, "x".repeat(500), false, { method: true, date: true }).length).toBeLessThanOrEqual(200);
  });
});
