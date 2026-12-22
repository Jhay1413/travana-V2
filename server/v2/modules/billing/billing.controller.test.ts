import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./billing.service", () => ({ billingService: { getOverview: vi.fn(), getUsage: vi.fn(), listPlans: vi.fn() } }));
vi.mock("./billing-lock.service", () => ({ billingLockService: { getStatus: vi.fn() } }));
vi.mock("./billing-invoice.service", () => ({
  billingInvoiceService: { list: vi.fn(), upcoming: vi.fn(), archive: vi.fn(), getDetail: vi.fn(), getPdfUrl: vi.fn() },
}));
vi.mock("./billing-actions.service", () => ({
  billingActionsService: {
    listPaymentMethods: vi.fn(), startCheckout: vi.fn(), previewPlanChange: vi.fn(), changePlan: vi.fn(), cancelPendingChange: vi.fn(),
    startPaymentMethodSetup: vi.fn(), setDefaultPaymentMethod: vi.fn(), saveDetails: vi.fn(), applyPromo: vi.fn(), pause: vi.fn(), resume: vi.fn(),
    cancel: vi.fn(), undoCancel: vi.fn(), emailInvoice: vi.fn(),
  },
}));

import { billingController } from "./billing.controller";
import { billingService } from "./billing.service";
import { billingActionsService } from "./billing-actions.service";
import { billingInvoiceService } from "./billing-invoice.service";
import { billingLockService } from "./billing-lock.service";

function mockRes() {
  const res = { status: vi.fn(), json: vi.fn(), redirect: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}
const req = (extra: Record<string, unknown> = {}) => ({ orgId: "o1", orgRole: "org_admin", query: {}, params: {}, ...extra }) as never;

beforeEach(() => vi.resetAllMocks());

describe("billingController", () => {
  it("overview, usage and plans read the caller's own agency and use the success envelope", async () => {
    vi.mocked(billingService.getOverview).mockResolvedValue({ status: "active" } as never);
    vi.mocked(billingService.getUsage).mockResolvedValue({ rows: [] });
    vi.mocked(billingService.listPlans).mockResolvedValue([]);
    const res = mockRes();
    await billingController.overview(req(), res as never, vi.fn());
    expect(billingService.getOverview).toHaveBeenCalledWith("o1", undefined, false);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "Success", data: { status: "active" } });
    await billingController.usage(req(), mockRes() as never, vi.fn());
    expect(billingService.getUsage).toHaveBeenCalledWith("o1");
    await billingController.plans(req(), mockRes() as never, vi.fn());
    expect(billingService.listPlans).toHaveBeenCalledWith("o1");
  });

  it("status reads the caller's own agency from the database-only lock service", async () => {
    vi.mocked(billingLockService.getStatus).mockResolvedValue({ billingMode: "stripe", status: "past_due", locked: false, pausedUntil: null });
    const res = mockRes();
    await billingController.status(req(), res as never, vi.fn());
    expect(billingLockService.getStatus).toHaveBeenCalledWith("o1");
    expect(billingService.getOverview).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "Success", data: { billingMode: "stripe", status: "past_due", locked: false, pausedUntil: null } });
  });

  it("invoice list and archive pass the year as a number, or undefined", async () => {
    vi.mocked(billingInvoiceService.list).mockResolvedValue({ year: 2026 } as never);
    vi.mocked(billingInvoiceService.archive).mockResolvedValue({ year: 2025 } as never);
    await billingController.listInvoices(req({ query: { year: "2026" } }), mockRes() as never, vi.fn());
    expect(billingInvoiceService.list).toHaveBeenCalledWith("o1", 2026);
    await billingController.listInvoices(req(), mockRes() as never, vi.fn());
    expect(billingInvoiceService.list).toHaveBeenLastCalledWith("o1", undefined);
    await billingController.invoiceArchive(req({ query: { year: "2025" } }), mockRes() as never, vi.fn());
    expect(billingInvoiceService.archive).toHaveBeenCalledWith("o1", 2025);
  });

  it("upcoming returns null data when there is nothing to preview", async () => {
    vi.mocked(billingInvoiceService.upcoming).mockResolvedValue(null);
    const res = mockRes();
    await billingController.upcomingInvoice(req(), res as never, vi.fn());
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "Success", data: null });
  });

  it("invoice detail passes the agency and the id from the URL", async () => {
    vi.mocked(billingInvoiceService.getDetail).mockResolvedValue({ id: "i1" } as never);
    await billingController.invoiceDetail(req({ params: { id: "i1" } }), mockRes() as never, vi.fn());
    expect(billingInvoiceService.getDetail).toHaveBeenCalledWith("o1", "i1");
  });

  it("the PDF is a 302 redirect to the URL the service chose", async () => {
    vi.mocked(billingInvoiceService.getPdfUrl).mockResolvedValue("https://pay.stripe.com/inv.pdf");
    const res = mockRes();
    await billingController.invoicePdf(req({ params: { id: "i1" } }), res as never, vi.fn());
    expect(billingInvoiceService.getPdfUrl).toHaveBeenCalledWith("o1", "i1");
    expect(res.redirect).toHaveBeenCalledWith(302, "https://pay.stripe.com/inv.pdf");
  });

  it("a service error goes to next (the error middleware), not to the response", async () => {
    const boom = new Error("not found");
    vi.mocked(billingInvoiceService.getPdfUrl).mockRejectedValue(boom);
    const res = mockRes();
    const next = vi.fn();
    billingController.invoicePdf(req({ params: { id: "i1" } }), res as never, next);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(next).toHaveBeenCalledWith(boom);
    expect(res.redirect).not.toHaveBeenCalled();
  });

  it("the overview tells the page it is view only when a Super Admin is signed in as the agency", async () => {
    vi.mocked(billingService.getOverview).mockResolvedValue({ viewOnly: true } as never);
    await billingController.overview(req({ impersonating: true }), mockRes() as never, vi.fn());
    expect(billingService.getOverview).toHaveBeenCalledWith("o1", undefined, true);
  });
});

