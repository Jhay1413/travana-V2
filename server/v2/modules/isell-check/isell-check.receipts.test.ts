import { describe, expect, it } from "vitest";
import type { IsellReaderReceipt } from "@shared/isell-check/isell-reader.contract";
import { reconcileReceipts, type ReceiptPaymentFact } from "./isell-check.receipts";

const TODAY = "2026-12-21";
const receipt = (id: string, date: string, totalPence: number, method = "Visa Debit"): IsellReaderReceipt => ({ id, date, method, totalPence, cardFeePence: 0, unapportionedPence: 0 });
const pay = (over: Partial<ReceiptPaymentFact> & { id: string }): ReceiptPaymentFact => ({
  amountPence: 18000,
  paidAt: "2026-07-13",
  source: "staff",
  isellReceiptId: null,
  deleted: false,
  edited: false,
  createdAt: new Date("2026-07-13T10:00:00Z"),
  ...over,
});
const run = (receipts: IsellReaderReceipt[], payments: ReceiptPaymentFact[] = [], extra: { refundCount?: number; elsewhere?: string[] } = {}) =>
  reconcileReceipts({ receipts, refundCount: extra.refundCount ?? 0, payments, elsewhereIds: new Set(extra.elsewhere ?? []), todayYmd: TODAY });

describe("one payment per receipt", () => {
  it("inserts a payment per receipt: Total Value, receipt date, mapped method, note with the receipt id", () => {
    const plan = run([receipt("17382569", "2026-07-13", 18000), receipt("17645193", "2026-08-20", 20670, "Direct Debit Subscription")]);
    expect(plan.inserts).toEqual([
      { receiptId: "17382569", amountPence: 18000, method: "card", paidAt: "2026-07-13", note: "iSell receipt #17382569" },
      { receiptId: "17645193", amountPence: 20670, method: "bank_transfer", paidAt: "2026-08-20", note: "iSell receipt #17645193" },
    ]);
    expect(plan.flags).toEqual([]);
    expect(plan.recordedAfterPence).toBe(38670);
  });

  it("an unmapped method falls back to card and keeps the raw text in the note", () => {
    const plan = run([receipt("1", "2026-07-13", 5000, "Gift Voucher")]);
    expect(plan.inserts[0]).toMatchObject({ method: "card", note: "iSell receipt #1 (method: Gift Voucher)" });
  });

  it("a receipt dated after today is NOT recorded: flagged, and no false 'changed in iSell'", () => {
    const plan = run([receipt("1", "2027-01-05", 5000)]);
    expect(plan.inserts).toEqual([]);
    expect(plan.flags).toEqual(["isell_receipt_future"]);
    // A receipt dated today is recorded as itself, and an existing payment with exactly that date is not "changed".
    expect(run([receipt("2", TODAY, 5000)]).inserts[0].paidAt).toBe(TODAY);
    const same = run([receipt("2", TODAY, 5000)], [pay({ id: "p", source: "isell", isellReceiptId: "2", amountPence: 5000, paidAt: TODAY })]);
    expect(same.flags).toEqual([]);
  });

  it("zero and negative receipts are never payments: flagged", () => {
    const plan = run([receipt("1", "2026-07-13", 0), receipt("2", "2026-07-14", -2500)]);
    expect(plan.inserts).toEqual([]);
    expect(plan.flags).toContain("receipt_not_a_payment");
    // The guard counts every receipt: a negative one lowers what iSell shows as paid, so a positive one beside it may not fit.
    const mixed = run([receipt("2", "2026-07-14", -2500), receipt("3", "2026-07-15", 10000)]);
    expect(mixed.inserts).toEqual([]);
    expect(mixed.flags).toEqual(expect.arrayContaining(["receipt_not_a_payment", "receipt_would_double_count"]));
  });

  it("refunds are flagged only", () => {
    const plan = run([receipt("1", "2026-07-13", 5000)], [], { refundCount: 1 });
    expect(plan.flags).toContain("isell_refund_seen");
    expect(plan.inserts).toHaveLength(1);
  });
});

