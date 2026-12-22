import { describe, expect, it } from "vitest";
import type { BalancePayment, BulkResult } from "../types";
import {
  bookingPaymentsStatus,
  bulkResultView,
  dueChangeLine,
  dueInText,
  drawerFacts,
  isEditablePayment,
  moveOutcomeView,
  movedNote,
  newestFirst,
  ofTotalText,
  overpaidNote,
  paidOfText,
  paidText,
  isellBadge,
  paymentTitle,
  paymentWhen,
  reminderOutcomeView,
  sentText,
  soonText,
  stageRows,
  tripLine,
} from "./labels";
import { TODAY, detail, row } from "./test-data";

function payment(patch: Partial<BalancePayment> = {}): BalancePayment {
  return { id: "p1", amountPence: 180000, method: "card", paidAt: "2026-09-14", note: null, label: "Deposit", editable: true, createdByName: "Sam", createdAt: "2026-09-14T10:00:00.000Z", fromIsell: false, isellCheckedOn: null, ...patch };
}

describe("row text", () => {
  it("joins the trip and leaves out blanks", () => {
    expect(tripLine(row())).toBe("New York · HAY10418 · 2 passengers");
    expect(tripLine(row({ destination: null, passengers: 1 }))).toBe("HAY10418 · 1 passenger");
    expect(tripLine(row({ haysRef: null, passengers: 0 }))).toBe("New York");
  });

  it("goes red under the departure only when owing and within 2 weeks", () => {
    expect(soonText(row({ daysToTravel: 6 }))).toEqual({ text: "Travels in 6 days", color: "#B91C1C", weight: 600 });
    expect(soonText(row({ daysToTravel: 14 })).text).toBe("Travels in 14 days");
    expect(soonText(row({ daysToTravel: 15 }))).toEqual({ text: "In 15 days", color: "#4B5563", weight: 400 });
    expect(soonText(row({ daysToTravel: 6, status: "paid" })).text).toBe("In 6 days");
    expect(soonText(row({ daysToTravel: 0 })).text).toBe("Travels today");
    expect(soonText(row({ daysToTravel: 1 })).text).toBe("Travels in 1 day");
  });

  it("describes the due date as late, today or ahead", () => {
    expect(dueInText(row({ daysToDue: -3, status: "overdue" }))).toBe("3 days late");
    expect(dueInText(row({ daysToDue: -1, status: "overdue" }))).toBe("1 day late");
    expect(dueInText(row({ daysToDue: 0 }))).toBe("Today");
    expect(dueInText(row({ daysToDue: 5 }))).toBe("In 5 days");
    expect(dueInText(row({ status: "paid" }))).toBe("Paid");
    expect(dueInText(row({ status: "no_total" }))).toBe("");
  });

  it("shows where a moved date came from, only while owing", () => {
    expect(movedNote(row({ movedFrom: "2026-12-04" }))).toBe("Moved from 4 Dec");
    expect(movedNote(row({ movedFrom: "2026-12-04", status: "paid" }))).toBeNull();
    expect(movedNote(row())).toBeNull();
  });

  it("shows the total and the floor percentage", () => {
    expect(ofTotalText(row({ totalPence: 320050, pctPaid: 56 }))).toBe("of £3,200.50 · 56% paid");
  });

  it("lists the reminders already sent, in stage order, in UK time", () => {
    const r = row({
      reminders: {
        cycle: 0,
        nextStage: 3,
        sent: [
          { stage: 2, at: "2026-12-06T10:02:00.000Z", byName: "Sam", channel: "sms" },
          { stage: 1, at: "2026-11-28T09:40:00.000Z", byName: "Sam", channel: "whatsapp" },
        ],
      },
    });
    expect(sentText(r)).toBe("1st reminder sent 28 Nov at 09:40 · 2nd reminder sent 6 Dec at 10:02");
    expect(sentText({ ...r, status: "paid" })).toBe("");
    expect(sentText(row())).toBe("");
  });

  it("says how a paid booking was paid", () => {
    expect(paidText(row({ lastPayment: { paidAt: "2026-12-12", method: "card" } }), TODAY)).toBe("Paid Sat 12 Dec by card");
    expect(paidText(row({ lastPayment: { paidAt: "2026-12-12", method: "bank_transfer" } }), TODAY)).toBe("Paid Sat 12 Dec by bank transfer");
    expect(paidText(row({ lastPayment: null, paidVia: "tick" }), TODAY)).toBe("Marked as paid");
  });
});

