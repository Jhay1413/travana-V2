import type { BillingInvoiceRow, OrgBillingAccount } from "@shared/schema";
import type {
  BillingInvoiceArchive,
  BillingInvoiceDetail,
  BillingInvoiceLine,
  BillingInvoiceList,
  BillingInvoiceListItem,
  BillingInvoiceStatus,
  BillingUpcomingInvoice,
} from "@shared/billing/billing-view.contract";
import { AppError } from "../../utils/error-handler";
import { billingRepository } from "./billing.repository";
import { billingInvoiceRepository } from "./billing-invoice.repository";
import { hasLiveSubscription } from "./billing-sync.service";
import { getBillingGateway } from "./stripe/billing-gateway";
import type { GatewayInvoiceLine } from "./stripe/billing-gateway";

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** Our own endpoint that opens an invoice's PDF; the client never sees Stripe's URL. */
export function invoicePdfPath(id: string): string {
  return `/api/v2/billing/invoices/${id}/pdf`;
}

export function toInvoiceListItem(row: BillingInvoiceRow): BillingInvoiceListItem {
  return {
    id: row.id,
    number: row.number,
    status: row.status as BillingInvoiceStatus,
    periodStart: iso(row.periodStart),
    periodEnd: iso(row.periodEnd),
    issuedAt: iso(row.issuedAt),
    paidAt: iso(row.paidAt),
    totalCents: row.totalCents,
    currency: row.currency,
    paidLate: row.status === "paid" && row.attemptCount > 1,
  };
}

export function toInvoiceLines(lines: GatewayInvoiceLine[] | undefined, fallbackAmountCents: number): BillingInvoiceLine[] {
  if (!lines || lines.length === 0) {
    return [{ description: "Travana subscription", quantity: 1, unitAmountCents: fallbackAmountCents, amountCents: fallbackAmountCents }];
  }
  return lines.map((l) => {
    const quantity = l.quantity > 0 ? l.quantity : 1;
    return { description: l.description, quantity, unitAmountCents: Math.round(l.amountCents / quantity), amountCents: l.amountCents };
  });
}

async function requireOwnInvoice(orgId: string, id: string): Promise<BillingInvoiceRow> {
  // The ownership check for every id that comes from the client: only this agency's own rows can match.
  const row = await billingInvoiceRepository.findByOrgAndId(orgId, id);
  if (!row) throw new AppError("Invoice not found", 404);
  return row;
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

export const billingInvoiceService = {
  /** One calendar year of the agency's invoices from the local mirror (no Stripe call). */
  async list(orgId: string, year: number | undefined, now: Date = new Date()): Promise<BillingInvoiceList> {
    const currentYear = now.getUTCFullYear();
    const chosen = year ?? currentYear;
    const [rows, issuedYears] = await Promise.all([billingInvoiceRepository.listByOrgAndYear(orgId, chosen), billingInvoiceRepository.listIssuedYears(orgId)]);
    const years = Array.from(new Set([currentYear, ...issuedYears])).sort((a, b) => b - a);
    const visible = rows.filter((r) => r.status !== "draft");
    return {
      year: chosen,
      years,
      invoices: visible.map(toInvoiceListItem),
      totalCents: visible.filter((r) => r.status !== "void").reduce((sum, r) => sum + r.totalCents, 0),
    };
  },

  /**
   * What the next renewal invoice will be, from Stripe's preview. null for an agency that Travana manages (or without a
   * live subscription); 503 BILLING_NOT_CONFIGURED for a Stripe agency on a server without a Stripe key.
   */
  async upcoming(orgId: string): Promise<BillingUpcomingInvoice | null> {
    const account: OrgBillingAccount = await billingRepository.getOrCreate(orgId);
    if (account.billingMode !== "stripe") return null;
    const gateway = await getBillingGateway();
    if (!account.stripeCustomerId || !account.stripeSubscriptionId || !hasLiveSubscription(account)) return null;
    // The next invoice as Stripe will raise it: the subscription's real price, discounts and credit, no simulated change.
    const preview = await gateway.previewRenewal({ customerId: account.stripeCustomerId, subscriptionId: account.stripeSubscriptionId });
    return {
      currency: preview.currency,
      subtotalCents: preview.subtotalCents,
      taxCents: preview.taxCents,
      totalCents: preview.totalCents,
      amountDueCents: preview.amountDueCents,
      creditCents: Math.max(0, preview.totalCents - preview.amountDueCents),
      issuedAt: iso(account.currentPeriodEnd),
      lines: preview.lines.map((l) => ({ description: l.description, quantity: 1, unitAmountCents: l.amountCents, amountCents: l.amountCents })),
    };
  },

  /** One invoice: the mirror row (ownership checked first) plus its lines read live from Stripe. */
  async getDetail(orgId: string, id: string): Promise<BillingInvoiceDetail> {
    const row = await requireOwnInvoice(orgId, id);
    const gateway = await getBillingGateway();
    const account = await billingRepository.findByOrgId(orgId);
    const live = await gateway.getInvoice(row.stripeInvoiceId);
    // Belt and braces: the invoice must still belong to this agency's Stripe customer.
    if (!account?.stripeCustomerId || live.customerId !== account.stripeCustomerId) throw new AppError("Invoice not found", 404);
    return {
      ...toInvoiceListItem(row),
      subtotalCents: row.subtotalCents,
      taxCents: row.taxCents,
      amountPaidCents: row.amountPaidCents,
      lines: toInvoiceLines(live.lines, row.subtotalCents),
      hostedInvoiceUrl: row.status === "open" ? (live.hostedInvoiceUrl ?? row.hostedInvoiceUrl) : null,
      pdfPath: invoicePdfPath(row.id),
    };
  },

  /**
   * Where to send the browser for an invoice's PDF. The stored (mirror) URL is used first, so a PDF opens even while
   * Stripe's API is down; only when it is missing is Stripe asked. The agency is sent to Stripe's hosted PDF (a redirect,
   * not a proxy), so Travana never streams or stores invoice files.
   */
  async getPdfUrl(orgId: string, id: string): Promise<string> {
    const row = await requireOwnInvoice(orgId, id);
    let url = row.invoicePdfUrl;
    if (!url) {
      const gateway = await getBillingGateway();
      url = (await gateway.getInvoice(row.stripeInvoiceId)).invoicePdfUrl;
    }
    if (!url || !isHttpUrl(url)) throw new AppError("The PDF for this invoice is not ready yet", 404);
    return url;
  },

  /**
   * "Download all": the year's invoices that have a PDF, as our own PDF paths. There is no zip library in the project,
   * so the page downloads them one by one instead of the server building an archive.
   */
  async archive(orgId: string, year: number | undefined, now: Date = new Date()): Promise<BillingInvoiceArchive> {
    const chosen = year ?? now.getUTCFullYear();
    const rows = await billingInvoiceRepository.listByOrgAndYear(orgId, chosen);
    return {
      year: chosen,
      invoices: rows.filter((r) => r.status !== "draft" && r.status !== "void" && r.invoicePdfUrl).map((r) => ({ id: r.id, number: r.number, pdfPath: invoicePdfPath(r.id) })),
    };
  },
};
