import { Link, useLocation } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";
import { CardNote } from "@/components/shared/card-note";
import { requestErrorMessage } from "@/lib/request-error";
import { useForwardsUpcoming } from "../api/use-forwards";
import { UPCOMING_EMPTY, buildUpcoming, lastPaymentMonth } from "../lib/upcoming";
import { BalancePill } from "./balance-pill";
import { CARD, FOCUS, LINK, TD, TH } from "./styles";

/** Commission landing in the next 14 days. Rows open the booking. */
export function UpcomingCard({ onSeeAll }: { onSeeAll: (month: string) => void }) {
  const q = useForwardsUpcoming();
  const [, navigate] = useLocation();
  const model = q.data ? buildUpcoming(q.data) : null;
  // Opens the month of the last payment in the window, so a window running into next month shows next month.
  const seeAllMonth = q.data ? lastPaymentMonth(q.data.bookings) : null;

  return (
    <section aria-labelledby="forwards-soon-title" className={`${CARD} min-w-[min(100%,560px)] flex-[1.4_1_560px]`} data-testid="forwards-upcoming">
      <div className="flex flex-wrap items-end justify-between gap-2.5">
        <div>
          <h2 id="forwards-soon-title" className="text-[15px] font-semibold xl:text-[17px]">
            Landing in the next 14 days
          </h2>
          {model && !model.empty && (
            <p className="mt-0.5 text-[12px] text-social-muted xl:text-[14px]" data-testid="text-upcoming-subtitle">
              {model.subtitle}
            </p>
          )}
        </div>
        {seeAllMonth && (
          <button type="button" onClick={() => onSeeAll(seeAllMonth)} className={`${LINK} ${FOCUS}`} data-testid="link-upcoming-see-all">
            See every booking
          </button>
        )}
      </div>

      {q.isError && !q.data ? (
        <CardNote tone="error" testId="forwards-upcoming-error">
          {requestErrorMessage(q.error, "Couldn't load upcoming commission. Please try again in a moment.")}
        </CardNote>
      ) : !model ? (
        <div className="mt-3 space-y-2" data-testid="forwards-upcoming-loading">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : model.empty ? (
        <CardNote testId="forwards-upcoming-empty">{UPCOMING_EMPTY}</CardNote>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse">
            <caption className="sr-only">Commission landing in the next 14 days</caption>
            <thead>
              <tr className="text-left">
                <th scope="col" className={TH}>Paid on</th>
                <th scope="col" className={TH}>Client and holiday</th>
                <th scope="col" className={TH}>Tour operator</th>
                <th scope="col" className={`${TH} text-right`}>Commission</th>
                <th scope="col" className={TH}>Balance</th>
              </tr>
            </thead>
            <tbody>
              {model.rows.map((r) => (
                <tr
                  key={r.bookingId}
                  className="cursor-pointer hover:bg-muted/40"
                  onClick={(e) => {
                    if (!(e.target as HTMLElement).closest("a")) navigate(r.href);
                  }}
                  data-testid={`row-upcoming-${r.bookingId}`}
                >
                  <td className={`${TD} whitespace-nowrap`}>
                    <b className="font-semibold">{r.paidOn}</b>
                  </td>
                  <td className={TD}>
                    <Link href={r.href} className="font-semibold hover:underline" data-testid={`link-upcoming-${r.bookingId}`}>
                      {r.who}
                    </Link>
                    <div className="text-[12px] text-social-muted">{r.trip}</div>
                  </td>
                  <td className={TD}>{r.operator}</td>
                  <td className={`${TD} text-right font-semibold`}>{r.commission}</td>
                  <td className={TD}>
                    <BalancePill fullyPaid={r.fullyPaid} testId={`pill-upcoming-${r.bookingId}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
