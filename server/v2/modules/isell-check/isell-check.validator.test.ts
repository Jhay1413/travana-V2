import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { hay6740030, hay6765189, overview6740030, withPath } from "./isell-check.fixtures";
import { parseBatchChecks, parseIsellCheck, validateBatchChecks, validateSingleCheck } from "./isell-check.validator";

function pathsOf(raw: unknown): string[] {
  const r = parseIsellCheck(raw);
  return r.ok ? [] : r.errors.map((e) => e.path);
}

describe("spec examples", () => {
  it("HAY-6740030 (balance due, no email, deposit mismatch) is accepted and reduced to pence and counts", () => {
    const r = parseIsellCheck(hay6740030());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({
      haysRef: "HAY-6740030",
      grossTotalPence: 178508,
      grossPackagePence: 173508,
      serviceChargePence: 5000,
      promoDiscountPence: 0,
      depositPaidPence: 50000,
      costingsDepositPence: 60000,
      balanceDuePence: 128508,
      paymentDueDate: "2027-01-30",
      departureDate: "2027-05-08",
      adults: 2, children: 1, infants: 1, totalPassengers: 4,
      passengerListCount: 4, leadCount: 1,
      emailPresent: false, emailSource: "none",
    });
    expect(r.data.checkedAt.toISOString()).toBe("2026-12-15T13:15:00.000Z");
    expect(r.data.snapshot.flights.outbound).toMatchObject({ flightNumber: "TOM1642", departureAirport: "NCL", arrivalAirport: "ALC" });
  });

  it("HAY-6765189 (paid in full, Contact-tab email) is accepted", () => {
    const r = parseIsellCheck(hay6765189());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({ haysRef: "HAY-6765189", balanceDuePence: 0, depositPaidPence: 278000, emailPresent: true, emailSource: "contact_tab", costingsDepositPence: 0 });
    // Grok's own status and direct-debit values are validated, then discarded (derived at read time).
    expect(r.data).not.toHaveProperty("reportedBalanceStatus");
    expect(r.data).not.toHaveProperty("reportedDirectDebit");
  });

  it("personal data never survives validation: no names, dates of birth, email address or account holder in the output", () => {
    for (const payload of [hay6740030(), hay6765189()]) {
      const r = parseIsellCheck(payload);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const json = JSON.stringify(r.data);
      for (const secret of ["Diane", "Decosta", "Casey", "Leigh", "Dobson", "Bradley", "1970-01-07", "2001-10-15", "kxwitch", "hotmail", "Ms Casey", "Mrs Diane"]) {
        expect(json).not.toContain(secret);
      }
    }
  });
});

describe("references", () => {
  it("normalises a forgiving HAY reference and rejects a bad one", () => {
    const ok = parseIsellCheck(withPath(hay6765189(), "isell_reference", "hay 6765189"));
    expect(ok.ok && ok.data.haysRef).toBe("HAY-6765189");
    for (const bad of ["HAY-123", "6765189", "HAY-123456789", "", 5, null]) {
      expect(pathsOf(withPath(hay6765189(), "isell_reference", bad))).toContain("isell_reference");
    }
  });

  it("labels a rejected item with its reference only when the reference itself is valid", () => {
    const bad = parseIsellCheck(withPath(hay6765189(), "departure_date", "23/12/2026"));
    expect(!bad.ok && bad.ref).toBe("HAY-6765189");
    const worse = parseIsellCheck(withPath(hay6765189(), "isell_reference", "junk"));
    expect(!worse.ok && worse.ref).toBeNull();
  });
});

