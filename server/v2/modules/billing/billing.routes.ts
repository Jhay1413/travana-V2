import { Router } from "express";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { createRateLimiter } from "../../middlewares/rate-limit.middleware";
import { validate } from "../../middlewares/validation.middleware";
import { billingController } from "./billing.controller";
import {
  billingDetailsSchema,
  invoiceArchiveQuerySchema,
  invoiceIdParamSchema,
  invoiceListQuerySchema,
  paymentMethodIdParamSchema,
  paymentMethodSetupSchema,
  planChangeSchema,
  promoSchema,
} from "./billing.validator";
import { refuseWhileImpersonating } from "./billing-write-guard";

// Mounted at /api/v2/billing behind the normal auth chain. Owner only: every org_admin counts as the owner, and a
// Super Admin signed in as the agency carries org_admin, so they can read; every change (POST/PATCH/DELETE) below also
// goes through refuseWhileImpersonating.
const router = Router();

router.use(requireOrgRole(["org_admin"]));

// Limits are per agency (not per IP), so one agency's retries never lock another out.
const WINDOW_MS = 15 * 60 * 1000;
const perAgency = (req: { orgId?: string; ip?: string }): string | null => req.orgId || req.ip || null;
const checkoutLimiter = createRateLimiter({ max: 10, windowMs: WINDOW_MS, keyFn: perAgency, message: "Too many payment page requests. Please try again in a few minutes." });
// A preview asks Stripe for an invoice each time (the chooser fires one per plan clicked), so it is capped too.
const previewLimiter = createRateLimiter({ max: 60, windowMs: WINDOW_MS, keyFn: perAgency, message: "Too many price checks. Please try again in a few minutes." });
const promoLimiter = createRateLimiter({ max: 10, windowMs: WINDOW_MS, keyFn: perAgency, message: "Too many promo code attempts. Please try again in a few minutes." });
const emailLimiter = createRateLimiter({ max: 10, windowMs: WINDOW_MS, keyFn: perAgency, message: "Too many emails sent. Please try again in a few minutes." });

router.get("/overview", billingController.overview);
router.get("/status", billingController.status);
router.get("/usage", billingController.usage);
router.get("/plans", billingController.plans);
router.get("/payment-methods", billingController.paymentMethods);

router.get("/invoices", validate(invoiceListQuerySchema), billingController.listInvoices);
// Fixed paths first: "upcoming" and "archive" must not be read as an invoice id.
router.get("/invoices/upcoming", billingController.upcomingInvoice);
router.get("/invoices/archive", validate(invoiceArchiveQuerySchema), billingController.invoiceArchive);
router.get("/invoices/:id/pdf", validate(invoiceIdParamSchema), billingController.invoicePdf);
router.get("/invoices/:id", validate(invoiceIdParamSchema), billingController.invoiceDetail);

// ---- Changes ----
router.post("/checkout", refuseWhileImpersonating, checkoutLimiter, validate(planChangeSchema), billingController.checkout);
router.post("/plan/preview", refuseWhileImpersonating, previewLimiter, validate(planChangeSchema), billingController.planPreview);
router.post("/plan", refuseWhileImpersonating, validate(planChangeSchema), billingController.changePlan);
router.delete("/plan/pending", refuseWhileImpersonating, billingController.cancelPendingChange);

router.post("/payment-methods/setup", refuseWhileImpersonating, checkoutLimiter, validate(paymentMethodSetupSchema), billingController.paymentMethodSetup);
router.post("/payment-methods/:id/default", refuseWhileImpersonating, validate(paymentMethodIdParamSchema), billingController.paymentMethodDefault);

router.patch("/details", refuseWhileImpersonating, validate(billingDetailsSchema), billingController.saveDetails);
router.post("/promo", refuseWhileImpersonating, promoLimiter, validate(promoSchema), billingController.promo);

router.post("/pause", refuseWhileImpersonating, billingController.pause);
router.post("/resume", refuseWhileImpersonating, billingController.resume);
router.post("/cancel", refuseWhileImpersonating, billingController.cancel);
router.post("/cancel/undo", refuseWhileImpersonating, billingController.undoCancel);

router.post("/invoices/:id/email", refuseWhileImpersonating, emailLimiter, validate(invoiceIdParamSchema), billingController.emailInvoice);

export default router;
