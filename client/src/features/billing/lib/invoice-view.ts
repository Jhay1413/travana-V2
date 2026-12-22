import type { BillingInvoiceDetail, BillingInvoiceLine, BillingUpcomingInvoice } from "../types";
import { formatDay, formatGbp, formatPeriod } from "./billing-format";

export type StampKind = "PAID" | "DUE" | "ESTIMATE" | "VOID";

export interface InvoiceSum {
  label: string;
  value: string;
  total: boolean;
}

/** Everything the invoice pop-up prints, already formatted. */
export interface InvoiceView {
  title: string;
  docType: "Invoice" | "Estimate";
  number: string;
  issued: string;
  dueLine: string;
  period: string;
  lines: { description: string; quantity: string; price: string; amount: string }[];
  sums: InvoiceSum[];
  stamp: StampKind | null;
  payLine: string;
  /** Our PDF endpoint; null for an estimate. */
  pdfPath: string | null;
  /** Stripe's pay page, only while the invoice is open. */
  payUrl: string | null;
}

function lines(src: BillingInvoiceLine[]): InvoiceView["lines"] {
  return src.map((l) => ({ description: l.description, quantity: String(l.quantity), price: formatGbp(l.unitAmountCents), amount: formatGbp(l.amountCents) }));
}

export function buildInvoiceView(inv: BillingInvoiceDetail): InvoiceView {
  const paid = inv.status === "paid";
  const stamp: StampKind | null = paid ? "PAID" : inv.status === "void" ? "VOID" : inv.status === "draft" ? null : "DUE";
  let dueLine = "Due now";
  if (paid) dueLine = inv.paidAt ? `Paid on ${formatDay(inv.paidAt)}` : "Paid";
  else if (inv.status === "void") dueLine = "Cancelled";
  let payLine = "Payment is due. Use Pay now to settle it on the payment provider’s secure page.";
  if (paid) payLine = inv.paidLate ? "The first payment failed and this invoice was paid on a retry. Thank you." : "Paid in full. Thank you.";
  else if (inv.status === "void") payLine = "This invoice was cancelled. Nothing is owed.";
  return {
    title: `Invoice ${inv.number ?? ""}`.trim(),
    docType: "Invoice",
    number: inv.number ?? "-",
    issued: formatDay(inv.issuedAt),
    dueLine,
    period: formatPeriod(inv.periodStart, inv.periodEnd),
    lines: lines(inv.lines),
    sums: [
      { label: "Subtotal", value: formatGbp(inv.subtotalCents), total: false },
      { label: "VAT at 20%", value: formatGbp(inv.taxCents), total: false },
      { label: "Total", value: formatGbp(inv.totalCents), total: true },
    ],
    stamp,
    payLine,
    pdfPath: inv.pdfPath,
    payUrl: inv.status === "open" ? inv.hostedInvoiceUrl : null,
  };
}

export function buildUpcomingView(up: BillingUpcomingInvoice): InvoiceView {
  const sums: InvoiceSum[] = [{ label: "Subtotal", value: formatGbp(up.subtotalCents), total: false }];
  sums.push({ label: "VAT at 20%", value: formatGbp(up.taxCents), total: false });
  if (up.creditCents > 0) sums.push({ label: "Includes credit", value: `−${formatGbp(up.creditCents)}`, total: false });
  sums.push({ label: "Total", value: formatGbp(up.amountDueCents), total: true });
  return {
    title: "Next invoice, estimate",
    docType: "Estimate",
    number: "Draft",
    issued: up.issuedAt ? `will be ${formatDay(up.issuedAt)}` : "at renewal",
    dueLine: "Taken automatically",
    period: "",
    lines: lines(up.lines),
    sums,
    stamp: "ESTIMATE",
    payLine: "This is an estimate. The final amount can change before it is issued.",
    pdfPath: null,
    payUrl: null,
  };
}
