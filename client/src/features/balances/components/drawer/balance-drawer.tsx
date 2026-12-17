import { Link } from "wouter";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { dealDeepLinkHref } from "@/lib/deal-links";
import { requestErrorMessage } from "@/lib/request-error";
import { useBalanceDetail } from "../../api/use-balances";
import { overpaidNote, paidOfText, tripLine } from "../../lib/labels";
import { formatPence } from "../../lib/money";
import { STATUS_META, isOwing } from "../../lib/status";
import type { BalanceActions } from "../../state/use-balance-actions";
import { FOCUS } from "../classes";
import { Notice } from "../notice";
import { Facts } from "./facts";
import { MoveDueDate } from "./move-due-date";
import { PaymentsSoFar } from "./payments-so-far";
import { RecordPayment } from "./record-payment";
import { ReminderStages } from "./reminder-stages";

interface BalanceDrawerProps {
  bookingId: string;
  today: string;
  actions: BalanceActions;
  /** Owner and Super Admin in the agency: can undo an old "Fully paid" tick. */
  isAdmin: boolean;
  onClose: () => void;
}

/** The 440px panel for one booking: header, facts, record payment, move the due date, reminders, payments so far. */
export function BalanceDrawer({ bookingId, today, actions, isAdmin, onClose }: BalanceDrawerProps) {
  const { data: detail, isError, error } = useBalanceDetail(bookingId);
  const meta = detail ? STATUS_META[detail.status] : null;
  const owing = detail ? isOwing(detail.status) : false;
  const over = detail ? overpaidNote(detail) : null;
  const href = detail ? dealDeepLinkHref("booking", detail.bookingId, detail.clientId) ?? `/bookings/${detail.bookingId}` : "#";

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        hideClose
        aria-describedby={undefined}
        overlayClassName="bg-[#0F1B2E]/35"
        className="w-[440px] max-w-full gap-0 overflow-y-auto border-0 bg-white p-0 shadow-[-12px_0_40px_rgba(15,27,46,.25)] sm:max-w-[440px]"
        data-testid="balance-drawer"
      >
        <div className="sticky top-0 z-10 px-[22px] pb-4 pt-5 text-white" style={{ background: "linear-gradient(120deg, #0F1B2E, #2D4262)" }}>
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0">
              <SheetTitle className="m-0 text-[20px] font-semibold text-white" data-testid="text-drawer-client">
                {detail?.clientName ?? (isError ? "Booking" : "Loading...")}
              </SheetTitle>
              <div className="text-[13px] text-[#CBD5E1]">{detail ? tripLine(detail) : ""}</div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              data-testid="button-drawer-close"
              className={`h-10 w-10 flex-none cursor-pointer rounded-[10px] border border-white/25 bg-transparent text-[20px] text-white ${FOCUS}`}
            >
              &times;
            </button>
          </div>
          {detail && meta ? (
            <>
              <div className="mt-3.5 flex items-end justify-between gap-2.5">
                <div>
                  <div className="text-[12px] text-[#CBD5E1]">Still to pay</div>
                  <div className="text-[32px] font-bold leading-[1.1] text-[#FCD34D]" data-testid="text-drawer-still">
                    {formatPence(detail.stillToPayPence)}
                  </div>
                </div>
                <span className="whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11px] font-semibold" style={{ background: meta.bg, color: meta.fg }} data-testid="pill-drawer-status">
                  {meta.label}
                </span>
              </div>
              <div className="mt-2.5 flex justify-between text-[12px] text-[#CBD5E1]">
                <span data-testid="text-drawer-paid-of">{paidOfText(detail)}</span>
                <span>{detail.pctPaid}%</span>
              </div>
              <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-white/15">
                <span className="block h-full rounded-full" style={{ width: `${detail.pctPaid}%`, background: "linear-gradient(90deg, #FCD34D, #F59E0B)" }} />
              </span>
              {over ? (
                <div className="mt-1.5 text-[12px] font-semibold text-[#FCD34D]" data-testid="text-drawer-overpaid">
                  {over}
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="flex flex-col gap-[18px] px-[22px] pb-7 pt-[18px]">
          {actions.notice ? <Notice notice={actions.notice} testId="drawer-notice" /> : null}
          {isError ? (
            <p className="m-0 text-[13px] font-semibold text-[#B91C1C]" role="alert" data-testid="drawer-error">
              {requestErrorMessage(error, "This booking couldn't be loaded.")}
            </p>
          ) : null}
          {detail ? (
            <>
              <Facts detail={detail} today={today} />
              {owing ? (
                <>
                  <RecordPayment detail={detail} today={today} onNotice={actions.setNotice} onPaidInFull={onClose} />
                  <MoveDueDate detail={detail} today={today} onNotice={actions.setNotice} />
                </>
              ) : detail.status === "no_total" ? (
                <p className="m-0 rounded-[10px] bg-[#F8FAFC] p-3 text-[13px] text-[#4B5563]" data-testid="text-no-total">
                  No price is set on this booking yet, so there is nothing to pay. Add the price on the booking first.
                </p>
              ) : null}
              <ReminderStages detail={detail} sending={actions.sendingId === detail.bookingId} onSend={(stage) => actions.sendReminder(detail, stage)} />
              <PaymentsSoFar detail={detail} today={today} canUndoTick={isAdmin} />
              <Link href={href} className="text-[13px] font-semibold" data-testid="link-open-booking">
                Open the booking &rsaquo;
              </Link>
            </>
          ) : !isError ? (
            <p className="m-0 text-[13px] text-[#4B5563]" data-testid="drawer-loading">
              Loading this booking...
            </p>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
