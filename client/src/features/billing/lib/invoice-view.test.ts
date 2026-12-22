import { describe, it, expect } from "vitest";
import { buildInvoiceView, buildUpcomingView } from "./invoice-view";
import type { BillingInvoiceDetail, BillingUpcomingInvoice } from "../types";

const detail = (over: Partial<BillingInvoiceDetail> = {}): BillingInvoiceDetail => ({
  id: "i1", number: "INV-1", status: "paid", periodStart: "2026-11-01T12:00:00Z", periodEnd: "2026-11-30T12:00:00Z", issuedAt: "2026-12-01T12:00:00Z",
  paidAt: "2026-12-01T12:05:00Z", totalCents: 11880, currency: "gbp", paidLate: false, subtotalCents: 9900, taxCents: 1980, amountPaidCents: 11880,
  lines: [{ description: "Travana Growth plan", quantity: 1, unitAmountCents: 9900, amountCents: 9900 }], hostedInvoiceUrl: "https://pay.example/h", pdfPath: "/api/v2/billing/invoices/i1/pdf", ...over,
});

describe("buildInvoiceView", () => {
  it("a paid invoice: PAID stamp, paid-on line, formatted lines and sums, our own PDF path, no pay link", () => {
    const v = buildInvoiceView(detail());
    expect(v).toMatchObject({ title: "Invoice INV-1", docType: "Invoice", number: "INV-1", issued: "1 Dec 2026", dueLine: "Paid on 1 Dec 2026", period: "1 to 30 Nov 2026", stamp: "PAID", payUrl: null, pdfPath: "/api/v2/billing/invoices/i1/pdf" });
    expect(v.lines).toEqual([{ description: "Travana Growth plan", quantity: "1", price: "£99.00", amount: "£99.00" }]);
    expect(v.sums).toEqual([
      { label: "Subtotal", value: "£99.00", total: false },
      { label: "VAT at 20%", value: "£19.80", total: false },
      { label: "Total", value: "£118.80", total: true },
    ]);
    expect(v.payLine).toBe("Paid in full. Thank you.");
  });

  it("a late payment says so", () => {
    expect(buildInvoiceView(detail({ paidLate: true })).payLine).toContain("retry");
  });

  it("an open invoice: DUE stamp and the pay link", () => {
    const v = buildInvoiceView(detail({ status: "open", paidAt: null }));
    expect(v).toMatchObject({ stamp: "DUE", dueLine: "Due now", payUrl: "https://pay.example/h" });
  });

  it("void and uncollectible invoices", () => {
    expect(buildInvoiceView(detail({ status: "void" })).stamp).toBe("VOID");
    expect(buildInvoiceView(detail({ status: "uncollectible" })).stamp).toBe("DUE");
  });
});

describe("buildUpcomingView", () => {
  const up: BillingUpcomingInvoice = { currency: "gbp", subtotalCents: 9900, taxCents: 1980, totalCents: 11880, amountDueCents: 9380, creditCents: 2500, issuedAt: "2027-01-01T12:00:00Z", lines: [{ description: "Plan", quantity: 1, unitAmountCents: 9900, amountCents: 9900 }] };

  it("is an estimate with no PDF, showing the credit and the amount actually due as the total", () => {
    const v = buildUpcomingView(up);
    expect(v).toMatchObject({ docType: "Estimate", stamp: "ESTIMATE", pdfPath: null, payUrl: null, issued: "will be 1 Jan 2027" });
    expect(v.sums.map((s) => [s.label, s.value])).toEqual([["Subtotal", "£99.00"], ["VAT at 20%", "£19.80"], ["Includes credit", "−£25.00"], ["Total", "£93.80"]]);
  });

  it("leaves the credit row out when there is none", () => {
    expect(buildUpcomingView({ ...up, creditCents: 0, amountDueCents: 11880 }).sums.map((s) => s.label)).toEqual(["Subtotal", "VAT at 20%", "Total"]);
  });
});
