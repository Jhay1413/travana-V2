import type { BillingInterval } from "@shared/billing/billing-account.contract";
import { getStripeConfig } from "../../../config/stripe";
import { AppError } from "../../../utils/error-handler";

/**
 * The only door to Stripe. Services depend on this interface and our own small DTOs, never on Stripe's SDK types, so
 * tests swap in a double (`vi.mock` of getBillingGateway) and the SDK can change without touching business code.
 * Every write accepts an optional idempotency key; the SDK implementation generates one when none is given.
 */

export interface WriteOptions {
  idempotencyKey?: string;
}

export type GatewayPaymentMethodType = "card" | "bacs_debit";

/** Stripe's own subscription statuses. */
export type GatewaySubscriptionStatus =
  | "incomplete"
  | "incomplete_expired"
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "paused";

export interface GatewayCustomer {
  id: string;
  name: string | null;
  email: string | null;
  defaultPaymentMethodId: string | null;
  /** Credit on the account, in pence (positive = money in the customer's favour). */
  creditCents: number;
  orgId: string | null;
}

export interface CustomerDetailsInput {
  name?: string | null;
  email?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  postalCode?: string | null;
  country?: string | null;
  vatNumber?: string | null;
  phone?: string | null;
  /** Printed on every invoice as a custom field (null clears it). */
  poNumber?: string | null;
}

/** A plan change that Stripe will make by itself at a later date (a subscription schedule's next phase). */
export interface GatewayPendingChange {
  priceId: string;
  effectiveAt: Date;
  /** price.metadata.planCode: lets an archived (grandfathered) price still name its plan. */
  planCode: string | null;
  interval: BillingInterval | null;
}

export interface GatewaySubscription {
  id: string;
  customerId: string;
  status: GatewaySubscriptionStatus;
  /** The price of the (single) subscription item; null when the subscription has no item. */
  priceId: string | null;
  /** What that price actually charges per period, in pence (a grandfathered price differs from the catalogue); null when unknown. */
  unitAmountCents: number | null;
  interval: BillingInterval | null;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: Date | null;
  /** True while collection is paused. */
  paused: boolean;
  pauseResumesAt: Date | null;
  scheduleId: string | null;
  /** Start of the schedule's current phase; once it reaches the pending change's date the schedule is spent. */
  scheduleCurrentPhaseStart: Date | null;
  pendingChange: GatewayPendingChange | null;
  /** price.metadata.planCode of the subscription's price (survives the price being archived). */
  planCode: string | null;
  defaultPaymentMethodId: string | null;
  latestInvoiceId: string | null;
  trialEnd: Date | null;
}

export interface GatewayInvoiceLine {
  description: string;
  quantity: number;
  amountCents: number;
}

export interface GatewayInvoice {
  id: string;
  customerId: string | null;
  subscriptionId: string | null;
  number: string | null;
  /** draft | open | paid | uncollectible | void */
  status: string;
  periodStart: Date | null;
  periodEnd: Date | null;
  issuedAt: Date | null;
  paidAt: Date | null;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  amountPaidCents: number;
  currency: string;
  hostedInvoiceUrl: string | null;
  invoicePdfUrl: string | null;
  attemptCount: number;
  /** The invoice's line items (what Stripe returns with the invoice); may be absent. */
  lines?: GatewayInvoiceLine[];
}

export interface GatewayInvoicePreview {
  currency: string;
  subtotalCents: number;
  /** After discounts, before VAT (Stripe's total_excluding_tax). */
  totalExcludingTaxCents: number;
  taxCents: number;
  totalCents: number;
  /** What would be charged now (after credit), in pence. */
  amountDueCents: number;
  lines: { description: string; amountCents: number }[];
}

export interface GatewayPaymentMethod {
  id: string;
  type: string;
  /** "Visa ending 4242" / "Bacs Direct Debit ending 1234" */
  label: string;
  customerId: string | null;
}

export interface GatewayCheckoutSession {
  id: string;
  url: string | null;
}

export interface GatewayCheckoutResult {
  id: string;
  mode: "subscription" | "setup" | "payment";
  status: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  orgId: string | null;
}

export interface GatewayPromotionCode {
  id: string;
  code: string;
  active: boolean;
  percentOff: number | null;
  amountOffCents: number | null;
  name: string | null;
}

export interface GatewayProduct {
  id: string;
}

export interface GatewayPrice {
  id: string;
  amountCents: number;
  interval: BillingInterval;
  active: boolean;
}

/** A verified webhook event reduced to the ids the handlers need; `payload` is stored for the audit trail only. */
export interface GatewayEvent {
  id: string;
  type: string;
  createdAt: Date;
  objectId: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  invoiceId: string | null;
  paymentMethodId: string | null;
  /** metadata.orgId on the object, only ever a cross-check. */
  metadataOrgId: string | null;
  payload: Record<string, unknown>;
}

export interface BillingGateway {
  // Customers
  createCustomer(input: { orgId: string; name: string; email?: string | null }, opts?: WriteOptions): Promise<GatewayCustomer>;
  getCustomer(customerId: string): Promise<GatewayCustomer>;
  updateCustomerDetails(customerId: string, details: CustomerDetailsInput, opts?: WriteOptions): Promise<GatewayCustomer>;

