import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./billing.repository", () => ({ billingRepository: { getOrCreate: vi.fn(), findByOrgId: vi.fn() } }));
vi.mock("./billing-invoice.repository", () => ({
  billingInvoiceRepository: { listByOrgAndYear: vi.fn(), listIssuedYears: vi.fn(), findByOrgAndId: vi.fn() },
}));
vi.mock("../plan/plan.service", () => ({ planService: { getOrgPlan: vi.fn() } }));
vi.mock("./billing-sync.service", () => ({
  hasLiveSubscription: (a: { status: string; stripeSubscriptionId: string | null }) => a.stripeSubscriptionId !== null && a.status !== "canceled" && a.status !== "none",
}));
vi.mock("./stripe/billing-gateway", () => ({ getBillingGateway: vi.fn() }));

import { AppError } from "../../utils/error-handler";
import { planService } from "../plan/plan.service";
import { billingRepository } from "./billing.repository";
import { billingInvoiceRepository } from "./billing-invoice.repository";
import { getBillingGateway } from "./stripe/billing-gateway";
import { billingInvoiceService, invoicePdfPath, toInvoiceLines } from "./billing-invoice.service";

const NOW = new Date("2026-12-18T10:00:00Z");
const ID = "3f2b8a9e-6c1d-4f7a-9b2e-1a2b3c4d5e6f";

function row(over: Record<string, unknown> = {}) {
  return {
    id: ID, orgId: "o1", stripeInvoiceId: "in_1", number: "INV-1", status: "paid", periodStart: new Date("2026-11-01T00:00:00Z"), periodEnd: new Date("2026-12-01T00:00:00Z"),
    issuedAt: new Date("2026-12-01T00:00:00Z"), paidAt: new Date("2026-12-01T00:05:00Z"), subtotalCents: 9900, taxCents: 1980, totalCents: 11880, amountPaidCents: 11880,
    currency: "gbp", hostedInvoiceUrl: "https://pay.stripe.com/h", invoicePdfUrl: "https://pay.stripe.com/in_1.pdf", attemptCount: 1, ...over,
  };
}

const gateway = { getInvoice: vi.fn(), previewInvoice: vi.fn(), previewRenewal: vi.fn() };
const stripeAccount = { orgId: "o1", billingMode: "stripe", status: "active", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", interval: "month", currentPeriodEnd: new Date("2027-01-01T00:00:00Z") };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getBillingGateway).mockResolvedValue(gateway as never);
  vi.mocked(billingRepository.getOrCreate).mockResolvedValue(stripeAccount as never);
  vi.mocked(billingRepository.findByOrgId).mockResolvedValue(stripeAccount as never);
});

describe("toInvoiceLines", () => {
  it("falls back to one subscription line when Stripe returned no lines", () => {
    expect(toInvoiceLines(undefined, 9900)).toEqual([{ description: "Travana subscription", quantity: 1, unitAmountCents: 9900, amountCents: 9900 }]);
    expect(toInvoiceLines([], 500)).toHaveLength(1);
  });

  it("derives the unit price from amount and quantity, and treats a zero quantity as one", () => {
    expect(toInvoiceLines([{ description: "Extra users", quantity: 3, amountCents: 4500 }, { description: "Plan", quantity: 0, amountCents: 9900 }], 0)).toEqual([
      { description: "Extra users", quantity: 3, unitAmountCents: 1500, amountCents: 4500 },
      { description: "Plan", quantity: 1, unitAmountCents: 9900, amountCents: 9900 },
    ]);
  });
});

