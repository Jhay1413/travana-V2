import { useState } from "react";
import { BILLING_ENDPOINTS } from "@/api/endpoints";
import { cn } from "@/lib/utils";
import { requestErrorMessage } from "@/lib/request-error";
import { billingApi } from "../api/billing.api";
import { useBillingInvoices } from "../api/use-billing-queries";
import { PILL_CLASSES, formatDay, formatGbp, formatPeriod, invoiceStatusPill } from "../lib/billing-format";
import { InvoiceChart } from "./invoice-chart";

interface InvoicesCardProps {
  onView: (invoiceId: string) => void;
  onMessage: (text: string) => void;
}

/** Opens each PDF in turn (the server redirects to Stripe's file); a short gap keeps the browser from blocking them. */
async function openAll(paths: string[]): Promise<void> {
  for (const [i, path] of paths.entries()) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, 400));
    window.open(path, "_blank", "noopener,noreferrer");
  }
}

/** Invoices: year switch, monthly bar chart and the table, from the local mirror of Stripe's invoices. */
export function InvoicesCard({ onView, onMessage }: InvoicesCardProps) {
  const [year, setYear] = useState<number | null>(null);
  const { data, isLoading, isError } = useBillingInvoices(year);
  const [downloading, setDownloading] = useState(false);

  const shownYear = data?.year ?? year ?? new Date().getFullYear();
  const invoices = data?.invoices ?? [];

  const downloadAll = async () => {
    setDownloading(true);
    try {
      const archive = await billingApi.invoiceArchive(shownYear);
      if (archive.invoices.length === 0) {
        onMessage(`There are no invoices to download for ${shownYear}.`);
        return;
      }
      onMessage(`Opening ${archive.invoices.length} invoice${archive.invoices.length === 1 ? "" : "s"} for ${shownYear}, one at a time.`);
      await openAll(archive.invoices.map((i) => i.pdfPath));
    } catch (err) {
      onMessage(requestErrorMessage(err, "We couldn’t get your invoices. Please try again."));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <section aria-labelledby="billing-invoices-heading" data-testid="card-billing-invoices" className="min-w-0 flex-[1.7_1_640px] rounded-[20px] border border-[#E3E8EF] bg-white p-[22px]">
      <div className="flex flex-wrap items-end justify-between gap-2.5">
        <div>
          <h2 id="billing-invoices-heading" className="m-0 text-[18px] font-semibold">Invoices</h2>
          <p className="mb-0 mt-0.5 text-[13px] text-[#4B5563]" data-testid="text-billing-invoices-sub">
            {isLoading
              ? "Loading…"
              : `${invoices.length} invoice${invoices.length === 1 ? "" : "s"} in ${shownYear} · ${formatGbp(data?.totalCents ?? 0)} in total, including VAT`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Year" className="flex gap-1 rounded-[12px] bg-[#F1F4F8] p-1">
            {(data?.years ?? [shownYear]).map((y) => {
              const on = y === shownYear;
              return (
                <button
                  key={y}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setYear(y)}
                  data-testid={`button-billing-year-${y}`}
                  className={cn("min-h-[36px] rounded-[10px] border-0 px-3 text-[13px] font-semibold", on ? "bg-white text-[#1F2D44] shadow-[0_1px_3px_rgba(15,27,46,.15)]" : "bg-transparent text-[#4B5563]")}
                >
                  {y}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={downloadAll}
            disabled={downloading}
            data-testid="button-billing-download-all"
            className="min-h-[40px] rounded-[10px] border border-[#CBD5E1] bg-white px-[14px] text-[13px] font-semibold disabled:opacity-60"
          >
            Download all
          </button>
        </div>
      </div>

      <InvoiceChart invoices={invoices} year={shownYear} />

      <div className="mt-2.5 overflow-x-auto">
        <div role="table" aria-label="Invoices" className="min-w-[640px]">
          <div role="row" className="grid gap-2.5 px-1 py-1.5 text-[12px] text-[#4B5563]" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1.1fr) minmax(0,1fr) 100px 110px 190px" }}>
            <span role="columnheader">Invoice</span>
            <span role="columnheader">Period</span>
            <span role="columnheader">Issued</span>
            <span role="columnheader" className="text-right">Total</span>
            <span role="columnheader">Status</span>
            <span role="columnheader"><span className="sr-only">Actions</span></span>
          </div>
          {isError ? <div className="px-1 py-3 text-[13px] text-[#B91C1C]" data-testid="text-billing-invoices-error">We couldn’t load your invoices.</div> : null}
          {!isLoading && !isError && invoices.length === 0 ? (
            <div className="border-t border-[#F1F4F8] px-1 py-4 text-[13px] text-[#4B5563]" data-testid="text-billing-invoices-empty">No invoices in {shownYear}.</div>
          ) : null}
          {invoices.map((inv) => {
            const pill = invoiceStatusPill(inv);
            const label = inv.number ?? "invoice";
            return (
              <div
                key={inv.id}
                role="row"
                data-testid={`row-billing-invoice-${inv.id}`}
                className="grid items-center gap-2.5 border-t border-[#F1F4F8] px-1 py-2.5"
                style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1.1fr) minmax(0,1fr) 100px 110px 190px" }}
              >
                <span role="cell"><b className="font-mono text-[13px] font-semibold">{inv.number ?? "-"}</b></span>
                <span role="cell" className="text-[13px]">{formatPeriod(inv.periodStart, inv.periodEnd)}</span>
                <span role="cell" className="text-[13px]">{formatDay(inv.issuedAt)}</span>
                <span role="cell" className="text-right font-semibold">{formatGbp(inv.totalCents)}</span>
                <span role="cell">
                  <span className={cn("whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11px] font-semibold", PILL_CLASSES[pill.tone])}>{pill.label}</span>
                </span>
                <span role="cell" className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => onView(inv.id)}
                    aria-label={`View invoice ${label}`}
                    data-testid={`button-billing-invoice-view-${inv.id}`}
                    className="min-h-[36px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-[12px] font-semibold"
                  >
                    View
                  </button>
                  <a
                    href={BILLING_ENDPOINTS.invoicePdf(inv.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Download invoice ${label}`}
                    data-testid={`link-billing-invoice-download-${inv.id}`}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] border-0 bg-[#1F2D44] px-3 text-[12px] font-semibold text-white no-underline hover:text-white"
                  >
                    <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 4v12M7 11l5 5 5-5M5 20h14" />
                    </svg>
                    Download
                  </a>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
