import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { HAYS_REF_MESSAGE, normaliseHaysRef } from "@shared/booking-refs";
import { ISELL_ERROR_CODES, ISELL_LIMITS, type IsellFieldError } from "@shared/isell-check/isell-check.contract";
import { AppError } from "../../utils/error-handler";
import { cleanFlags, redactPersonalData } from "./isell-check.redact";
import type { IsellCheckInput, ParsedIsellCheck } from "./isell-check.types";

// Mirrors the Grok Bot payload spec (isell-booking-check-spec.md, version 2.0). Rules: ISO dates, money as numbers with
// at most 2 decimals, IATA airport codes, real booleans, null (never "") for a missing value.
// Personal data (passengers[], lead_contact.email, account_holder) is VALIDATED here and then DISCARDED by the final
// transform: it never reaches the service, the database or a log.

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!YMD.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const isoDate = z.string().refine(isRealDate, "must be a real date written YYYY-MM-DD");
const nullableIsoDate = isoDate.nullish().transform((v) => v ?? null);
const isoDateTime = z.string().datetime({ offset: true, message: "must be an ISO 8601 date-time with an offset, e.g. 2026-12-18T09:18:00+00:00" });

/** Pounds as a number with at most 2 decimals, returned as whole pence. A string such as "£12.00" is refused. */
const money = z
  .number({ invalid_type_error: "must be a number (not a string)", required_error: "is required" })
  .finite("must be a number")
  .min(0, "must not be negative")
  .max(99_999_999.99, "is too large")
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "must have at most 2 decimal places")
  .transform((n) => Math.round(n * 100));
const nullableMoney = money.nullish().transform((v) => v ?? null);

const requiredText = (max: number) => z.string({ required_error: "is required", invalid_type_error: "must be text" }).trim().min(1, "must not be empty").max(max, `must be at most ${max} characters`);
/** null when missing; an empty string is refused (the spec says send null). */
const optionalText = (max: number) => requiredText(max).nullish().transform((v) => v ?? null);

const iata = z
  .string({ required_error: "is required" })
  .trim()
  .regex(/^[A-Za-z]{3}$/, "must be a 3-letter IATA code")
  .transform((v) => v.toUpperCase());

const flight = z.object({
  flight_number: requiredText(20),
  departure_airport: iata,
  departure_datetime: isoDateTime,
  arrival_airport: iata,
  arrival_datetime: isoDateTime,
});

const count = (max = 99) => z.number({ required_error: "is required", invalid_type_error: "must be a whole number" }).int("must be a whole number").min(0, "must not be negative").max(max);

const haysRef = z
  .string({ required_error: "is required", invalid_type_error: "must be text" })
  .refine((v) => normaliseHaysRef(v) !== null, HAYS_REF_MESSAGE)
  .transform((v) => normaliseHaysRef(v) as string);

const currency = z
  .string({ required_error: "is required" })
  .trim()
  .regex(/^[A-Za-z]{3}$/, "must be a 3-letter currency code")
  .transform((v) => v.toUpperCase());

/** Shape-checked, then reduced to two numbers: how many passengers, and how many are the lead. */
const passengers = z
  .array(
    z.object({
      title: optionalText(20),
      first_name: requiredText(100),
      last_name: requiredText(100),
      date_of_birth: isoDate,
      lead: z.boolean({ required_error: "is required", invalid_type_error: "must be true or false" }),
    }),
    { required_error: "is required" },
  )
  .max(99)
  .transform((list) => ({ listCount: list.length, leadCount: list.filter((p) => p.lead).length }));

const checkedAtField = isoDateTime
  .transform((v) => new Date(v))
  .refine((d) => d.getTime() <= Date.now() + ISELL_LIMITS.futureToleranceMinutes * 60_000, "must not be in the future");

const rawCheck = z.object({
  scope: z.literal("full", { errorMap: () => ({ message: "must be \"overview\" or \"full\"" }) }).optional(),
  isell_reference: haysRef,
  portfolio_id: optionalText(40),
  account_holder: requiredText(200),
  hm_booking_reference: requiredText(60),
  supplier_reference: optionalText(80),
  checked_at: checkedAtField,
  accommodation: z.object({
    hotel_name: requiredText(200),
    resort: requiredText(200),
    nights: count(365),
    room_code: optionalText(60),
    room_type: requiredText(200),
    board_basis: requiredText(100),
  }),
  transfers_included: z.boolean({ required_error: "is required", invalid_type_error: "must be true or false" }),
  flights: z.object({ outbound: flight, return: flight }),
  party: z.object({ adults: count(), children: count(), infants: count(), total_passengers: count() }),
  passengers,
  lead_contact: z
    .object({
      email: z.string().trim().email("must be a valid email address").max(254).nullish().transform((v) => v ?? null),
      email_source: z.enum(["passengers_tab", "contact_tab", "none"]).nullish().transform((v) => v ?? null),
    })
    .nullish()
    .transform((v) => v ?? { email: null, email_source: null }),
  pricing: z.object({
    currency,
    gross_package_price: money,
    promo_discount: nullableMoney,
    service_charge: nullableMoney,
    gross_total_price: money,
  }),
  departure_date: isoDate,
  payment_due_date: isoDate,
  payments: z.object({
    currency: currency.nullish(),
    deposit_paid: money,
    deposit_method: optionalText(60).transform((v) => (v === null ? null : redactPersonalData(v))),
    deposit_date: nullableIsoDate,
    costings_deposit: nullableMoney,
    balance_due: money,
    balance_status: z.enum(["due", "overdue", "paid"], { errorMap: () => ({ message: "must be due, overdue or paid" }) }),
    direct_debit: z.boolean({ required_error: "is required", invalid_type_error: "must be true or false" }),
  }),
  // Free text from Grok: accepted generously, then redacted and cut to 20 x 200 characters (isell-check.redact.ts).
  flags: z
    .array(z.string().max(2000))
    .max(200)
    .nullish()
    .transform((v) => cleanFlags(v ?? [])),
});