describe("invalid cases name the failing field", () => {
  it.each([
    ["departure_date", "23/12/2026"],
    ["departure_date", "2026-02-30"],
    ["payment_due_date", "2026-12-15T00:00:00Z"],
    ["checked_at", "2026-12-18"],
    ["checked_at", "2026-12-18T09:18:00"],
    ["pricing.gross_total_price", "2780.00"],
    ["pricing.gross_total_price", "£2780.00"],
    ["pricing.gross_total_price", 2780.123],
    ["pricing.gross_total_price", -1],
    ["payments.balance_due", -0.01],
    ["payments.balance_due", "0.00"],
    ["payments.balance_status", "late"],
    ["payments.direct_debit", "false"],
    ["payments.deposit_paid", null],
    ["transfers_included", "Yes"],
    ["flights.outbound.departure_airport", "Newcastle"],
    ["flights.return.arrival_airport", "NC"],
    ["flights.outbound.departure_datetime", "2026-12-23 09:30"],
    ["accommodation.nights", 7.5],
    ["accommodation.hotel_name", ""],
    ["accommodation.room_code", ""],
    ["payments.deposit_method", ""],
    ["party.adults", "2"],
    ["lead_contact.email", "not-an-email"],
    ["lead_contact.email_source", "somewhere"],
    ["hm_booking_reference", ""],
  ])("%s = %j is refused", (path, value) => {
    expect(pathsOf(withPath(hay6765189(), path, value))).toContain(path);
  });

  it("a missing required field is refused (and null is fine where the spec allows it)", () => {
    for (const path of ["departure_date", "payment_due_date", "checked_at", "payments.balance_due", "pricing.gross_total_price", "accommodation", "flights.return", "passengers", "party.total_passengers", "payments.direct_debit"]) {
      expect(pathsOf(withPath(hay6765189(), path, undefined)).length).toBeGreaterThan(0);
    }
    const nullable = withPath(withPath(withPath(hay6765189(), "supplier_reference", null), "payments.deposit_method", null), "pricing.service_charge", null);
    expect(parseIsellCheck(nullable).ok).toBe(true);
  });

  it("passenger entries are shape-checked even though they are discarded", () => {
    expect(pathsOf(withPath(hay6765189(), "passengers", [{ first_name: "A", last_name: "B", date_of_birth: "70-01-07", lead: true }]))).toContain("passengers.0.date_of_birth");
    expect(pathsOf(withPath(hay6765189(), "passengers", [{ first_name: "A", last_name: "B", date_of_birth: "1970-01-07" }]))).toContain("passengers.0.lead");
  });

  it("a check dated in the future is refused (it would block every honest later check as stale)", () => {
    const soon = new Date(Date.now() + 5 * 60_000).toISOString();
    expect(parseIsellCheck(withPath(hay6765189(), "checked_at", soon)).ok).toBe(true);
    const far = new Date(Date.now() + 3 * 3_600_000).toISOString();
    expect(pathsOf(withPath(hay6765189(), "checked_at", far))).toContain("checked_at");
  });

  it("totals and counts that do not add up are NOT rejected here (the service flags them)", () => {
    const odd = withPath(withPath(hay6765189(), "party.total_passengers", 3), "payments.balance_due", 10);
    expect(parseIsellCheck(odd).ok).toBe(true);
  });
});

function mockRes() {
  return { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() } as unknown as Response;
}

describe("validateSingleCheck middleware", () => {
  it("replaces the body with the reduced input and continues", () => {
    const req = { body: hay6765189() } as unknown as Request;
    const next = vi.fn() as unknown as NextFunction;
    validateSingleCheck(req, mockRes(), next);
    expect(next).toHaveBeenCalledWith();
    expect((req.body as { haysRef: string }).haysRef).toBe("HAY-6765189");
    expect(JSON.stringify(req.body)).not.toContain("Diane");
  });

  it("answers 400 with the list of failing fields", () => {
    const req = { body: withPath(withPath(hay6765189(), "departure_date", "bad"), "payments.balance_due", -5) } as unknown as Request;
    const next = vi.fn();
    validateSingleCheck(req, mockRes(), next as unknown as NextFunction);
    const err = next.mock.calls[0][0] as { statusCode: number; code: string; details: { errors: { path: string }[] } };
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe("ISELL_INVALID");
    expect(err.details.errors.map((e) => e.path)).toEqual(expect.arrayContaining(["departure_date", "payments.balance_due"]));
  });
});

describe("validateBatchChecks middleware", () => {
  it("validates each booking on its own, in order, and inherits the batch checked_at", () => {
    const noStamp = withPath(hay6765189(), "checked_at", undefined);
    const req = { body: { checked_at: "2026-12-18T09:18:00+00:00", bookings: [noStamp, withPath(hay6740030(), "departure_date", "x")] } } as unknown as Request;
    const next = vi.fn();
    validateBatchChecks(req, mockRes(), next as unknown as NextFunction);
    expect(next).toHaveBeenCalledWith();
    const items = (req.body as { items: { ok: boolean; ref?: string }[] }).items;
    expect(items.map((i) => i.ok)).toEqual([true, false]);
    expect(items[1].ref).toBe("HAY-6740030");
  });

  it("refuses an empty batch, more than 200 bookings, and a body with no bookings list", () => {
    for (const body of [{ bookings: [] }, { bookings: Array.from({ length: 201 }, () => ({})) }, {}, { bookings: "x" }]) {
      const next = vi.fn();
      validateBatchChecks({ body } as unknown as Request, mockRes(), next as unknown as NextFunction);
      expect((next.mock.calls[0][0] as { statusCode: number }).statusCode).toBe(400);
    }
  });

  it("accepts exactly 200", () => {
    const next = vi.fn();
    const req = { body: { bookings: Array.from({ length: 200 }, () => hay6765189()) } } as unknown as Request;
    validateBatchChecks(req, mockRes(), next as unknown as NextFunction);
    expect(next).toHaveBeenCalledWith();
  });
});

