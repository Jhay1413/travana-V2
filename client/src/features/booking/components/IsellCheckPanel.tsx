import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  comparisonValue,
  depositLine,
  disagreements,
  email,
  bookingDetailsNote,
  flagMessages,
  fullCheckFlags,
  paidLabel,
  hotelLine,
  isReceiptsCheck,
  partyLine,
  pounds,
  receiptLine,
  receiptsOf,
  receiptsTotalPence,
  refundLine,
  refundsOf,
  reasonLabel,
  scopeLabel,
  requestState,
  shortDay,
  dueDay,
  stamp,
  statusLine,
  useBookingIsellChecks,
  type IsellCheckView,
  type StatusTone,
} from "@/features/isell-check";
import { IsellOverrideButton } from "./IsellOverrideButton";

const TONE_TEXT: Record<StatusTone, string> = { paid: "text-[#047857]", due: "text-[#92400E]", overdue: "text-[#B91C1C]" };
const REQUEST_TEXT = { waiting: "text-[#92400E]", no_reply: "text-[#B91C1C]", done: "text-social-muted" } as const;

function Row({ label, children, testId }: { label: string; children: ReactNode; testId: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-t border-[#F1F4F8] py-1.5 first:border-t-0">
      <span className="text-social-muted">{label}</span>
      <span className="text-right font-medium" data-testid={testId}>
        {children}
      </span>
    </div>
  );
}

/**
 * What Hays iSell says about this booking (deposit, balance, due date), beside the booking's own figures. Filled in by the
 * iSell check; staff never type into it. Shown to whoever can read the booking (the same people who see its costings).
 */
export function IsellCheckPanel({ bookingId }: { bookingId: string }) {
  const { data, isLoading } = useBookingIsellChecks(bookingId);
  const [showHistory, setShowHistory] = useState(false);
  if (isLoading || !data) return null;

  const { latest, latestFull, history, comparison, override, requests } = data;
  const request = requestState(requests);

  return (
    <section className="rounded-[20px] border border-social-border bg-white p-4 text-[13px]" data-testid="card-isell-check">
      <div className="flex items-start justify-between gap-3">
        <h3 className="m-0 text-[15px] font-semibold">iSell check</h3>
        {latest ? <StatusBadge check={latest} /> : null}
      </div>

      {!latest ? (
        <p className="m-0 mt-2 text-[12px] text-social-muted" data-testid="text-isell-empty">
          No iSell check yet. When Travana checks this booking in iSell, what has been paid and the balance appear here.
        </p>
      ) : (
        <>
          <p className="m-0 mt-1 text-[12px] text-social-muted" data-testid="text-isell-checked">
            Checked {stamp(latest.checkedAt)}
          </p>
          <div className="mt-2">
            <Row label={paidLabel(latest)} testId="text-isell-deposit">
              {isReceiptsCheck(latest) ? pounds(latest.depositPaidPence) : depositLine(latest)}
            </Row>
            <Row label="Balance due" testId="text-isell-balance">
              {pounds(latest.balanceDuePence)}
            </Row>
            <Row label="iSell due date" testId="text-isell-due">
              {dueDay(latest.paymentDueDate)}
              {comparison?.find((l) => l.field === "dueDate")?.differs ? (
                <span className="block text-[11px] font-normal text-[#92400E]">ours: {comparisonValue(comparison.find((l) => l.field === "dueDate")!, "ours")}</span>
              ) : null}
            </Row>
            {latest.directDebit ? (
              <Row label="Payment" testId="text-isell-direct-debit">
                Direct debit
              </Row>
            ) : null}
            {latestFull ? (
              <>
                {hotelLine(latestFull) ? (
                  <Row label="Hotel" testId="text-isell-hotel">
                    {hotelLine(latestFull)}
                  </Row>
                ) : null}
                {latestFull.party ? (
                  <Row label="Passengers" testId="text-isell-party">
                    {partyLine(latestFull.party)}
                  </Row>
                ) : null}
                {latestFull.emailPresent !== null ? (
                  <Row label="Email" testId="text-isell-email">
                    {email(latestFull)}
                  </Row>
                ) : null}
              </>
            ) : null}
          </div>
          {latestFull?.id === latest.id ? null : (
            <p className="m-0 mt-1 text-[11px] text-social-muted" data-testid="text-isell-details-note">
              {bookingDetailsNote(latestFull)}
            </p>
          )}

          {comparison ? (
            <div className="mt-3" data-testid="table-isell-comparison">
              <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 text-[11px] font-semibold uppercase tracking-wide text-social-muted">
                <span>Figures</span>
                <span className="text-right">Ours</span>
                <span className="text-right">iSell</span>
              </div>
              {comparison.map((line) => (
                <div
                  key={line.field}
                  className={`mt-1 grid grid-cols-[1fr_auto_auto] gap-x-4 rounded-[8px] px-2 py-1 ${line.differs ? "bg-[#FEF3C7] font-semibold text-[#92400E]" : ""}`}
                  data-testid={`row-isell-compare-${line.field}`}
                  data-differs={line.differs ? "true" : "false"}
                >
                  <span>
                    {line.label}
                    {line.note ? <span className="block text-[11px] font-normal text-social-muted">{line.note}</span> : null}
                  </span>
                  <span className="text-right">{comparisonValue(line, "ours")}</span>
                  <span className="text-right">{comparisonValue(line, "theirs")}</span>
                </div>
              ))}
              {disagreements(comparison).length > 0 ? (
                <p className="m-0 mt-1.5 text-[12px] text-[#92400E]" data-testid="text-isell-differs">
                  Our figures and iSell's do not match.
                </p>
              ) : null}
              <IsellOverrideButton bookingId={bookingId} override={override} className="mt-2" />
            </div>
          ) : null}

          <ReceiptsList check={latest} />
          <FlagList check={latest} />
          <FullCheckFlags latest={latest} latestFull={latestFull} />
        </>
      )}

      {request ? (
        <p className={`m-0 mt-3 text-[12px] font-medium ${REQUEST_TEXT[request.tone]}`} data-testid="text-isell-request">
          {request.text}
        </p>
      ) : null}

      {history.length > 1 || requests.length > 0 ? (
        <div className="mt-3 border-t border-[#F1F4F8] pt-2">
          <button
            type="button"
            className="inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold text-foreground"
            onClick={() => setShowHistory((v) => !v)}
            aria-expanded={showHistory}
            data-testid="button-isell-history"
          >
            {showHistory ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            History ({history.length} check{history.length === 1 ? "" : "s"})
          </button>
          {showHistory ? <History history={history} requests={requests} /> : null}
        </div>
      ) : null}
    </section>
  );
}

function StatusBadge({ check }: { check: IsellCheckView }) {
  const status = statusLine(check);
  return (
    <b className={TONE_TEXT[status.tone]} data-testid="text-isell-status">
      {status.text}
    </b>
  );
}

/**
 * What iSell's Receipts page lists for a "receipts" check: one line per receipt (date, method, amount, receipt number) and any
 * refunds. Travana adds each receipt to this booking's payments; the flags below say which ones it left out and why.
 */
function ReceiptsList({ check }: { check: IsellCheckView }) {
  if (!isReceiptsCheck(check)) return null;
  const receipts = receiptsOf(check);
  const refunds = refundsOf(check);
  return (
    <div className="mt-3" data-testid="list-isell-receipts">
      <div className="flex items-baseline justify-between gap-3">
        <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-social-muted">Receipts in iSell ({receipts.length})</p>
        {receipts.length > 0 ? <span className="text-[12px] font-medium" data-testid="text-isell-receipts-total">{pounds(receiptsTotalPence(receipts))}</span> : null}
      </div>
      {receipts.length === 0 ? (
        <p className="m-0 mt-1 text-[12px] text-social-muted" data-testid="text-isell-receipts-empty">
          iSell lists no receipts for this booking yet.
        </p>
      ) : (
        <ul className="m-0 mt-1 list-none p-0">
          {receipts.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 border-t border-[#F1F4F8] py-1.5 first:border-t-0" data-testid={`row-isell-receipt-${r.id}`}>
              <span>
                {shortDay(r.date) || "No date"}
                <span className="block text-[11px] text-social-muted">
                  {r.method || "No method"} · receipt #{r.id}
                </span>
              </span>
              <span className={`text-right font-medium ${r.totalPence <= 0 ? "text-[#B91C1C]" : ""}`}>{pounds(r.totalPence)}</span>
            </li>
          ))}
        </ul>
      )}
      {refunds.length > 0 ? (
        <ul className="m-0 mt-2 list-none rounded-[10px] bg-[#FFFBEB] p-2.5 text-[12px] text-[#92400E]" data-testid="list-isell-refunds">
          {refunds.map((r, i) => (
            <li key={r.id ?? `refund-${i}`} className="py-0.5" data-testid="item-isell-refund">
              {refundLine(r)}
              {r.id ? ` (#${r.id})` : ""}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function FlagList({ check }: { check: IsellCheckView }) {
  const flags = flagMessages(check);
  if (flags.length === 0) return null;
  return (
    <ul className="m-0 mt-3 list-none rounded-[10px] bg-[#FFFBEB] p-2.5 text-[12px] text-[#92400E]" data-testid="list-isell-flags">
      {flags.map((f) => (
        <li key={f} className="py-0.5" data-testid="item-isell-flag">
          {f}
        </li>
      ))}
    </ul>
  );
}

function FullCheckFlags({ latest, latestFull }: { latest: IsellCheckView; latestFull: IsellCheckView | null }) {
  const extra = fullCheckFlags(latest, latestFull);
  if (!extra) return null;
  return (
    <div className="mt-2" data-testid="list-isell-full-flags">
      <p className="m-0 mb-1 text-[11px] text-social-muted">{extra.heading}</p>
      <ul className="m-0 list-none rounded-[10px] bg-[#FFFBEB] p-2.5 text-[12px] text-[#92400E]">
        {extra.flags.map((f) => (
          <li key={f} className="py-0.5" data-testid="item-isell-full-flag">
            {f}
          </li>
        ))}
      </ul>
    </div>
  );
}

function History({ history, requests }: { history: IsellCheckView[]; requests: { id: string; reason: "after_booking" | "pre_balance" | "manual"; targetDate: string; status: string }[] }) {
  return (
    <div className="mt-2" data-testid="list-isell-history">
      {history.map((h) => {
        const status = statusLine(h);
        return (
          <div key={h.id} className="flex items-start justify-between gap-3 border-t border-[#F1F4F8] py-1.5 text-[12px] first:border-t-0" data-testid={`row-isell-history-${h.id}`}>
            <span>
              {stamp(h.checkedAt)}
              {scopeLabel(h) ? <span className="ml-1.5 rounded-full bg-[#F1F4F8] px-1.5 py-0.5 text-[10px] font-semibold text-social-muted">{scopeLabel(h)}</span> : null}
              <span className="block text-social-muted">
                {paidLabel(h)} {isReceiptsCheck(h) ? pounds(h.depositPaidPence) : depositLine(h)} · due {dueDay(h.paymentDueDate)}
              </span>
            </span>
            <b className={TONE_TEXT[status.tone]}>{status.text}</b>
          </div>
        );
      })}
      {requests.length > 0 ? (
        <div className="mt-2 text-[12px] text-social-muted" data-testid="list-isell-requests">
          {requests.map((r) => (
            <div key={r.id}>
              {reasonLabel(r.reason)} check for {shortDay(r.targetDate)}: {r.status === "no_reply" ? "no reply" : r.status === "fulfilled" ? "answered" : "waiting"}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
