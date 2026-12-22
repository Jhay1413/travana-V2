import type { BillingInterval, BillingMode, BillingStatus } from "./billing-account.contract";

/**
 * What the agency Billing page reads (GET /api/v2/billing/*). JSON shapes: dates are ISO strings, money is whole pence.
 * The self-serve actions (billing-actions.contract.ts) change the same data.
 */

export interface BillingPlanSummary {
  code: string;
  name: string;
  tagline: string | null;
  priceCentsMonthly: number;
  priceCentsYearly: number | null;
  currency: string;
  /** How the agency pays for this plan (month when it has no Stripe subscription yet). */
  interval: BillingInterval;
  seatLimit: number | null;
  branchLimit: number | null;
}

export interface BillingNextPayment {
  amountCents: number;
  currency: string;
  /** When it will be taken (end of the current period); null when Stripe does not say. */
  date: string | null;
}

export interface BillingSeats {
  used: number;
  limit: number | null;
}

export interface BillingSpent {
  year: number;
  totalCents: number;
  invoiceCount: number;
  /** True when every counted invoice is paid. */
  allPaid: boolean;
}

export interface BillingPendingChange {
  planCode: string;
  planName: string;
  interval: BillingInterval | null;
  effectiveAt: string | null;
}

export interface BillingPaymentMethodSummary {
  type: string;
  label: string;
}

/** Details printed on every invoice. The address is kept in separate lines; the page joins them. */
export interface BillingDetails {
  companyName: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  postalCode: string | null;
  country: string;
  vatNumber: string | null;
  invoiceEmails: string[];
  poNumber: string | null;
}

export interface BillingOverview {
  /** False when no Stripe key is set on the server: the page never offers online billing then. */
  configured: boolean;
  billingMode: BillingMode;
  status: BillingStatus;
  orgName: string;
  /** When the agency joined Travana (ISO). */
  memberSince: string | null;
  plan: BillingPlanSummary | null;
  currentPeriodEnd: string | null;
  /** Stripe agencies with a live subscription only; null otherwise (or when Stripe could not be asked). */
  nextPayment: BillingNextPayment | null;
  seats: BillingSeats;
  spent: BillingSpent;
  pendingChange: BillingPendingChange | null;
  cancelAtPeriodEnd: boolean;
  /** Set while the plan is paused. */
  pausedUntil: string | null;
  /** Owner-only lock: agents cannot sign in. */
  locked: boolean;
  /** Credit on the account in pence; null when unknown (not a Stripe agency, or Stripe unreachable). */
  creditCents: number | null;
  paymentMethod: BillingPaymentMethodSummary | null;
  billingDetails: BillingDetails;
  /** The agency has a subscription that is not over; false means a plan is chosen through Checkout. */
  hasSubscription: boolean;
  /** A Super Admin is signed in as this agency: the page is view only and the server refuses every change. */
  viewOnly: boolean;
}

export type BillingUsageKey = "users" | "whatsapp" | "sms";

export interface BillingUsageRow {
  key: BillingUsageKey;
  label: string;
  used: number;
  /** null = no limit set. */
  limit: number | null;
}

export interface BillingUsage {
  rows: BillingUsageRow[];
}

export type BillingInvoiceStatus = "draft" | "open" | "paid" | "uncollectible" | "void";

export interface BillingInvoiceListItem {
  /** Our own row id: the only id the client ever sends back. */
  id: string;
  number: string | null;
  status: BillingInvoiceStatus;
  periodStart: string | null;
  periodEnd: string | null;
  issuedAt: string | null;
  paidAt: string | null;
  totalCents: number;
  currency: string;
  /** Paid only after more than one attempt. */
  paidLate: boolean;
}

export interface BillingInvoiceList {
  year: number;
  /** Years with invoices (newest first) plus the current year, for the year toggle. */
  years: number[];
  invoices: BillingInvoiceListItem[];
  /** Sum of the year's non-void invoices, whole pence. */
  totalCents: number;
}

export interface BillingInvoiceLine {
  description: string;
  quantity: number;
  unitAmountCents: number;
  amountCents: number;
}

export interface BillingInvoiceDetail extends BillingInvoiceListItem {
  subtotalCents: number;
  taxCents: number;
  amountPaidCents: number;
  lines: BillingInvoiceLine[];
  /** Stripe's hosted page, for paying an open invoice. */
  hostedInvoiceUrl: string | null;
  /** Our own endpoint that opens the PDF (never Stripe's URL). */
  pdfPath: string;
}

export interface BillingUpcomingInvoice {
  currency: string;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  amountDueCents: number;
  /** Credit that comes off it (total minus amount due, when positive). */
  creditCents: number;
  issuedAt: string | null;
  lines: BillingInvoiceLine[];
}

export interface BillingInvoiceArchiveItem {
  id: string;
  number: string | null;
  pdfPath: string;
}

export interface BillingInvoiceArchive {
  year: number;
  invoices: BillingInvoiceArchiveItem[];
}
