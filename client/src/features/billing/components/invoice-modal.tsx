import { useEffect } from "react";
import { requestErrorMessage } from "@/lib/request-error";
import { useEmailInvoice } from "../api/use-billing-mutations";
import { useBillingInvoice, useUpcomingInvoice } from "../api/use-billing-queries";
import { joinAddress } from "../lib/billing-format";
import { invoiceEmailedMessage } from "../lib/billing-messages";
import { controlGate } from "../lib/control-gate";
import { buildInvoiceView, buildUpcomingView, type InvoiceView, type StampKind } from "../lib/invoice-view";
import type { BillingOverview, BillingReporter } from "../types";

export type InvoiceModalTarget = { kind: "invoice"; id: string } | { kind: "upcoming" };

interface InvoiceModalProps {
  target: InvoiceModalTarget;
  overview: BillingOverview;
  report: BillingReporter;
  onClose: () => void;
}

const STAMP_COLOURS: Record<StampKind, { border: string; text: string }> = {
  PAID: { border: "#10B981", text: "#10B981" },
  DUE: { border: "#F59E0B", text: "#B45309" },
  ESTIMATE: { border: "#F59E0B", text: "#B45309" },
  VOID: { border: "#9CA3AF", text: "#6B7280" },
};

const BTN = "min-h-[40px] rounded-[10px] px-[14px] font-semibold";

