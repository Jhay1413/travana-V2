import { z } from "zod";
import { BILLING_INTERVALS, type BillingInterval } from "./billing-account.contract";
import { MAX_INVOICE_EMAILS, isValidUkVatNumber } from "./billing-details.rules";

/**
 * What the agency Billing page sends to, and gets back from, the self-serve actions (POST/PATCH/DELETE /api/v2/billing/*).
 * JSON shapes: dates are ISO strings, money is whole pence. Every amount here is before VAT unless its name says otherwise.
 */

// ---- Request bodies (validated on the server by the same schemas) --------------------------------------------------

export const planChangeBodySchema = z.object({
  planCode: z.string().trim().min(1, "Choose a plan").max(64),
  interval: z.enum(BILLING_INTERVALS, { errorMap: () => ({ message: "Choose monthly or yearly" }) }),
});
export type PlanChangeInput = z.infer<typeof planChangeBodySchema>;

export const PAYMENT_METHOD_SETUP_TYPES = ["card", "bacs_debit"] as const;
export type PaymentMethodSetupType = (typeof PAYMENT_METHOD_SETUP_TYPES)[number];

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

export const billingDetailsBodySchema = z.object({
  companyName: z.string().trim().min(1, "Enter your company name").max(200),
  addressLine1: z.string().trim().min(1, "Enter the first line of your address").max(200),
  addressLine2: optionalText(200),
  city: z.string().trim().min(1, "Enter your town or city").max(120),
  postalCode: z.string().trim().min(1, "Enter your postcode").max(16),
  country: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/, "Country must be a 2-letter code such as GB")
    .default("GB"),
  vatNumber: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .optional()
    .refine((v) => v === null || v === undefined || v === "" || isValidUkVatNumber(v), "A UK VAT number is GB followed by 9 or 12 digits"),
  invoiceEmails: z
    .array(z.string().trim().email("One of the invoice email addresses is not valid"))
    .min(1, "Enter at least one invoice email address")
    .max(MAX_INVOICE_EMAILS, `Use at most ${MAX_INVOICE_EMAILS} invoice email addresses`),
  poNumber: optionalText(64),
});
export type BillingDetailsInput = z.infer<typeof billingDetailsBodySchema>;

export const promoBodySchema = z.object({
  code: z.string().trim().min(1, "Type a code first").max(64),
});

// ---- Results --------------------------------------------------------------------------------------------------------

export type PlanChangeTiming = "immediate" | "renewal";
/** `cycle_change` = same plan, monthly <-> yearly. */
export type PlanChangeDirection = "upgrade" | "downgrade" | "same_price" | "cycle_change";

export interface PlanChangePreview {
  planCode: string;
  planName: string;
  interval: BillingInterval;
  direction: PlanChangeDirection;
  timing: PlanChangeTiming;
  /** When the change takes effect: now for an immediate change, the end of the current period otherwise. */
  effectiveAt: string;
  /** Net charge today: after discounts, before VAT (0 for a change at renewal). */
  amountDueTodayCents: number;
  /** The VAT on that. */
  vatTodayCents: number;
  /** What is actually taken today (VAT included) once account credit is used: Stripe's amount due. */
  payTodayCents: number;
  /** What the new plan costs each billing period, before VAT. */
  recurringCents: number;
  currency: string;
  /** True when the agency has more users or branches than the new plan allows; the change is refused. */
  blocked: boolean;
  blockedReasons: string[];
}

export interface PlanChangeApplied {
  planCode: string;
  planName: string;
  interval: BillingInterval;
  timing: PlanChangeTiming;
  effectiveAt: string;
}

/** Where to send the browser (Stripe's hosted page). */
export interface BillingRedirect {
  url: string;
}

export interface BillingPaymentMethodItem {
  id: string;
  type: string;
  label: string;
  isDefault: boolean;
}

export interface PaymentMethodDefaulted {
  label: string;
}

export interface PromoApplied {
  /** "10% off", "£5.00 off" or the coupon's own name. */
  description: string;
}

export interface PlanPaused {
  resumesAt: string;
}

export interface PlanCancelScheduled {
  endsAt: string | null;
}

export interface InvoiceEmailed {
  sentTo: string[];
}