describe("billingInvoiceService.list", () => {
  it("defaults to the current year, hides drafts, leaves void out of the total and flags a late payment", async () => {
    vi.mocked(billingInvoiceRepository.listByOrgAndYear).mockResolvedValue([
      row({ id: "a", totalCents: 1000, attemptCount: 2 }), row({ id: "b", status: "void", totalCents: 5000 }), row({ id: "c", status: "draft", totalCents: 7000 }), row({ id: "d", status: "open", totalCents: 2000 }),
    ] as never);
    vi.mocked(billingInvoiceRepository.listIssuedYears).mockResolvedValue([2025]);
    const out = await billingInvoiceService.list("o1", undefined, NOW);
    expect(billingInvoiceRepository.listByOrgAndYear).toHaveBeenCalledWith("o1", 2026);
    expect(out.year).toBe(2026);
    expect(out.years).toEqual([2026, 2025]);
    expect(out.invoices.map((i) => i.id)).toEqual(["a", "b", "d"]);
    expect(out.invoices[0]).toMatchObject({ paidLate: true, status: "paid" });
    expect(out.invoices[2]).toMatchObject({ paidLate: false, status: "open" });
    expect(out.totalCents).toBe(3000);
  });

  it("uses the asked year, never repeats the current year in the toggle, and never calls Stripe", async () => {
    vi.mocked(billingInvoiceRepository.listByOrgAndYear).mockResolvedValue([]);
    vi.mocked(billingInvoiceRepository.listIssuedYears).mockResolvedValue([2026, 2025, 2025]);
    const out = await billingInvoiceService.list("o1", 2025, NOW);
    expect(billingInvoiceRepository.listByOrgAndYear).toHaveBeenCalledWith("o1", 2025);
    expect(out.years).toEqual([2026, 2025]);
    expect(getBillingGateway).not.toHaveBeenCalled();
  });
});