  // Checkout
  createSubscriptionCheckout(
    input: { customerId: string; orgId: string; priceId: string; paymentMethodTypes: GatewayPaymentMethodType[]; successUrl: string; cancelUrl: string; promotionCodeId?: string | null },
    opts?: WriteOptions,
  ): Promise<GatewayCheckoutSession>;
  createSetupCheckout(
    input: { customerId: string; orgId: string; paymentMethodTypes: GatewayPaymentMethodType[]; successUrl: string; cancelUrl: string },
    opts?: WriteOptions,
  ): Promise<GatewayCheckoutSession>;
  getCheckoutSession(sessionId: string): Promise<GatewayCheckoutResult>;

  // Payment methods
  listPaymentMethods(customerId: string): Promise<GatewayPaymentMethod[]>;
  getPaymentMethod(paymentMethodId: string): Promise<GatewayPaymentMethod>;
  detachPaymentMethod(paymentMethodId: string, opts?: WriteOptions): Promise<void>;
  /** Makes the method the customer's default and, when given, the subscription's default. */
  setDefaultPaymentMethod(input: { customerId: string; paymentMethodId: string; subscriptionId?: string | null }, opts?: WriteOptions): Promise<void>;

  // Subscriptions
  getSubscription(subscriptionId: string): Promise<GatewaySubscription>;
  /** Swap the plan now; the difference is invoiced immediately (proration_behavior always_invoice). */
  changeSubscriptionNow(input: { subscriptionId: string; newPriceId: string }, opts?: WriteOptions): Promise<GatewaySubscription>;
  /** Swap the plan at the end of the current period via a subscription schedule. Returns the schedule id. */
  scheduleSubscriptionChange(input: { subscriptionId: string; newPriceId: string }, opts?: WriteOptions): Promise<string>;
  releaseSchedule(scheduleId: string, opts?: WriteOptions): Promise<void>;
  previewInvoice(input: { customerId: string; subscriptionId: string; newPriceId: string }): Promise<GatewayInvoicePreview>;
  /** The next invoice exactly as Stripe will raise it (current price, discounts, credit): no change is simulated. */
  previewRenewal(input: { customerId: string; subscriptionId: string }): Promise<GatewayInvoicePreview>;
  setCancelAtPeriodEnd(subscriptionId: string, cancel: boolean, opts?: WriteOptions): Promise<GatewaySubscription>;
  pauseCollection(input: { subscriptionId: string; resumesAt: Date }, opts?: WriteOptions): Promise<GatewaySubscription>;
  resumeCollection(subscriptionId: string, opts?: WriteOptions): Promise<GatewaySubscription>;

  // Promotion codes and credit
  findPromotionCode(code: string): Promise<GatewayPromotionCode | null>;
  applyPromotionCode(input: { subscriptionId: string; promotionCodeId: string }, opts?: WriteOptions): Promise<GatewaySubscription>;
  getCustomerCreditCents(customerId: string): Promise<number>;
  /** Adds credit (positive pence) to the customer's balance; it is used up by the next invoices. */
  creditCustomer(input: { customerId: string; amountCents: number; description: string }, opts?: WriteOptions): Promise<void>;

  // Invoices
  getInvoice(invoiceId: string): Promise<GatewayInvoice>;
  listInvoices(customerId: string, opts?: { limit?: number; startingAfter?: string }): Promise<{ invoices: GatewayInvoice[]; hasMore: boolean }>;

  // Catalogue (Super Admin)
  upsertProduct(input: { productId: string | null; planCode: string; name: string; description: string | null }, opts?: WriteOptions): Promise<GatewayProduct>;
  getPrice(priceId: string): Promise<GatewayPrice | null>;
  createPrice(input: { productId: string; planCode: string; amountCents: number; interval: BillingInterval; currency: string }, opts?: WriteOptions): Promise<GatewayPrice>;
  archivePrice(priceId: string, opts?: WriteOptions): Promise<void>;

  // Webhooks
  /** Verifies the signature over the raw body and reduces the event. Throws AppError 400 when the signature is wrong. */
  constructEvent(rawBody: Buffer | string, signatureHeader: string): GatewayEvent;
  /** Reduces an event payload that was verified and stored earlier (no signature to check). Used to retry stored events. */
  reduceStoredEvent(payload: Record<string, unknown>): GatewayEvent;
}

let override: BillingGateway | null = null;
let cached: { key: string; gateway: BillingGateway } | null = null;

/** Test hook: replaces the gateway for the whole process (null puts the real one back). Prefer vi.mock in unit tests. */
export function setBillingGatewayForTests(gateway: BillingGateway | null): void {
  override = gateway;
}

/**
 * The gateway for the current environment. Throws AppError 503 BILLING_NOT_CONFIGURED when no Stripe key is set, so
 * every billing service gets the same "contact us" behaviour for free. The SDK file is loaded lazily so a server
 * without Stripe never touches it.
 */
export async function getBillingGateway(): Promise<BillingGateway> {
  if (override) return override;
  const config = getStripeConfig();
  if (!config) throw billingNotConfigured();
  const key = JSON.stringify(config);
  if (cached?.key === key) return cached.gateway;
  const { createStripeGateway } = await import("./stripe-gateway");
  const gateway = createStripeGateway(config);
  cached = { key, gateway };
  return gateway;
}

/** A charge needs the VAT rate; without STRIPE_VAT_TAX_RATE_ID billing is treated as not configured (reads still work). */
export function vatNotConfigured(): AppError {
  return new AppError("Online billing isn’t fully set up yet (the VAT rate is missing). Please contact us.", 503, true, "BILLING_NOT_CONFIGURED");
}

export function billingNotConfigured(): AppError {
  return new AppError("Online billing is not available yet. Please contact us.", 503, true, "BILLING_NOT_CONFIGURED");
}