// The Overview-only payload: what the iSell Overview tab shows (amount paid so far, balance due, due date, departure date,
// status) and, only when that tab shows it, the total price. Nothing about the hotel, flights or passengers.
const rawOverviewCheck = z.object({
  scope: z.literal("overview"),
  isell_reference: haysRef,
  checked_at: checkedAtField,
  departure_date: isoDate,
  payment_due_date: isoDate,
  payments: z.object({
    currency: currency.nullish(),
    amount_paid: money,
    // The method and date of the payment, only if the Overview tab shows them (else null: the payment then says it was not read).
    deposit_method: optionalText(60).transform((v) => (v === null ? null : redactPersonalData(v))),
    deposit_date: nullableIsoDate,
    balance_due: money,
    balance_status: z.enum(["due", "overdue", "paid"], { errorMap: () => ({ message: "must be due, overdue or paid" }) }),
  }),
  pricing: z
    .object({ currency: currency.nullish(), gross_total_price: nullableMoney })
    .nullish()
    .transform((v) => v ?? { currency: null, gross_total_price: null }),
  flags: z
    .array(z.string().max(2000))
    .max(200)
    .nullish()
    .transform((v) => cleanFlags(v ?? [])),
});

export const isellOverviewCheckSchema = rawOverviewCheck.transform((c): IsellCheckInput => ({
  scope: "overview",
  haysRef: c.isell_reference,
  checkedAt: c.checked_at,
  currency: c.payments.currency ?? c.pricing.currency ?? "GBP",
  grossPackagePence: null,
  grossTotalPence: c.pricing.gross_total_price,
  serviceChargePence: null,
  promoDiscountPence: null,
  // "Total paid so far" on the Overview tab: the same meaning the payments sync already uses.
  depositPaidPence: c.payments.amount_paid,
  depositMethod: c.payments.deposit_method,
  depositDate: c.payments.deposit_date,
  costingsDepositPence: null,
  balanceDuePence: c.payments.balance_due,
  paymentDueDate: c.payment_due_date,
  departureDate: c.departure_date,
  adults: null,
  children: null,
  infants: null,
  totalPassengers: null,
  passengerListCount: null,
  leadCount: null,
  emailPresent: null,
  emailSource: null,
  grokFlags: c.flags,
  snapshot: null,
}));

export const isellCheckSchema = rawCheck.transform((c): IsellCheckInput => ({
  scope: "full",
  haysRef: c.isell_reference,
  checkedAt: c.checked_at,
  currency: c.pricing.currency,
  grossPackagePence: c.pricing.gross_package_price,
  grossTotalPence: c.pricing.gross_total_price,
  serviceChargePence: c.pricing.service_charge,
  promoDiscountPence: c.pricing.promo_discount,
  depositPaidPence: c.payments.deposit_paid,
  depositMethod: c.payments.deposit_method,
  depositDate: c.payments.deposit_date,
  costingsDepositPence: c.payments.costings_deposit,
  balanceDuePence: c.payments.balance_due,
  paymentDueDate: c.payment_due_date,
  departureDate: c.departure_date,
  adults: c.party.adults,
  children: c.party.children,
  infants: c.party.infants,
  totalPassengers: c.party.total_passengers,
  passengerListCount: c.passengers.listCount,
  leadCount: c.passengers.leadCount,
  emailPresent: c.lead_contact.email !== null,
  emailSource: c.lead_contact.email_source,
  grokFlags: c.flags,
  snapshot: {
    portfolioId: c.portfolio_id,
    hmBookingReference: c.hm_booking_reference,
    supplierReference: c.supplier_reference,
    transfersIncluded: c.transfers_included,
    accommodation: {
      hotelName: c.accommodation.hotel_name,
      resort: c.accommodation.resort,
      nights: c.accommodation.nights,
      roomCode: c.accommodation.room_code,
      roomType: c.accommodation.room_type,
      boardBasis: c.accommodation.board_basis,
    },
    flights: {
      outbound: toFlight(c.flights.outbound),
      return: toFlight(c.flights.return),
    },
  },
}));

