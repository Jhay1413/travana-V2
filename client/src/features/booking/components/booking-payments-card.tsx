import { Link } from "wouter";
import { balanceDrawerHref, bookingPaymentsStatus, formatPence, isellBadge, paymentTitle, paymentWhen, useBookingPayments } from "@/features/balances";
import { useRole } from "@/hooks/use-role";
import { londonDayKey } from "@/lib/london-day";

/**
 * What the customer owes and has paid, read-only (any staff who can read the booking). Admins and managers also get
 * a link to take a payment or move the due date on the Balances page. Shows nothing when the figures can't be read.
 */
export function BookingPaymentsCard({ bookingId }: { bookingId: string }) {
  const { data } = useBookingPayments(bookingId);
  const { orgRole } = useRole();
  if (!data) return null;
  const today = londonDayKey(new Date());
  const canManage = orgRole === "org_admin" || orgRole === "platform_admin" || orgRole === "branch_manager";
  const status = bookingPaymentsStatus(data);
  const noPrice = !data.paidInFull && data.totalPence <= 0;

  return (
    <section className="rounded-[20px] border border-social-border bg-white p-4 text-[13px]" data-testid="card-booking-payments">
      <div className="flex items-start justify-between gap-3">
        <h3 className="m-0 text-[15px] font-semibold">Payments</h3>
        <b className={data.paidInFull ? "text-[#047857]" : noPrice ? "text-social-muted" : "text-[#92400E]"} data-testid="text-booking-payments-status">
          {status}
        </b>
      </div>
      {noPrice ? null : (
        <p className="m-0 mt-1 text-[12px] text-social-muted" data-testid="text-booking-payments-of">
          {formatPence(data.paidPence)} paid of {formatPence(data.totalPence)}
        </p>
      )}
      {data.payments.length === 0 ? (
        <p className="m-0 mt-2 text-[12px] text-social-muted" data-testid="text-booking-payments-empty">
          {data.paidVia === "tick" ? "Marked fully paid, no payments are recorded." : "No payments yet."}
        </p>
      ) : (
        <ul className="m-0 mt-2 list-none p-0">
          {data.payments.map((p) => (
            <li key={p.id} className="flex items-center gap-2.5 border-t border-[#F1F4F8] py-2" data-testid={`row-booking-payment-${p.id}`}>
              <div className="flex-1">
                <div className="font-semibold">
                  {paymentTitle(p)}
                  {isellBadge(p) ? (
                    <span className="ml-1.5 rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[10px] font-semibold text-[#3730A3]" data-testid={`badge-from-isell-${p.id}`}>
                      {isellBadge(p)}
                    </span>
                  ) : null}
                </div>
                <div className="text-[11px] text-social-muted">{paymentWhen(p, today)}</div>
              </div>
              <b className="text-[#047857]">{formatPence(p.amountPence)}</b>
            </li>
          ))}
        </ul>
      )}
      {canManage ? (
        <Link href={balanceDrawerHref(bookingId)} className="mt-2 inline-block text-[13px] font-semibold" data-testid="link-manage-in-balances">
          Manage in Balances &rsaquo;
        </Link>
      ) : null}
    </section>
  );
}
