import { useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { CardNote } from "@/components/shared/card-note";
import { requestErrorMessage } from "@/lib/request-error";
import { cn } from "@/lib/utils";
import { useForwardsMonthBookings } from "../api/use-forwards";
import { monthYear } from "../lib/dates";
import { DEFAULT_DRAWER_SORT, SORT_LABELS, buildDrawer, nextSort, type DrawerSort, type DrawerSortKey } from "../lib/drawer";
import { BalancePill } from "./balance-pill";
import { FOCUS, TD, TH } from "./styles";

const SORT_KEYS: DrawerSortKey[] = ["paymentDate", "commission", "agent"];

function Body({ month }: { month: string }) {
  const q = useForwardsMonthBookings(month);
  const [sort, setSort] = useState<DrawerSort>(DEFAULT_DRAWER_SORT);
  const [, navigate] = useLocation();
  const model = q.data ? buildDrawer(q.data, sort) : null;

  return (
    <>
      <SheetDescription data-testid="drawer-month-window">{model?.window ?? "Holidays paying commission in this month"}</SheetDescription>
      {q.isError && !q.data ? (
        <CardNote tone="error" testId="drawer-month-error">
          {requestErrorMessage(q.error, "Couldn't load this month's bookings. Please try again in a moment.")}
        </CardNote>
      ) : !model ? (
        <div className="mt-4 space-y-2" data-testid="drawer-month-loading">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : (
        <>
          <p className="mt-3 text-[13px] font-semibold" data-testid="drawer-month-totals">
            {model.totals}
          </p>
          <div role="group" aria-label="Sort bookings" className="mt-3 flex flex-wrap gap-1.5" data-testid="drawer-month-sort">
            {SORT_KEYS.map((k) => {
              const on = sort.key === k;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setSort((s) => nextSort(s, k))}
                  className={cn(
                    "inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[12px] font-semibold",
                    on ? "border-social-navy bg-social-navy text-white" : "border-social-border bg-card text-foreground/80",
                    FOCUS,
                  )}
                  data-testid={`sort-${k}`}
                >
                  {SORT_LABELS[k]}
                  {on && (sort.dir === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />)}
                </button>
              );
            })}
          </div>
          {model.empty ? (
            <CardNote testId="drawer-month-empty">No bookings pay commission in this month.</CardNote>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-[13px]">
                <caption className="sr-only">Bookings paying commission in this month</caption>
                <thead>
                  <tr className="text-left">
                    <th scope="col" className={TH}>Paid on</th>
                    <th scope="col" className={TH}>Client and holiday</th>
                    <th scope="col" className={TH}>Agent</th>
                    <th scope="col" className={TH}>Tour operator</th>
                    <th scope="col" className={TH}>Travel date</th>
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
                      data-testid={`row-drawer-${r.bookingId}`}
                    >
                      <td className={`${TD} whitespace-nowrap font-semibold`}>{r.paidOn}</td>
                      <td className={TD}>
                        <Link href={r.href} className="font-semibold hover:underline" data-testid={`link-drawer-${r.bookingId}`}>
                          {r.who}
                        </Link>
                        <div className="text-[12px] text-social-muted">{r.trip}</div>
                      </td>
                      <td className={TD}>{r.agent}</td>
                      <td className={TD}>{r.operator}</td>
                      <td className={`${TD} whitespace-nowrap`}>{r.travelDate}</td>
                      <td className={`${TD} text-right font-semibold`}>{r.commission}</td>
                      <td className={TD}>
                        <BalancePill fullyPaid={r.fullyPaid} testId={`pill-drawer-${r.bookingId}`} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}

/** Side drawer listing every booking that pays commission in one month. */
export function MonthDrawer({ month, onClose }: { month: string | null; onClose: () => void }) {
  return (
    <Sheet open={month !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl" data-testid="drawer-month">
        <SheetHeader>
          <SheetTitle data-testid="drawer-month-title">{month ? `${monthYear(month)}: commission paid` : "Commission paid"}</SheetTitle>
        </SheetHeader>
        {month && <Body key={month} month={month} />}
      </SheetContent>
    </Sheet>
  );
}