describe("billingController: self-serve actions", () => {
  const ORIGIN = "https://app.travana.test";
  const actionReq = (extra: Record<string, unknown> = {}) =>
    req({ user: { authType: "password", userId: "u1" }, get: (h: string) => (h === "origin" ? ORIGIN : undefined), protocol: "https", body: {}, ...extra });
  const actor = { orgId: "o1", userId: "u1" };
  const envelope = (data: unknown) => ({ success: true, message: "Success", data });

  it("checkout passes the agency, the chosen plan and the browser's origin, and returns the url", async () => {
    vi.mocked(billingActionsService.startCheckout).mockResolvedValue({ url: "https://stripe.test/cs" });
    const res = mockRes();
    await billingController.checkout(actionReq({ body: { planCode: "growth", interval: "year" } }), res as never, vi.fn());
    expect(billingActionsService.startCheckout).toHaveBeenCalledWith(expect.objectContaining(actor), { planCode: "growth", interval: "year" }, ORIGIN);
    expect(res.json).toHaveBeenCalledWith(envelope({ url: "https://stripe.test/cs" }));
  });

  it("plan preview and change use the plan body; the preview takes only the agency id", async () => {
    vi.mocked(billingActionsService.previewPlanChange).mockResolvedValue({ blocked: false } as never);
    vi.mocked(billingActionsService.changePlan).mockResolvedValue({ timing: "immediate" } as never);
    await billingController.planPreview(actionReq({ body: { planCode: "growth", interval: "month" } }), mockRes() as never, vi.fn());
    expect(billingActionsService.previewPlanChange).toHaveBeenCalledWith("o1", { planCode: "growth", interval: "month" });
    const res = mockRes();
    await billingController.changePlan(actionReq({ body: { planCode: "growth", interval: "month" } }), res as never, vi.fn());
    expect(billingActionsService.changePlan).toHaveBeenCalledWith(expect.objectContaining(actor), { planCode: "growth", interval: "month" });
    expect(res.json).toHaveBeenCalledWith(envelope({ timing: "immediate" }));
  });

  it("actions with nothing to return answer with null data", async () => {
    const cases: [keyof typeof billingController, keyof typeof billingActionsService][] = [
      ["cancelPendingChange", "cancelPendingChange"],
      ["resume", "resume"],
      ["undoCancel", "undoCancel"],
    ];
    for (const [handler, method] of cases) {
      vi.mocked(billingActionsService[method] as never as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
      const res = mockRes();
      await billingController[handler](actionReq(), res as never, vi.fn());
      expect(billingActionsService[method], method).toHaveBeenCalledWith(expect.objectContaining(actor));
      expect(res.json, handler).toHaveBeenCalledWith(envelope(null));
    }
  });

  it("payment method setup, default, details, promo, pause, cancel and invoice email pass the right inputs", async () => {
    vi.mocked(billingActionsService.startPaymentMethodSetup).mockResolvedValue({ url: "u" });
    await billingController.paymentMethodSetup(actionReq({ body: { type: "bacs_debit" } }), mockRes() as never, vi.fn());
    expect(billingActionsService.startPaymentMethodSetup).toHaveBeenCalledWith(expect.objectContaining(actor), "bacs_debit", ORIGIN);

    vi.mocked(billingActionsService.setDefaultPaymentMethod).mockResolvedValue({ label: "Visa" });
    await billingController.paymentMethodDefault(actionReq({ params: { id: "pm_1" } }), mockRes() as never, vi.fn());
    expect(billingActionsService.setDefaultPaymentMethod).toHaveBeenCalledWith(expect.objectContaining(actor), "pm_1");

    const details = { companyName: "Tina Ltd" };
    vi.mocked(billingActionsService.saveDetails).mockResolvedValue({} as never);
    await billingController.saveDetails(actionReq({ body: details }), mockRes() as never, vi.fn());
    expect(billingActionsService.saveDetails).toHaveBeenCalledWith(expect.objectContaining(actor), details);

    vi.mocked(billingActionsService.applyPromo).mockResolvedValue({ description: "10% off" });
    const promoRes = mockRes();
    await billingController.promo(actionReq({ body: { code: "SAVE10" } }), promoRes as never, vi.fn());
    expect(billingActionsService.applyPromo).toHaveBeenCalledWith(expect.objectContaining(actor), "SAVE10");
    expect(promoRes.json).toHaveBeenCalledWith(envelope({ description: "10% off" }));

    vi.mocked(billingActionsService.pause).mockResolvedValue({ resumesAt: "2027-01-18T00:00:00.000Z" });
    await billingController.pause(actionReq(), mockRes() as never, vi.fn());
    expect(billingActionsService.pause).toHaveBeenCalledWith(expect.objectContaining(actor));

    vi.mocked(billingActionsService.cancel).mockResolvedValue({ endsAt: null });
    await billingController.cancel(actionReq(), mockRes() as never, vi.fn());
    expect(billingActionsService.cancel).toHaveBeenCalledWith(expect.objectContaining(actor));

    vi.mocked(billingActionsService.emailInvoice).mockResolvedValue({ sentTo: ["a@x.test"] });
    await billingController.emailInvoice(actionReq({ params: { id: "inv-1" } }), mockRes() as never, vi.fn());
    expect(billingActionsService.emailInvoice).toHaveBeenCalledWith(expect.objectContaining(actor), "inv-1");
  });

  it("payment methods are listed for the caller's own agency", async () => {
    vi.mocked(billingActionsService.listPaymentMethods).mockResolvedValue([]);
    await billingController.paymentMethods(actionReq(), mockRes() as never, vi.fn());
    expect(billingActionsService.listPaymentMethods).toHaveBeenCalledWith("o1");
  });

  it("an action error goes to next (the error middleware) with its status intact", async () => {
    const refusal = Object.assign(new Error("managed"), { statusCode: 409, code: "BILLING_MANAGED_BY_TRAVANA" });
    vi.mocked(billingActionsService.changePlan).mockRejectedValue(refusal);
    const res = mockRes();
    const next = vi.fn();
    billingController.changePlan(actionReq({ body: { planCode: "growth", interval: "month" } }), res as never, next);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(next).toHaveBeenCalledWith(refusal);
    expect(res.json).not.toHaveBeenCalled();
  });
});
