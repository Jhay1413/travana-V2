// The Billing page reads the shared contract; re-exported so the feature has one place to import types from.
export type {
  BillingDetails,
  BillingInvoiceArchive,
  BillingInvoiceDetail,
  BillingInvoiceLine,
  BillingInvoiceList,
  BillingInvoiceListItem,
  BillingInvoiceStatus,
  BillingNextPayment,
  BillingOverview,
  BillingPaymentMethodSummary,
  BillingPendingChange,
  BillingPlanSummary,
  BillingUpcomingInvoice,
  BillingUsage,
  BillingUsageKey,
  BillingUsageRow,
} from "@shared/billing/billing-view.contract";
export type { PublicPlan } from "@shared/billing/plan.contract";
export type { BillingLockedDetail, BillingStatusLight } from "@shared/billing/billing-lock.contract";
export type {
  BillingDetailsInput,
  BillingPaymentMethodItem,
  BillingRedirect,
  InvoiceEmailed,
  PaymentMethodDefaulted,
  PaymentMethodSetupType,
  PlanCancelScheduled,
  PlanChangeApplied,
  PlanChangeInput,
  PlanChangePreview,
  PlanPaused,
  PromoApplied,
} from "@shared/billing/billing-actions.contract";

/** How the pieces of the page tell the owner what happened (the green status bar, or a red one for a refusal). */
export interface BillingReporter {
  success: (text: string) => void;
  failure: (text: string) => void;
}