describe("billingInvoiceService.getDetail", () => {
  it("IDOR: another agency's invoice id is a 404 and Stripe is never asked", async () => {
    vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue(null);
    await expect(billingInvoiceService.getDetail("o1", "someone-elses-id")).rejects.toMatchObject({ statusCode: 404 });
    expect(billingInvoiceRepository.findByOrgAndId).toHaveBeenCalledWith("o1", "someone-elses-id");
    expect(gateway.getInvoice).not.toHaveBeenCalled();
  });

  it("returns the mirror totals with the live lines and our own PDF path (never Stripe's URL)", async () => {
    vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue(row() as never);
    gateway.getInvoice.mockResolvedValue({ customerId: "cus_1", lines: [{ description: "Travana Growth plan", quantity: 1, amountCents: 9900 }], hostedInvoiceUrl: "https://pay.stripe.com/h" });
    const d = await billingInvoiceService.getDetail("o1", ID);
    expect(gateway.getInvoice).toHaveBeenCalledWith("in_1");
    expect(d).toMatchObject({ id: ID, number: "INV-1", subtotalCents: 9900, taxCents: 1980, totalCents: 11880, hostedInvoiceUrl: null, pdfPath: `/api/v2/billing/invoices/${ID}/pdf` });
    expect(d.lines).toEqual([{ description: "Travana Growth plan", quantity: 1, unitAmountCents: 9900, amountCents: 9900 }]);
    expect(JSON.stringify(d)).not.toContain("in_1.pdf");
  });

  it("offers the hosted pay page only while the invoice is open", async () => {
    vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue(row({ status: "open" }) as never);
    gateway.getInvoice.mockResolvedValue({ customerId: "cus_1", lines: [], hostedInvoiceUrl: "https://pay.stripe.com/live" });
    expect((await billingInvoiceService.getDetail("o1", ID)).hostedInvoiceUrl).toBe("https://pay.stripe.com/live");
  });

  it("404 when Stripe says the invoice belongs to a different customer", async () => {
    vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue(row() as never);
    gateway.getInvoice.mockResolvedValue({ customerId: "cus_other", lines: [] });
    await expect(billingInvoiceService.getDetail("o1", ID)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("503 BILLING_NOT_CONFIGURED passes through when there is no Stripe key", async () => {
    vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue(row() as never);
    vi.mocked(getBillingGateway).mockRejectedValue(new AppError("no", 503, true, "BILLING_NOT_CONFIGURED"));
    await expect(billingInvoiceService.getDetail("o1", ID)).rejects.toMatchObject({ statusCode: 503, code: "BILLING_NOT_CONFIGURED" });
  });
});

describe("billingInvoiceService.getPdfUrl", () => {
  it("IDOR: another agency's invoice id is a 404", async () => {
    vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue(null);
    await expect(billingInvoiceService.getPdfUrl("o1", ID)).rejects.toMatchObject({ statusCode: 404 });
    expect(gateway.getInvoice).not.toHaveBeenCalled();
  });

  it("uses the stored URL without calling Stripe", async () => {
    vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue(row() as never);
    expect(await billingInvoiceService.getPdfUrl("o1", ID)).toBe("https://pay.stripe.com/in_1.pdf");
    expect(getBillingGateway).not.toHaveBeenCalled();
  });

  it("asks Stripe only when no URL is stored, and 404s when there is still none", async () => {
    vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue(row({ invoicePdfUrl: null }) as never);
    gateway.getInvoice.mockResolvedValueOnce({ invoicePdfUrl: "https://pay.stripe.com/fresh.pdf" });
    expect(await billingInvoiceService.getPdfUrl("o1", ID)).toBe("https://pay.stripe.com/fresh.pdf");
    gateway.getInvoice.mockResolvedValueOnce({ invoicePdfUrl: null });
    await expect(billingInvoiceService.getPdfUrl("o1", ID)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("refuses a stored value that is not an http(s) URL (no javascript: or file: redirects)", async () => {
    for (const bad of ["javascript:alert(1)", "file:///etc/passwd", "not a url"]) {
      vi.mocked(billingInvoiceRepository.findByOrgAndId).mockResolvedValue(row({ invoicePdfUrl: bad }) as never);
      await expect(billingInvoiceService.getPdfUrl("o1", ID), bad).rejects.toMatchObject({ statusCode: 404 });
    }
  });
});

describe("billingInvoiceService.upcoming", () => {
  it("null for a manual-mode agency, without touching Stripe", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue({ ...stripeAccount, billingMode: "manual" } as never);
    expect(await billingInvoiceService.upcoming("o1")).toBeNull();
    expect(getBillingGateway).not.toHaveBeenCalled();
  });

  it("503 for a Stripe-mode agency on a server without a Stripe key", async () => {
    vi.mocked(getBillingGateway).mockRejectedValue(new AppError("no", 503, true, "BILLING_NOT_CONFIGURED"));
    await expect(billingInvoiceService.upcoming("o1")).rejects.toMatchObject({ statusCode: 503, code: "BILLING_NOT_CONFIGURED" });
  });

  it("null without a live subscription", async () => {
    vi.mocked(billingRepository.getOrCreate).mockResolvedValue({ ...stripeAccount, status: "canceled" } as never);
    expect(await billingInvoiceService.upcoming("o1")).toBeNull();
    expect(gateway.previewRenewal).not.toHaveBeenCalled();
  });

  it("maps Stripe's renewal preview (no simulated change), with the credit that comes off it", async () => {
    gateway.previewRenewal.mockResolvedValue({ currency: "gbp", subtotalCents: 9900, totalExcludingTaxCents: 9900, taxCents: 1980, totalCents: 11880, amountDueCents: 9380, lines: [{ description: "Travana plan", amountCents: 9900 }] });
    const out = await billingInvoiceService.upcoming("o1");
    // The invoice Stripe will really raise: its own price, discounts and credit. Never a catalogue price, never a switch.
    expect(gateway.previewRenewal).toHaveBeenCalledWith({ customerId: "cus_1", subscriptionId: "sub_1" });
    expect(gateway.previewInvoice).not.toHaveBeenCalled();
    expect(out).toMatchObject({ totalCents: 11880, amountDueCents: 9380, creditCents: 2500, issuedAt: "2027-01-01T00:00:00.000Z" });
    expect(out!.lines).toEqual([{ description: "Travana plan", quantity: 1, unitAmountCents: 9900, amountCents: 9900 }]);
  });

  it("does not depend on the plan catalogue (a grandfathered price has no catalogue entry)", async () => {
    gateway.previewRenewal.mockResolvedValue({ currency: "gbp", subtotalCents: 1, totalExcludingTaxCents: 1, taxCents: 0, totalCents: 1, amountDueCents: 1, lines: [] });
    await billingInvoiceService.upcoming("o1");
    expect(planService.getOrgPlan).not.toHaveBeenCalled();
  });
});

describe("billingInvoiceService.archive", () => {
  it("lists the year's invoices that have a PDF as our own paths, skipping drafts, void and PDF-less ones", async () => {
    vi.mocked(billingInvoiceRepository.listByOrgAndYear).mockResolvedValue([
      row({ id: "a", number: "INV-A" }), row({ id: "b", status: "void" }), row({ id: "c", status: "draft" }), row({ id: "d", invoicePdfUrl: null }),
    ] as never);
    const out = await billingInvoiceService.archive("o1", undefined, NOW);
    expect(billingInvoiceRepository.listByOrgAndYear).toHaveBeenCalledWith("o1", 2026);
    expect(out).toEqual({ year: 2026, invoices: [{ id: "a", number: "INV-A", pdfPath: invoicePdfPath("a") }] });
  });
});