/** The invoice (or next-invoice estimate) as a printable document, as in the design. */
export function InvoiceModal({ target, overview, report, onClose }: InvoiceModalProps) {
  const gate = controlGate(overview);
  const email = useEmailInvoice();
  const sendEmail = () => {
    if (target.kind !== "invoice") return;
    email.mutate(target.id, {
      onSuccess: ({ sentTo }) => report.success(invoiceEmailedMessage(sentTo)),
      onError: (err) => report.failure(requestErrorMessage(err, "We couldn’t send the invoice. Please try again.")),
    });
  };
  const invoiceQuery = useBillingInvoice(target.kind === "invoice" ? target.id : null);
  const upcomingQuery = useUpcomingInvoice(target.kind === "upcoming");
  const loading = target.kind === "invoice" ? invoiceQuery.isLoading : upcomingQuery.isLoading;
  const error = target.kind === "invoice" ? invoiceQuery.error : upcomingQuery.error;

  let view: InvoiceView | null = null;
  if (target.kind === "invoice" && invoiceQuery.data) view = buildInvoiceView(invoiceQuery.data);
  if (target.kind === "upcoming" && upcomingQuery.data) view = buildUpcomingView(upcomingQuery.data);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const details = overview.billingDetails;
  const stampColour = view?.stamp ? STAMP_COLOURS[view.stamp] : null;

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-[rgba(15,27,46,.6)] px-5 py-10" data-testid="modal-billing-invoice">
      <div role="dialog" aria-modal="true" aria-labelledby="billing-invoice-title" className="w-full max-w-[760px] overflow-hidden rounded-[20px] bg-white shadow-[0_30px_80px_rgba(0,0,0,.35)]">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E3E8EF] bg-[#F8FAFC] px-[18px] py-3.5">
          <b id="billing-invoice-title" className="font-semibold">{view?.title ?? "Invoice"}</b>
          <div className="flex flex-wrap gap-2">
            {view?.payUrl ? (
              <a href={view.payUrl} target="_blank" rel="noopener noreferrer" data-testid="link-billing-invoice-pay" className={`${BTN} inline-flex items-center bg-[#F59E0B] font-bold text-[#1F2D44] no-underline hover:text-[#1F2D44]`}>
                Pay now
              </a>
            ) : null}
            {view?.pdfPath ? (
              <a href={view.pdfPath} target="_blank" rel="noopener noreferrer" data-testid="link-billing-invoice-pdf" className={`${BTN} inline-flex items-center bg-[#1F2D44] text-white no-underline hover:text-white`}>
                Download
              </a>
            ) : null}
            <button type="button" onClick={() => window.print()} className={`${BTN} border border-[#CBD5E1] bg-white`} data-testid="button-billing-invoice-print">Print</button>
            {target.kind === "invoice" ? (
              <button
                type="button"
                onClick={sendEmail}
                disabled={gate.disabled || email.isPending}
                title={gate.title}
                className={`${BTN} border border-[#CBD5E1] bg-white disabled:opacity-60`}
                data-testid="button-billing-invoice-email"
              >
                Email to accounts
              </button>
            ) : null}
            <button type="button" onClick={onClose} aria-label="Close invoice" data-testid="button-billing-invoice-close" className="grid h-10 w-10 place-items-center rounded-full border border-[#CBD5E1] bg-white">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
        </div>

        {email.isSuccess ? (
          <div role="status" className="border-b border-[#A7F3D0] bg-[#ECFDF5] px-[18px] py-2.5 text-[13px] font-semibold text-[#047857]" data-testid="text-billing-invoice-emailed">
            {invoiceEmailedMessage(email.data.sentTo)}
          </div>
        ) : null}
        {email.isError ? (
          <div role="alert" className="border-b border-[#FECACA] bg-[#FEF2F2] px-[18px] py-2.5 text-[13px] font-semibold text-[#B91C1C]" data-testid="text-billing-invoice-email-error">
            {requestErrorMessage(email.error, "We couldn’t send the invoice. Please try again.")}
          </div>
        ) : null}
        {loading ? <div className="p-10 text-[13px] text-[#4B5563]" data-testid="text-billing-invoice-loading">Loading invoice…</div> : null}
        {!loading && error ? (
          <div className="p-10 text-[13px] text-[#B91C1C]" role="alert" data-testid="text-billing-invoice-error">
            {requestErrorMessage(error, "We couldn’t load this invoice. Please try again.")}
          </div>
        ) : null}
        {!loading && !error && !view ? <div className="p-10 text-[13px] text-[#4B5563]" data-testid="text-billing-invoice-none">There is no invoice to show.</div> : null}

        {view ? (
          <div className="relative px-10 py-[34px]" data-testid="document-billing-invoice">
            {view.stamp && stampColour ? (
              <span
                aria-hidden="true"
                data-testid="stamp-billing-invoice"
                className="pointer-events-none absolute right-[50px] top-[120px] -rotate-12 rounded-[10px] px-[18px] py-1.5 text-[22px] font-extrabold tracking-[.15em] opacity-[.55]"
                style={{ border: `3px solid ${stampColour.border}`, color: stampColour.text }}
              >
                {view.stamp}
              </span>
            ) : null}
            <div className="flex flex-wrap justify-between gap-5">
              <div>
                <div className="flex items-center gap-2.5">
                  <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-[12px] font-bold text-[#1F2D44]" style={{ background: "linear-gradient(135deg, #FDE68A, #F59E0B)" }}>T</span>
                  <b className="text-[20px] font-bold text-[#1F2D44]">Travana</b>
                </div>
                <div className="mt-2 text-[12px] leading-[1.6] text-[#4B5563]">
                  [Travana company name and address]
                  <br />
                  VAT number [Travana VAT number]
                </div>
              </div>
              <div className="text-right">
                <div className="text-[24px] font-bold text-[#1F2D44]">{view.docType}</div>
                <div className="mt-1 text-[13px] leading-[1.7] text-[#374151]">
                  Number <b className="font-semibold" data-testid="text-billing-invoice-number">{view.number}</b>
                  <br />
                  Issued {view.issued}
                  <br />
                  {view.dueLine}
                </div>
              </div>
            </div>

            <div className="mt-[26px] flex flex-wrap justify-between gap-5 rounded-[14px] bg-[#F8FAFC] px-[18px] py-4">
              <div className="text-[13px] leading-[1.6]">
                <div className="text-[11px] font-semibold tracking-[.1em] text-[#4B5563]">BILL TO</div>
                <b className="font-semibold">{details.companyName ?? overview.orgName}</b>
                <br />
                {joinAddress(details)}
                {details.vatNumber ? (
                  <>
                    <br />
                    VAT {details.vatNumber}
                  </>
                ) : null}
              </div>
              <div className="text-right text-[13px] leading-[1.6]">
                <div className="text-[11px] font-semibold tracking-[.1em] text-[#4B5563]">PERIOD</div>
                {view.period}
              </div>
            </div>

            <div role="table" aria-label="Invoice lines" className="mt-[22px]">
              <div role="row" className="grid gap-2.5 border-b-2 border-[#E3E8EF] py-2 text-[12px] text-[#4B5563]" style={{ gridTemplateColumns: "minmax(0,2.4fr) 70px 90px 100px" }}>
                <span role="columnheader">Description</span>
                <span role="columnheader" className="text-right">Qty</span>
                <span role="columnheader" className="text-right">Price</span>
                <span role="columnheader" className="text-right">Amount</span>
              </div>
              {view.lines.map((l, i) => (
                <div key={`${l.description}-${i}`} role="row" className="grid gap-2.5 border-b border-[#F1F4F8] py-2.5 text-[13px]" style={{ gridTemplateColumns: "minmax(0,2.4fr) 70px 90px 100px" }}>
                  <span role="cell">{l.description}</span>
                  <span role="cell" className="text-right">{l.quantity}</span>
                  <span role="cell" className="text-right">{l.price}</span>
                  <span role="cell" className="text-right font-semibold">{l.amount}</span>
                </div>
              ))}
            </div>

            <div className="mt-3.5 flex justify-end">
              <div className="w-[280px] text-[13px]">
                {view.sums.map((s) => (
                  <div
                    key={s.label}
                    className={s.total ? "mt-1.5 flex justify-between border-t-2 border-[#1F2D44] pt-2.5 text-[16px] font-bold" : "flex justify-between py-1 text-[#374151]"}
                    data-testid={s.total ? "text-billing-invoice-total" : undefined}
                  >
                    <span>{s.label}</span>
                    <span>{s.value}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-[22px] text-[12px] leading-[1.6] text-[#4B5563]">{view.payLine}</div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
