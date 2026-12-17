import { describe, expect, it } from "vitest";
import { checkPaymentForm, recordLabel, recordedText } from "./payment-form";

const TODAY = "2026-12-15";
const base = { paidAt: TODAY, today: TODAY, bookedOn: "2026-09-01", maxPence: 140000 };

describe("checkPaymentForm", () => {
  it("accepts an amount up to what is left, dated today", () => {
    expect(checkPaymentForm({ ...base, amountText: "1,400" })).toEqual({ ok: true, pence: 140000 });
  });

  it("passes on an amount problem", () => {
    expect(checkPaymentForm({ ...base, amountText: "0" })).toEqual({ ok: false, error: "Enter an amount of at least 1p, in pounds and pence." });
  });

  it("says how much is still to pay when the amount is more", () => {
    expect(checkPaymentForm({ ...base, amountText: "1400.01" })).toEqual({ ok: false, error: "That is more than the £1,400 still to pay." });
  });

  it("allows a backdated payment from the booking day to today", () => {
    expect(checkPaymentForm({ ...base, amountText: "100", paidAt: "2026-09-01" }).ok).toBe(true);
    expect(checkPaymentForm({ ...base, amountText: "100", paidAt: "2026-12-10" }).ok).toBe(true);
  });

  it("refuses a date in the future or before the booking was made", () => {
    expect(checkPaymentForm({ ...base, amountText: "100", paidAt: "2026-12-16" })).toEqual({ ok: false, error: "A payment cannot be dated in the future." });
    expect(checkPaymentForm({ ...base, amountText: "100", paidAt: "2026-08-31" })).toEqual({ ok: false, error: "A payment cannot be dated before the booking was made." });
  });

  it("asks for a date when the box is empty, and skips the lower limit when the booking day is unknown", () => {
    expect(checkPaymentForm({ ...base, amountText: "100", paidAt: "" })).toEqual({ ok: false, error: "Pick the day the money arrived." });
    expect(checkPaymentForm({ ...base, bookedOn: undefined, amountText: "100", paidAt: "2020-01-01" }).ok).toBe(true);
  });
});

describe("recordLabel", () => {
  it("says full balance when the amount clears what is left", () => {
    expect(recordLabel("1400", 140000)).toBe("Record full balance");
    expect(recordLabel("1500", 140000)).toBe("Record full balance");
    expect(recordLabel("500", 140000)).toBe("Record payment");
    expect(recordLabel("", 140000)).toBe("Record payment");
  });
});

describe("recordedText", () => {
  it("says what is still to pay, with no receipt sentence", () => {
    expect(recordedText({ pence: 50000, clientName: "Karen Lowe", method: "card", leftPence: 90000 })).toBe("£500 from Karen Lowe recorded by card. £900 still to pay.");
  });

  it("says paid in full when nothing is left", () => {
    const text = recordedText({ pence: 90000, clientName: "Karen Lowe", method: "bank_transfer", leftPence: 0 });
    expect(text).toBe("£900 from Karen Lowe recorded by bank transfer. Paid in full.");
    expect(text).not.toContain("receipt");
  });
});