describe("drawer text", () => {
  it("builds the four fact boxes", () => {
    const facts = drawerFacts(detail({ daysToDue: -2, status: "overdue", daysToTravel: 10, dueDate: "2026-12-13" }), TODAY);
    expect(facts.map((f) => f.k)).toEqual(["Agent", "Passengers", "Balance due", "Departs"]);
    expect(facts[0]?.v).toBe("Tina");
    expect(facts[2]).toMatchObject({ v: "Sun 13 Dec 2026", s: "2 days late", c: "#B91C1C" });
    expect(facts[3]).toMatchObject({ s: "In 10 days", c: "#B91C1C" });
  });

  it("says Due today and Not assigned", () => {
    const facts = drawerFacts(detail({ agent: null, daysToDue: 0 }), TODAY);
    expect(facts[0]?.v).toBe("Not assigned");
    expect(facts[2]?.s).toBe("Due today");
    expect(facts[2]?.c).toBe("#4B5563");
  });

  it("shows paid of total and flags an overpayment", () => {
    expect(paidOfText({ paidPence: 180000, totalPence: 240000 })).toBe("£1,800 paid of £2,400");
    expect(overpaidNote({ paidPence: 250000, totalPence: 240000 })).toBe("£100 more than the total");
    expect(overpaidNote({ paidPence: 240000, totalPence: 240000 })).toBeNull();
    expect(overpaidNote({ paidPence: 100, totalPence: 0 })).toBeNull();
  });

  it("shows the three reminder rows: sent, next, not sent", () => {
    const d = detail({ reminders: { cycle: 0, nextStage: 2, sent: [{ stage: 1, at: "2026-11-28T09:40:00.000Z", byName: null, channel: "whatsapp" }] } });
    const rows = stageRows(d);
    expect(rows.map((r) => [r.label, r.state, r.when])).toEqual([
      ["1st reminder", "sent", "Sent 28 Nov at 09:40"],
      ["2nd reminder", "next", "Next"],
      ["Final reminder", "pending", "Not sent"],
    ]);
  });

  it("has no Next row when the booking is not owing", () => {
    const rows = stageRows(detail({ status: "paid", reminders: { cycle: 0, nextStage: 1, sent: [] } }));
    expect(rows.map((r) => r.state)).toEqual(["pending", "pending", "pending"]);
  });
});

describe("bookingPaymentsStatus", () => {
  it("says what is still to pay, paid in full, or no price set", () => {
    expect(bookingPaymentsStatus({ paidInFull: false, totalPence: 240000, stillToPayPence: 60050 })).toBe("£600.50 still to pay");
    expect(bookingPaymentsStatus({ paidInFull: true, totalPence: 240000, stillToPayPence: 0 })).toBe("Paid in full");
    expect(bookingPaymentsStatus({ paidInFull: false, totalPence: 0, stillToPayPence: 0 })).toBe("No price set");
    expect(bookingPaymentsStatus({ paidInFull: true, totalPence: 0, stillToPayPence: 0 })).toBe("Paid in full");
  });
});

describe("payments", () => {
  it("titles a payment with its label and method, and a wallet credit on its own", () => {
    expect(paymentTitle(payment())).toBe("Deposit · Card");
    expect(paymentTitle(payment({ label: "Balance", method: "bank_transfer" }))).toBe("Balance · Bank transfer");
    expect(paymentTitle(payment({ method: "wallet_credit", label: "Part payment" }))).toBe("Wallet credit");
  });

  it("badges a payment topped up from an iSell check, with the check's day when known, and nothing on a staff payment", () => {
    expect(isellBadge(payment())).toBeNull();
    expect(isellBadge(payment({ fromIsell: true, isellCheckedOn: null }))).toBe("From iSell");
    expect(isellBadge(payment({ fromIsell: true, isellCheckedOn: "2026-12-18" }))).toBe("From iSell · checked 18 Dec");
    // iSell payments are still editable like any payment.
    expect(isEditablePayment(payment({ fromIsell: true }))).toBe(true);
  });

  it("shows the date, and the note when there is one", () => {
    expect(paymentWhen(payment(), TODAY)).toBe("Mon 14 Sep 2026");
    expect(paymentWhen(payment({ note: "By phone" }), TODAY)).toBe("Mon 14 Sep 2026 · By phone");
  });

  it("lets staff change their own payments but not a wallet credit", () => {
    expect(isEditablePayment(payment())).toBe(true);
    expect(isEditablePayment(payment({ method: "wallet_credit", editable: false, id: "wallet-credit" }))).toBe(false);
  });

  it("lists the newest first, by date then by entry time", () => {
    const a = payment({ id: "a", paidAt: "2026-09-14" });
    const b = payment({ id: "b", paidAt: "2026-10-30" });
    const c = payment({ id: "c", paidAt: "2026-10-30", createdAt: "2026-10-31T10:00:00.000Z" });
    expect(newestFirst([a, b, c]).map((p) => p.id)).toEqual(["c", "b", "a"]);
  });

  it("writes each date change as a line", () => {
    const base = { from: "2026-12-04", to: "2026-12-11", restarted: true, clientTold: false, byName: "Sam", at: "2026-12-02T09:00:00.000Z" };
    expect(dueChangeLine({ ...base, reason: "Waiting on a bonus payment" })).toBe("Moved 4 Dec → 11 Dec on 2 Dec: Waiting on a bonus payment");
    expect(dueChangeLine({ ...base, reason: null })).toBe("Moved 4 Dec → 11 Dec on 2 Dec");
  });
});