describe("idempotent: a receipt is added once", () => {
  it("a payment that already mirrors the receipt means nothing to do", () => {
    const plan = run([receipt("1", "2026-07-13", 18000)], [pay({ id: "p1", source: "isell", isellReceiptId: "1" })]);
    expect(plan).toMatchObject({ inserts: [], links: [], replacements: [], flags: [] });
  });

  it("a payment staff DELETED is never added back: flagged", () => {
    const plan = run([receipt("1", "2026-07-13", 18000)], [pay({ id: "p1", source: "isell", isellReceiptId: "1", deleted: true })]);
    expect(plan.inserts).toEqual([]);
    expect(plan.flags).toEqual(["isell_receipt_removed_in_travana"]);
  });

  it("a payment staff EDITED is left alone: flagged as changed in Travana", () => {
    const plan = run([receipt("1", "2026-07-13", 18000)], [pay({ id: "p1", source: "isell", isellReceiptId: "1", amountPence: 17000, edited: true })]);
    expect(plan.inserts).toEqual([]);
    expect(plan.flags).toEqual(["isell_receipt_changed_in_travana"]);
  });

  it("an amount or date that differs with no staff edit means iSell changed: flagged, money untouched", () => {
    const amount = run([receipt("1", "2026-07-13", 20000)], [pay({ id: "p1", source: "isell", isellReceiptId: "1" })]);
    expect(amount.flags).toContain("isell_receipt_changed_in_isell");
    expect(amount.inserts).toEqual([]);
    const date = run([receipt("1", "2026-07-20", 18000)], [pay({ id: "p1", source: "isell", isellReceiptId: "1" })]);
    expect(date.flags).toContain("isell_receipt_changed_in_isell");
  });

  it("a receipt Travana recorded that iSell no longer shows is flagged, never removed", () => {
    const plan = run([receipt("2", "2026-08-20", 100)], [pay({ id: "p1", source: "isell", isellReceiptId: "1", amountPence: 18000 })]);
    expect(plan.flags).toContain("isell_receipt_missing_in_isell");
    expect(plan.replacements).toEqual([]);
  });

  it("a linked staff payment keeps its own date: no change flag for a date within the window", () => {
    const plan = run([receipt("1", "2026-07-13", 18000)], [pay({ id: "p1", source: "staff", isellReceiptId: "1", paidAt: "2026-07-15" })]);
    expect(plan.flags).toEqual([]);
  });
});

describe("auto-link to a staff payment", () => {
  it("same amount and a date within 3 days links, adding no row", () => {
    const plan = run([receipt("1", "2026-07-13", 18000)], [pay({ id: "p1", paidAt: "2026-07-16" })]);
    expect(plan.links).toEqual([{ paymentId: "p1", receiptId: "1", amountPence: 18000 }]);
    expect(plan.inserts).toEqual([]);
    expect(plan.recordedAfterPence).toBe(18000);
  });

  it("4 days apart or a different amount does not link", () => {
    expect(run([receipt("1", "2026-07-13", 18000)], [pay({ id: "p1", paidAt: "2026-07-17" })]).links).toEqual([]);
    expect(run([receipt("1", "2026-07-13", 18000)], [pay({ id: "p1", amountPence: 17999 })]).links).toEqual([]);
  });

  it("picks the closest date, ties go to the earliest created", () => {
    const closest = run([receipt("1", "2026-07-13", 18000)], [pay({ id: "far", paidAt: "2026-07-10" }), pay({ id: "near", paidAt: "2026-07-14" })]);
    expect(closest.links[0].paymentId).toBe("near");
    const tie = run(
      [receipt("1", "2026-07-13", 18000)],
      [pay({ id: "late", paidAt: "2026-07-12", createdAt: new Date("2026-07-14T00:00:00Z") }), pay({ id: "early", paidAt: "2026-07-14", createdAt: new Date("2026-07-13T00:00:00Z") })],
      { recordedPence: 0 },
    );
    expect(tie.links[0].paymentId).toBe("early");
  });

  it("each staff payment links to at most one receipt", () => {
    const plan = run([receipt("1", "2026-07-13", 18000), receipt("2", "2026-07-14", 18000)], [pay({ id: "p1", paidAt: "2026-07-13" })]);
    expect(plan.links).toHaveLength(1);
    // The second receipt would put Travana above iSell's paid total? 18000 + 18000 = 36000 = iSell paid: allowed.
    expect(plan.inserts.map((i) => i.receiptId)).toEqual(["2"]);
  });

  it("an iSell-sourced or already linked or deleted payment is not a candidate", () => {
    const plan = run(
      [receipt("1", "2026-07-13", 18000)],
      [pay({ id: "a", source: "isell" }), pay({ id: "b", isellReceiptId: "9" }), pay({ id: "c", deleted: true })],
      { recordedPence: 0 },
    );
    expect(plan.links).toEqual([]);
  });
});

