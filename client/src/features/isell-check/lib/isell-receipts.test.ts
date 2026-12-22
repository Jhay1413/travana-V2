import { describe, expect, it } from "vitest";
import { isReceiptsCheck, receiptLine, receiptsOf, receiptsTotalPence, refundLine, refundsOf } from "./isell-panel";
import type { IsellCheckView, IsellReceiptsExtras } from "../types";

const check = (over: Partial<IsellCheckView> & IsellReceiptsExtras = {}): IsellCheckView =>
  ({
    id: "c1",
    scope: "receipts",
    checkedAt: "2026-12-21T10:00:00.000Z",
    receivedAt: "2026-12-21T10:00:01.000Z",
    haysRef: "HAY-6435106",
    currency: "GBP",
    grossTotalPence: null,
    grossPackagePence: null,
    depositPaidPence: 100689,
    depositMethod: null,
    depositDate: null,
    costingsDepositPence: null,
    balanceDuePence: 144711,
    paymentDueDate: null,
    departureDate: "2027-08-25",
    balanceStatus: null,
    directDebit: false,
    party: null,
    emailPresent: null,
    emailSource: null,
    grokFlags: [],
    serverFlags: [],
    hotelName: null,
    resort: null,
    ...over,
  }) as IsellCheckView;

const receipts = [
  { id: "17382569", date: "2026-07-13", method: "Visa Debit", totalPence: 18000, cardFeePence: 0, unapportionedPence: 0 },
  { id: "17645193", date: "2026-08-20", method: "Direct Debit Subscription", totalPence: 20670, cardFeePence: 0, unapportionedPence: 0 },
  { id: "x", date: "2026-08-21", method: "Visa Debit", totalPence: -500, cardFeePence: 0, unapportionedPence: 0 },
];

describe("receipts of a check", () => {
  it("only a receipts check has receipts and refunds", () => {
    expect(isReceiptsCheck(check())).toBe(true);
    expect(isReceiptsCheck(check({ scope: "full" }))).toBe(false);
    expect(receiptsOf(check({ receipts }))).toHaveLength(3);
    expect(receiptsOf(check({ scope: "overview", receipts }))).toEqual([]);
    expect(refundsOf(check({ scope: "full", refunds: [{ id: "r", date: null, method: null, amountPence: 100 }] }))).toEqual([]);
  });
  it("a receipts check without the lists reads as empty, not as an error", () => {
    expect(receiptsOf(check())).toEqual([]);
    expect(refundsOf(check())).toEqual([]);
  });
});

describe("receiptLine / refundLine / receiptsTotalPence", () => {
  it("formats amount, method and day", () => {
    expect(receiptLine(receipts[1])).toBe("£206.70 by Direct Debit Subscription on 20 Aug 2026");
    expect(receiptLine({ date: "", method: "", totalPence: 5000 })).toBe("£50");
  });
  it("a refund may have no amount", () => {
    expect(refundLine({ id: "1", date: "2026-09-01", method: "Visa Debit", amountPence: 5000 })).toBe("Refund £50 by Visa Debit on 1 Sep 2026");
    expect(refundLine({ id: null, date: null, method: null, amountPence: null })).toBe("Refund");
  });
  it("totals only positive receipts", () => {
    expect(receiptsTotalPence(receipts)).toBe(38670);
  });
});