describe("reminderOutcomeView", () => {
  it("says who got which reminder, for how much, and how", () => {
    const v = reminderOutcomeView({ status: "sent", channel: "whatsapp" }, 2, "Karen Lowe", 140050);
    expect(v).toEqual({ tone: "success", text: "2nd reminder sent to Karen Lowe for £1,400.50 by WhatsApp.", fallback: null });
    expect(reminderOutcomeView({ status: "sent", channel: "sms" }, 1, "Ben", 100, ).text).toContain("by text message");
  });

  it("hands back the wa.me link for a fallback", () => {
    const v = reminderOutcomeView({ status: "fallback", channel: "whatsapp", text: "Hi", waLink: "https://wa.me/44?text=Hi" }, 1, "Ben", 100);
    expect(v.tone).toBe("warning");
    expect(v.fallback).toEqual({ waLink: "https://wa.me/44?text=Hi", text: "Hi" });
  });

  it("shows the server's reason when it was not sent", () => {
    const v = reminderOutcomeView({ status: "not_sent", channel: "whatsapp", reason: "opted_out", message: "Ben has opted out of messages." }, 1, "Ben", 100);
    expect(v).toEqual({ tone: "error", text: "Ben has opted out of messages.", fallback: null });
  });
});

describe("moveOutcomeView", () => {
  const base = { clientName: "Karen Lowe", stillToPayPence: 140000, newDue: "2026-12-24", today: TODAY, restarted: false, hadReminders: false };

  it("confirms the new date", () => {
    expect(moveOutcomeView({ ...base, told: null })).toEqual({ tone: "success", text: "Karen Lowe’s balance of £1,400 is now due Thu 24 Dec 2026.", fallback: null });
  });

  it("mentions the restart only when reminders had gone", () => {
    expect(moveOutcomeView({ ...base, restarted: true, hadReminders: true, told: null }).text).toContain("Reminders start again from the 1st.");
    expect(moveOutcomeView({ ...base, restarted: true, hadReminders: false, told: null }).text).not.toContain("Reminders start again");
  });

  it("shows what happened to the message to the client", () => {
    expect(moveOutcomeView({ ...base, told: { status: "sent", channel: "whatsapp" } }).text).toContain("They’ve been sent the new date by WhatsApp.");
    const fb = moveOutcomeView({ ...base, told: { status: "fallback", channel: "whatsapp", text: "Hi", waLink: "https://wa.me/1" } });
    expect(fb.tone).toBe("warning");
    expect(fb.fallback?.waLink).toBe("https://wa.me/1");
    const no = moveOutcomeView({ ...base, told: { status: "not_sent", channel: "whatsapp", reason: "x", message: "No WhatsApp number." } });
    expect(no.tone).toBe("warning");
    expect(no.text).toContain("The client was not told: No WhatsApp number.");
  });
});

describe("bulkResultView", () => {
  const result = (rows: BulkResult["results"], remaining = 0): BulkResult => ({ batchId: "x", sent: 0, notSent: 0, remaining, results: rows });

  it("mentions how many are still to remind when the press hit the cap", () => {
    const rows: BulkResult["results"] = [{ bookingId: "1", clientName: "Ben", stage: 1, outcome: { status: "sent", channel: "whatsapp" } }];
    expect(bulkResultView(result(rows, 37)).remainingText).toBe("37 more still to remind. Press the button again to send the next batch.");
    expect(bulkResultView(result(rows)).remainingText).toBe("");
  });

  it("lists who got which stage", () => {
    const v = bulkResultView(
      result([
        { bookingId: "1", clientName: "Ben", stage: 2, outcome: { status: "sent", channel: "whatsapp" } },
        { bookingId: "2", clientName: "Aisha", stage: 3, outcome: { status: "sent", channel: "sms" } },
      ]),
    );
    expect(v).toMatchObject({ sentText: "2 reminders sent: Ben (2nd reminder), Aisha (final reminder).", notSentText: "", tone: "success" });
  });

  it("lists those who could not be reached with the reason", () => {
    const v = bulkResultView(
      result([
        { bookingId: "1", clientName: "Ben", stage: 1, outcome: { status: "sent", channel: "whatsapp" } },
        { bookingId: "2", clientName: "Joanne", stage: 1, outcome: { status: "not_sent", channel: "whatsapp", reason: "no_phone", message: "no mobile number" } },
      ]),
    );
    expect(v.sentText).toBe("1 reminder sent: Ben (1st reminder).");
    expect(v.notSentText).toBe("1 not sent: Joanne (no mobile number).");
    expect(v.tone).toBe("warning");
  });

  it("is an error when nothing went", () => {
    const v = bulkResultView(result([{ bookingId: "2", clientName: "Joanne", stage: 1, outcome: { status: "not_sent", channel: "whatsapp", reason: "x", message: "opted out" } }]));
    expect(v.tone).toBe("error");
    expect(v.sentText).toBe("");
  });
});