describe("overview checks", () => {
  it("accepts the overview payload and reduces it to pence", () => {
    const r = parseIsellCheck(overview6740030());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({
      scope: "overview", haysRef: "HAY-6740030", currency: "GBP", depositPaidPence: 50000, balanceDuePence: 128508,
      paymentDueDate: "2027-01-30", departureDate: "2027-05-08", grossTotalPence: null, grossPackagePence: null,
      adults: null, totalPassengers: null, emailPresent: null, snapshot: null,
    });
    expect(r.data.checkedAt.toISOString()).toBe("2026-12-20T09:00:00.000Z");
  });

  it("a full payload with no scope, or scope full, is still a full check", () => {
    const none = parseIsellCheck(hay6765189());
    expect(none.ok && none.data.scope).toBe("full");
    const full = parseIsellCheck(withPath(hay6765189(), "scope", "full"));
    expect(full.ok && full.data.scope).toBe("full");
    expect(pathsOf(withPath(hay6765189(), "scope", "partial"))).toContain("scope");
  });

  it("scope is forgiving about case, spaces and null; anything else is ONE clear scope error", () => {
    for (const v of ["Overview", " OVERVIEW ", "overview"]) {
      const r = parseIsellCheck(withPath(overview6740030(), "scope", v));
      expect(r.ok && r.data.scope).toBe("overview");
    }
    for (const v of [null, undefined, "FULL", " full"]) {
      const r = parseIsellCheck(withPath(hay6765189(), "scope", v));
      expect(r.ok && r.data.scope).toBe("full");
    }
    for (const v of ["partial", "", 5, true]) {
      const r = parseIsellCheck(withPath(overview6740030(), "scope", v));
      expect(!r.ok && r.errors).toEqual([{ path: "scope", message: expect.stringContaining("overview") }]);
      expect(!r.ok && r.ref).toBe("HAY-6740030");
    }
  });

  it("missing amount_paid is a field error naming payments.amount_paid", () => {
    expect(pathsOf(withPath(overview6740030(), "payments.amount_paid", undefined))).toContain("payments.amount_paid");
    expect(pathsOf(withPath(overview6740030(), "payments.balance_due", undefined))).toContain("payments.balance_due");
    expect(pathsOf(withPath(overview6740030(), "departure_date", undefined))).toContain("departure_date");
  });

  it.each([
    ["payments.amount_paid", "500.00"],
    ["payments.amount_paid", 500.123],
    ["payments.balance_due", -1],
    ["payments.balance_status", "late"],
    ["payment_due_date", "30/01/2027"],
    ["checked_at", "2026-12-20"],
    ["isell_reference", "junk"],
  ])("%s = %j is refused", (path, value) => {
    expect(pathsOf(withPath(overview6740030(), path, value))).toContain(path);
  });

  it("deposit_method and deposit_date are optional, read like the full payload, and the method is redacted", () => {
    const none = parseIsellCheck(overview6740030());
    expect(none.ok && [none.data.depositMethod, none.data.depositDate]).toEqual([null, null]);
    const given = parseIsellCheck(withPath(withPath(overview6740030(), "payments.deposit_method", "Visa Debit"), "payments.deposit_date", "2026-11-26"));
    expect(given.ok && [given.data.depositMethod, given.data.depositDate]).toEqual(["Visa Debit", "2026-11-26"]);
    const leaky = parseIsellCheck(withPath(overview6740030(), "payments.deposit_method", "Card of casey@example.com"));
    expect(leaky.ok && JSON.stringify(leaky.data)).not.toContain("example.com");
    expect(pathsOf(withPath(overview6740030(), "payments.deposit_date", "26/11/2026"))).toContain("payments.deposit_date");
    expect(pathsOf(withPath(overview6740030(), "payments.deposit_method", ""))).toContain("payments.deposit_method");
  });

  it("a total price is optional and read as pence when given", () => {
    const r = parseIsellCheck(withPath(overview6740030(), "pricing", { currency: "GBP", gross_total_price: 1785.08 }));
    expect(r.ok && r.data.grossTotalPence).toBe(178508);
    expect(parseIsellCheck(withPath(overview6740030(), "pricing", null)).ok).toBe(true);
  });

  it("a check dated in the future is refused", () => {
    const far = new Date(Date.now() + 3 * 3_600_000).toISOString();
    expect(pathsOf(withPath(overview6740030(), "checked_at", far))).toContain("checked_at");
  });

  it("personal data never survives: extra name / email fields are dropped and flags are redacted", () => {
    const body = withPath(withPath(overview6740030(), "account_holder", "Ms Casey Leigh"), "flags", ["Lead email casey@example.com on file", "Overdue"]);
    const r = parseIsellCheck({ ...body, passengers: [{ first_name: "Casey", last_name: "Leigh", date_of_birth: "2001-10-15", lead: true }], lead_contact: { email: "casey@example.com" } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const json = JSON.stringify(r.data);
    for (const secret of ["Casey", "Leigh", "2001-10-15", "example.com"]) expect(json).not.toContain(secret);
  });

  it("a batch accepts overview and full items mixed, each on its own", () => {
    const batch = parseBatchChecks({ checked_at: "2026-12-20T09:00:00+00:00", bookings: [withPath(overview6740030(), "checked_at", undefined), withPath(hay6765189(), "checked_at", undefined), withPath(overview6740030(), "payments.amount_paid", undefined)] });
    expect(batch.ok).toBe(true);
    if (!batch.ok) return;
    expect(batch.items.map((i) => (i.ok ? i.data.scope : "invalid"))).toEqual(["overview", "full", "invalid"]);
  });
});
