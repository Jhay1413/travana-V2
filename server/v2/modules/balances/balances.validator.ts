import { z } from "zod";
import { BALANCE_ERRORS, BALANCE_FILTERS, BALANCE_LIMITS, PAYMENT_METHODS } from "@shared/balances/balances.contract";

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date written YYYY-MM-DD (rejects 2026-02-30). */
function isRealDate(value: string): boolean {
  if (!YMD.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const ymd = z.string().refine(isRealDate, "Dates must be real YYYY-MM-DD dates");
const bookingId = z.string().uuid("bookingId must be a valid id");
const paymentId = z.string().uuid("paymentId must be a valid id");
const branchId = z.string().uuid("branchId must be a valid id").optional();

function wholeNumber(name: string, min: number, max: number) {
  return z
    .string()
    .regex(/^\d{1,6}$/, `${name} must be a whole number`)
    .refine((v) => Number(v) >= min && Number(v) <= max, `${name} must be between ${min} and ${max}`)
    .optional();
}

const searchText = z
  .string()
  .max(BALANCE_LIMITS.maxQuery * 4, `q is limited to ${BALANCE_LIMITS.maxQuery} characters`)
  .refine((v) => v.trim().length <= BALANCE_LIMITS.maxQuery, `q is limited to ${BALANCE_LIMITS.maxQuery} characters`)
  .optional();

const amountPence = z
  .number({ invalid_type_error: BALANCE_ERRORS.amountInvalid, required_error: BALANCE_ERRORS.amountInvalid })
  .int(BALANCE_ERRORS.amountInvalid)
  .min(1, BALANCE_ERRORS.amountInvalid)
  .max(BALANCE_LIMITS.maxPaymentPence, BALANCE_ERRORS.amountTooBig);

const method = z.enum(PAYMENT_METHODS, { errorMap: () => ({ message: `method must be one of: ${PAYMENT_METHODS.join(", ")}` }) });
const note = z.string().trim().max(BALANCE_LIMITS.maxNote, `A note can be up to ${BALANCE_LIMITS.maxNote} characters`);
const channel = z.enum(["whatsapp", "sms"], { errorMap: () => ({ message: "channel must be whatsapp or sms" }) });

export const summaryValidator = z.object({ query: z.object({ branchId }).strict() });

export const listValidator = z.object({
  query: z
    .object({
      filter: z.enum(BALANCE_FILTERS).optional(),
      agentId: z.string().min(1, "agentId cannot be empty").max(64, "agentId is too long").optional(),
      q: searchText,
      branchId,
      /** The effective due date range, either end open. */
      dueFrom: ymd.optional(),
      dueTo: ymd.optional(),
      page: wholeNumber("page", 1, BALANCE_LIMITS.maxPage),
      pageSize: wholeNumber("pageSize", 1, BALANCE_LIMITS.maxPageSize),
    })
    .strict()
    .refine((query) => !query.dueFrom || !query.dueTo || query.dueFrom <= query.dueTo, { message: BALANCE_ERRORS.dueRange, path: ["dueTo"] }),
});

export const bookingParamsValidator = z.object({ params: z.object({ bookingId }) });

export const recordPaymentValidator = z.object({
  params: z.object({ bookingId }),
  body: z.object({ amountPence, method, paidAt: ymd, note: note.optional() }).strict(),
});

export const editPaymentValidator = z.object({
  params: z.object({ bookingId, paymentId }),
  body: z
    .object({ amountPence: amountPence.optional(), method: method.optional(), paidAt: ymd.optional(), note: note.nullable().optional() })
    .strict()
    .refine((b) => Object.values(b).some((v) => v !== undefined), "Nothing to change"),
});

export const paymentParamsValidator = z.object({ params: z.object({ bookingId, paymentId }) });

export const moveDueDateValidator = z.object({
  params: z.object({ bookingId }),
  body: z
    .object({
      dueDate: ymd,
      reason: z.string().trim().max(BALANCE_LIMITS.maxReason, `A reason can be up to ${BALANCE_LIMITS.maxReason} characters`).optional(),
      restartReminders: z.boolean(),
      tellClient: z.boolean(),
      channel: channel.optional(),
    })
    .strict(),
});

export const sendReminderValidator = z.object({
  params: z.object({ bookingId }),
  body: z
    .object({
      stage: z.union([z.literal(1), z.literal(2), z.literal(3)], { errorMap: () => ({ message: "stage must be 1, 2 or 3" }) }),
      channel: channel.optional(),
    })
    .strict(),
});

export const bulkRemindersValidator = z.object({
  body: z
    .object({
      branchId,
      expectedCount: z.number({ invalid_type_error: "expectedCount must be a whole number" }).int("expectedCount must be a whole number").min(0).max(1_000_000),
    })
    .strict(),
});

export type SummaryQuery = z.infer<typeof summaryValidator>["query"];
export type ListQuery = z.infer<typeof listValidator>["query"];
export type RecordPaymentBody = z.infer<typeof recordPaymentValidator>["body"];
export type EditPaymentBody = z.infer<typeof editPaymentValidator>["body"];
export type MoveDueDateBody = z.infer<typeof moveDueDateValidator>["body"];
export type SendReminderBody = z.infer<typeof sendReminderValidator>["body"];
export type BulkRemindersBody = z.infer<typeof bulkRemindersValidator>["body"];