describe("never above what iSell shows as paid", () => {
  it("skips a receipt that would double count and flags it", () => {
    // Staff recorded 100.00 that matches nothing; iSell paid total is 180.00.
    const plan = run([receipt("1", "2026-07-13", 18000)], [pay({ id: "p1", amountPence: 10000, paidAt: "2026-01-01" })]);
    expect(plan.inserts).toEqual([]);
    expect(plan.flags).toContain("receipt_would_double_count");
  });

  it("takes receipts oldest first while there is room", () => {
    const plan = run([receipt("2", "2026-08-01", 5000), receipt("1", "2026-07-01", 5000)], [pay({ id: "p1", amountPence: 5000, paidAt: "2026-01-01" })]);
    expect(plan.inserts.map((i) => i.receiptId)).toEqual(["1"]);
    expect(plan.flags).toContain("receipt_would_double_count");
  });

  it("only real payments are compared: there is no wallet input at all", () => {
    const plan = run([receipt("1", "2026-07-13", 18000)]);
    expect(plan.inserts).toHaveLength(1);
    expect(plan.flags).toEqual([]);
  });

  it("flags when Travana already has more than iSell shows", () => {
    const plan = run([receipt("1", "2026-07-13", 18000)], [pay({ id: "p1", source: "isell", isellReceiptId: "1" }), pay({ id: "p2", amountPence: 12000, paidAt: "2026-01-01" })]);
    expect(plan.flags).toContain("paid_less_than_recorded");
  });
});

describe("replacing old lump top-ups", () => {
  const lump = (over: Partial<ReceiptPaymentFact> = {}) => pay({ id: "lump", source: "isell", amountPence: 100670, paidAt: "2026-11-20", ...over });

  it("replaces a lump (isell, no receipt id) and records the receipts in its place", () => {
    const receipts = [receipt("1", "2026-07-13", 18000), receipt("2", "2026-08-20", 20670), receipt("3", "2026-09-22", 20670), receipt("4", "2026-10-20", 20670), receipt("5", "2026-11-20", 20670)];
    const plan = run(receipts, [lump()]);
    expect(plan.replacements).toEqual([{ paymentId: "lump", amountPence: 100670 }]);
    expect(plan.inserts).toHaveLength(5);
    expect(plan.recordedAfterPence).toBe(18000 + 20670 * 4);
    expect(plan.flags).toEqual([]);
  });

  it("does not replace a lump when the receipts page shows no money", () => {
    const plan = run([], [lump()]);
    expect(plan.replacements).toEqual([]);
    const negative = run([receipt("1", "2026-07-13", -100)], [lump()]);
    expect(negative.replacements).toEqual([]);
  });

  it("an already deleted lump is left alone", () => {
    expect(run([receipt("1", "2026-07-13", 18000)], [lump({ deleted: true })]).replacements).toEqual([]);
  });

  it("a second run over the result plans nothing new", () => {
    const first = run([receipt("1", "2026-07-13", 18000)], [lump({ amountPence: 18000 })]);
    const second = run(
      [receipt("1", "2026-07-13", 18000)],
      [lump({ amountPence: 18000, deleted: true }), pay({ id: "new", source: "isell", isellReceiptId: "1", paidAt: "2026-07-13" })],
    );
    expect(first.inserts).toHaveLength(1);
    expect(second).toMatchObject({ inserts: [], links: [], replacements: [], flags: [] });
  });
});

const invariant = (plan: ReturnType<typeof run>, before: number): void => {
  expect(plan.recordedAfterPence).toBeGreaterThanOrEqual(Math.min(before, plan.isellPaidPence));
};