function toFlight(f: z.infer<typeof flight>) {
  return {
    flightNumber: f.flight_number,
    departureAirport: f.departure_airport,
    departureDatetime: f.departure_datetime,
    arrivalAirport: f.arrival_airport,
    arrivalDatetime: f.arrival_datetime,
  };
}

function fieldErrors(error: z.ZodError): IsellFieldError[] {
  return error.issues.map((i) => ({ path: i.path.join(".") || "(body)", message: i.message }));
}

/** The canonical ref of a raw payload when it carries a valid one (used to label a rejected batch item), else null. */
function refOf(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null) return null;
  const ref = (raw as Record<string, unknown>).isell_reference;
  return typeof ref === "string" ? normaliseHaysRef(ref) : null;
}

/** The scope of a raw payload, forgiving about case and spaces: missing or null = full; anything unreadable = invalid. */
function scopeOf(value: unknown): "full" | "overview" | "invalid" {
  if (value === undefined || value === null) return "full";
  if (typeof value !== "string") return "invalid";
  const v = value.trim().toLowerCase();
  return v === "overview" ? "overview" : v === "full" ? "full" : "invalid";
}

/** Validates one push. Never throws. */
export function parseIsellCheck(raw: unknown): ParsedIsellCheck {
  const body = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : null;
  const scope = scopeOf(body?.scope);
  if (scope === "invalid") return { ok: false, ref: refOf(raw), errors: [{ path: "scope", message: "must be \"overview\" or \"full\" (or left out for a full check)" }] };
  const result = scope === "overview" ? isellOverviewCheckSchema.safeParse({ ...body, scope: "overview" }) : isellCheckSchema.safeParse(body && "scope" in body ? { ...body, scope: undefined } : raw);
  if (result.success) return { ok: true, data: result.data };
  return { ok: false, ref: refOf(raw), errors: fieldErrors(result.error) };
}

const batchEnvelope = z.object({
  body: z.object({
    checked_at: z.string().optional(),
    bookings: z
      .array(z.unknown(), { required_error: "bookings is required", invalid_type_error: "bookings must be a list" })
      .min(1, "bookings must have at least one booking")
      .max(ISELL_LIMITS.batchMax, `bookings is limited to ${ISELL_LIMITS.batchMax} per request`),
  }),
});

function invalid(errors: IsellFieldError[]): AppError {
  return new AppError("Validation failed", 400, true, ISELL_ERROR_CODES.invalid, { errors });
}

/** POST /isell/checks: the whole list of failing fields in a 400. On success req.body is the validated, PII-free input. */
export function validateSingleCheck(req: Request, _res: Response, next: NextFunction): void {
  const parsed = parseIsellCheck(req.body);
  if (!parsed.ok) return next(invalid(parsed.errors));
  req.body = parsed.data;
  next();
}

/**
 * POST /isell/checks/batch: the envelope is validated here (a bad envelope is a 400); each booking is validated on its own
 * so one bad booking never rejects the rest. On success req.body = { items: ParsedIsellCheck[] } in request order.
 * A booking with no checked_at inherits the batch's.
 */
export function validateBatchChecks(req: Request, _res: Response, next: NextFunction): void {
  const parsed = parseBatchChecks(req.body);
  if (!parsed.ok) return next(invalid(parsed.errors));
  req.body = { items: parsed.items };
  next();
}

export type ParsedBatch = { ok: true; items: ParsedIsellCheck[] } | { ok: false; errors: IsellFieldError[] };

/** The batch rules of validateBatchChecks as a pure function (the MCP tool uses it too). Never throws. */
export function parseBatchChecks(body: unknown): ParsedBatch {
  const envelope = batchEnvelope.safeParse({ body });
  if (!envelope.success) return { ok: false, errors: fieldErrors(envelope.error).map((e) => ({ ...e, path: e.path.replace(/^body\./, "") })) };
  const { checked_at, bookings } = envelope.data.body;
  const items = bookings.map((b) => {
    const withStamp = checked_at && typeof b === "object" && b !== null && (b as Record<string, unknown>).checked_at === undefined ? { ...(b as object), checked_at } : b;
    return parseIsellCheck(withStamp);
  });
  return { ok: true, items };
}

export const checkRefParamsValidator = z.object({
  params: z.object({ ref: z.string().refine((v) => normaliseHaysRef(v) !== null, HAYS_REF_MESSAGE) }),
});

export const bookingIsellParamsValidator = z.object({
  params: z.object({ bookingId: z.string().uuid("bookingId must be a valid id") }),
});

/** "Update from iSell": only the check being applied; every figure comes from the stored check, never from the request. */
export const isellOverrideValidator = z.object({
  params: z.object({ bookingId: z.string().uuid("bookingId must be a valid id") }),
  body: z.object({ checkId: z.string().uuid("checkId must be a valid id") }).strict(),
});
