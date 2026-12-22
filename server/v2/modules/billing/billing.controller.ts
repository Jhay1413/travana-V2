import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { successResponse } from "../../utils/response";
import { getScope } from "../../utils/scope";
import type { BillingDetailsInput, PaymentMethodSetupType, PlanChangeInput } from "@shared/billing/billing-actions.contract";
import { requestOrigin } from "../../utils/link-base";
import { billingService } from "./billing.service";
import { billingActionsService } from "./billing-actions.service";
import { billingInvoiceService } from "./billing-invoice.service";
import { billingLockService } from "./billing-lock.service";

/** Query values were checked by the validator middleware; this only turns the optional string into a number. */
function yearOf(req: Request): number | undefined {
  const raw = req.query.year;
  return typeof raw === "string" && raw !== "" ? Number(raw) : undefined;
}

/** The :id of the route (a UUID, checked by the validator middleware before this runs). */
function idOf(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? (raw[0] ?? "") : raw;
}

export const billingController = {
  // GET /api/v2/billing/overview
  overview: asyncHandler(async (req: Request, res: Response) => {
    const { orgId, impersonating } = getScope(req);
    successResponse(res, await billingService.getOverview(orgId, undefined, impersonating === true));
  }),

  // GET /api/v2/billing/status (database only: the app shell's past-due banner; never calls Stripe)
  status: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    successResponse(res, await billingLockService.getStatus(orgId));
  }),

  // GET /api/v2/billing/usage
  usage: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    successResponse(res, await billingService.getUsage(orgId));
  }),

  // GET /api/v2/billing/plans
  plans: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    successResponse(res, await billingService.listPlans(orgId));
  }),

  // GET /api/v2/billing/invoices?year=
  listInvoices: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    successResponse(res, await billingInvoiceService.list(orgId, yearOf(req)));
  }),

  // GET /api/v2/billing/invoices/upcoming
  upcomingInvoice: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    successResponse(res, await billingInvoiceService.upcoming(orgId));
  }),

  // GET /api/v2/billing/invoices/archive?year=
  invoiceArchive: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    successResponse(res, await billingInvoiceService.archive(orgId, yearOf(req)));
  }),

  // GET /api/v2/billing/invoices/:id
  invoiceDetail: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    successResponse(res, await billingInvoiceService.getDetail(orgId, idOf(req)));
  }),

  // GET /api/v2/billing/invoices/:id/pdf  (302 to Stripe's hosted PDF)
  invoicePdf: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    const url = await billingInvoiceService.getPdfUrl(orgId, idOf(req));
    res.redirect(302, url);
  }),

  // ---- Self-serve actions (owner only; the route refuses a Super Admin signed in as the agency) ----

  // GET /api/v2/billing/payment-methods
  paymentMethods: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    successResponse(res, await billingActionsService.listPaymentMethods(orgId));
  }),

  // POST /api/v2/billing/checkout
  checkout: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await billingActionsService.startCheckout(getScope(req), req.body as PlanChangeInput, requestOrigin(req)));
  }),

  // POST /api/v2/billing/plan/preview
  planPreview: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = getScope(req);
    successResponse(res, await billingActionsService.previewPlanChange(orgId, req.body as PlanChangeInput));
  }),

  // POST /api/v2/billing/plan
  changePlan: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await billingActionsService.changePlan(getScope(req), req.body as PlanChangeInput));
  }),

  // DELETE /api/v2/billing/plan/pending
  cancelPendingChange: asyncHandler(async (req: Request, res: Response) => {
    await billingActionsService.cancelPendingChange(getScope(req));
    successResponse(res, null);
  }),

  // POST /api/v2/billing/payment-methods/setup
  paymentMethodSetup: asyncHandler(async (req: Request, res: Response) => {
    const { type } = req.body as { type: PaymentMethodSetupType };
    successResponse(res, await billingActionsService.startPaymentMethodSetup(getScope(req), type, requestOrigin(req)));
  }),

  // POST /api/v2/billing/payment-methods/:id/default
  paymentMethodDefault: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await billingActionsService.setDefaultPaymentMethod(getScope(req), idOf(req)));
  }),

  // PATCH /api/v2/billing/details
  saveDetails: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await billingActionsService.saveDetails(getScope(req), req.body as BillingDetailsInput));
  }),

  // POST /api/v2/billing/promo
  promo: asyncHandler(async (req: Request, res: Response) => {
    const { code } = req.body as { code: string };
    successResponse(res, await billingActionsService.applyPromo(getScope(req), code));
  }),

  // POST /api/v2/billing/pause
  pause: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await billingActionsService.pause(getScope(req)));
  }),

  // POST /api/v2/billing/resume
  resume: asyncHandler(async (req: Request, res: Response) => {
    await billingActionsService.resume(getScope(req));
    successResponse(res, null);
  }),

  // POST /api/v2/billing/cancel
  cancel: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await billingActionsService.cancel(getScope(req)));
  }),

  // POST /api/v2/billing/cancel/undo
  undoCancel: asyncHandler(async (req: Request, res: Response) => {
    await billingActionsService.undoCancel(getScope(req));
    successResponse(res, null);
  }),

  // POST /api/v2/billing/invoices/:id/email
  emailInvoice: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await billingActionsService.emailInvoice(getScope(req), idOf(req)));
  }),
};