describe("lump replacement never lowers what is recorded as paid", () => {
  const lump = (over: Partial<ReceiptPaymentFact> = {}) => pay({ id: "lump", source: "isell", amountPence: 80689, paidAt: "2026-11-20", ...over });

  it("the greedy gap: iSell 1006.89 = 180 + 206.70 + 3 x 206.73, staff 200 unlinked, lump 806.89 -> the lump is KEPT and flagged", () => {
    const receipts = [
      receipt("1", "2026-07-13", 18000),
      receipt("2", "2026-08-20", 20670, "Direct Debit Subscription"),
      receipt("3", "2026-09-22", 20673, "Direct Debit Subscription"),
      receipt("4", "2026-10-20", 20673, "Direct Debit Subscription"),
      receipt("5", "2026-11-20", 20673, "Direct Debit Subscription"),
    ];
    const staff = pay({ id: "staff", amountPence: 20000, paidAt: "2026-02-01" });
    const plan = run(receipts, [staff, lump()]);
    expect(plan.isellPaidPence).toBe(100689);
    expect(plan.replacements).toEqual([]);
    expect(plan.inserts).toEqual([]);
    expect(plan.flags).toContain("isell_lump_not_replaced");
    invariant(plan, 100689);
  });

  it("when the receipts do cover it, the lump is replaced", () => {
    const plan = run([receipt("1", "2026-07-13", 18000), receipt("2", "2026-08-20", 62689)], [lump()]);
    expect(plan.replacements).toEqual([{ paymentId: "lump", amountPence: 80689 }]);
    expect(plan.inserts).toHaveLength(2);
    expect(plan.flags).toEqual([]);
    invariant(plan, 80689);
  });

  it("receipts that sit on another booking are left out BEFORE room is computed, so they cannot make a lump look covered", () => {
    const receipts = [receipt("1", "2026-07-13", 18000), receipt("2", "2026-08-20", 62689)];
    const plan = run(receipts, [lump()], { elsewhere: ["2"] });
    expect(plan.replacements).toEqual([]);
    expect(plan.inserts).toEqual([]);
    expect(plan.flags).toEqual(expect.arrayContaining(["receipt_recorded_elsewhere", "isell_lump_not_replaced"]));
    invariant(plan, 80689);
  });

  it("holds over many shapes: recordedAfter >= min(recordedBefore, iSell paid)", () => {
    const amounts = [0, 5000, 18000, 20670, 80689, 100689];
    for (const lumpAmount of amounts) {
      for (const staffAmount of amounts) {
        for (const receiptAmounts of [[18000, 20670], [20673, 20673, 20673], [100689], [5000, 5000, 5000, 5000]]) {
          const payments: ReceiptPaymentFact[] = [];
          if (lumpAmount > 0) payments.push(pay({ id: "lump", source: "isell", amountPence: lumpAmount, paidAt: "2026-11-20" }));
          if (staffAmount > 0) payments.push(pay({ id: "staff", amountPence: staffAmount, paidAt: "2026-02-01" }));
          const before = payments.reduce((s, p) => s + p.amountPence, 0);
          const plan = run(receiptAmounts.map((a, i) => receipt(String(i + 1), `2026-0${i + 7}-13`, a)), payments);
          invariant(plan, before);
        }
      }
    }
  });

  it("a lump staff EDITED is kept and flagged, never replaced", () => {
    const plan = run([receipt("1", "2026-07-13", 80689)], [lump({ edited: true })]);
    expect(plan.replacements).toEqual([]);
    expect(plan.flags).toContain("isell_lump_edited_kept");
    // Its money still counts: nothing is added on top.
    expect(plan.inserts).toEqual([]);
  });

  it("an unedited lump beside an edited one: only the unedited is replaced", () => {
    const plan = run([receipt("1", "2026-07-13", 10000), receipt("2", "2026-08-13", 20000)], [lump({ id: "a", amountPence: 10000 }), lump({ id: "b", amountPence: 20000, edited: true })]);
    expect(plan.replacements).toEqual([{ paymentId: "a", amountPence: 10000 }]);
    expect(plan.flags).toContain("isell_lump_edited_kept");
    invariant(plan, 30000);
  });
});

describe("negative receipts", () => {
  it("a negative cancels an equal positive within 7 days: both left out, flagged", () => {
    const plan = run([receipt("1", "2026-07-13", 18000), receipt("2", "2026-07-18", -18000), receipt("3", "2026-08-20", 20670)]);
    expect(plan.inserts.map((i) => i.receiptId)).toEqual(["3"]);
    expect(plan.flags).toEqual(["isell_receipt_reversed"]);
    expect(plan.isellPaidPence).toBe(20670);
  });

  it("8 days apart is not a pair: the negative stays in the net cap and is flagged", () => {
    const plan = run([receipt("1", "2026-07-13", 18000), receipt("2", "2026-07-21", -18000)]);
    expect(plan.flags).toEqual(expect.arrayContaining(["receipt_not_a_payment"]));
    expect(plan.flags).not.toContain("isell_receipt_reversed");
    expect(plan.inserts).toEqual([]);
  });

  it("pairs with the closest positive, and each positive pairs once", () => {
    const plan = run([receipt("1", "2026-07-10", 5000), receipt("2", "2026-07-12", 5000), receipt("3", "2026-07-13", -5000), receipt("4", "2026-07-14", -5000)]);
    expect(plan.inserts).toEqual([]);
    expect(plan.flags).toEqual(["isell_receipt_reversed"]);
    expect(plan.isellPaidPence).toBe(0);
  });
});
