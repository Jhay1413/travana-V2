import { z } from "zod";
import { PAYMENT_METHOD_SETUP_TYPES, billingDetailsBodySchema, planChangeBodySchema, promoBodySchema } from "@shared/billing/billing-actions.contract";

/** Invoices before 2000 or far in the future are a typo, not a request. */
const yearQuery = z.coerce.number().int("Year must be a whole number").min(2000, "Year is too early").max(2100, "Year is too late").optional();

export const invoiceListQuerySchema = z.object({
  query: z.object({ year: yearQuery }),
});

/** The archive of a year's PDFs (same year rules). */
export const invoiceArchiveQuerySchema = invoiceListQuerySchema;

/** Our own invoice row id (a UUID); anything else is refused before it reaches a query. */
export const invoiceIdParamSchema = z.object({
  params: z.object({ id: z.string().uuid("Invoice id is not valid") }),
});

// ---- Self-serve actions (the bodies are shared with the Billing page: shared/billing/billing-actions.contract.ts) ----

/** Plan chooser: checkout, preview and change all take the same plan + interval. */
export const planChangeSchema = z.object({ body: planChangeBodySchema });

export const paymentMethodSetupSchema = z.object({
  body: z.object({ type: z.enum(PAYMENT_METHOD_SETUP_TYPES, { errorMap: () => ({ message: "Choose card or Direct Debit" }) }) }),
});

/** Stripe's own payment method id ("pm_..."); whether it is this agency's is checked in the service. */
export const paymentMethodIdParamSchema = z.object({
  params: z.object({ id: z.string().regex(/^pm_[A-Za-z0-9_]{1,100}$/, "Payment method id is not valid") }),
});

export const billingDetailsSchema = z.object({ body: billingDetailsBodySchema });

export const promoSchema = z.object({ body: promoBodySchema });
