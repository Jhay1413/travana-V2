import { Link } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";
import { balancesHref, useDepartureSummary } from "@/features/departures";
import { cn } from "@/lib/utils";
import { buildBalances, type BalanceTone } from "../lib/balances-model";
import { currentMonthName } from "../lib/profit-tiles";
import { useNow } from "../state/use-now";
import { CardNote } from "./shared/bits";
import { SECTION_CARD, SectionHead } from "./shared/controls";

const DOT: Record<BalanceTone, string> = { red: "bg-red-600", amber: "bg-social-orange", blue: "bg-blue-500", slate: "bg-slate-300" };

/** Bookings past their final-balance date and not marked fully paid, by how soon they leave. Counts only. */
export function BalancesCard({ branchId, className }: { branchId?: string; className?: string }) {
  const now = useNow();
  const q = useDepartureSummary(14, branchId);
  const model = q.data ? buildBalances(q.data.balancesDueByDeparture, currentMonthName(now)) : null;

  return (
    <section aria-labelledby="balances-title" className={cn(SECTION_CARD, "flex flex-col gap-3.5", className)} data-testid="card-balances">
      <SectionHead id="balances-title" title="Balances to collect" sub={model?.subtitle} />
      {q.isError && !q.data ? (
        <CardNote tone="error" testId="balances-error">
          Couldn't load balances.
        </CardNote>
      ) : !model ? (
        <div className="space-y-2" data-testid="balances-loading">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : (
        <>
          <div role="img" aria-label={model.ariaLabel} className="flex h-3.5 gap-0.5 overflow-hidden rounded-full bg-status-draft-bg" data-testid="bar-balances">
            {model.rows.map((r) => (
              <span key={r.key} className={DOT[r.tone]} style={{ flex: r.count }} />
            ))}
          </div>
          {model.rows.map((r) => (
            <div key={r.key} className="flex items-center gap-3 border-t border-social-border py-2.5" data-testid={`row-balance-${r.key}`}>
              <span aria-hidden className={cn("h-3 w-3 flex-none rounded-full", DOT[r.tone])} />
              <span className="flex-1">
                <b className="font-semibold">{r.label}</b>
                <span className="block text-[12px] text-social-muted">{r.sub}</span>
              </span>
              <b className="font-semibold">{r.count}</b>
            </div>
          ))}
          <Link
            href={balancesHref(branchId)}
            className="inline-flex h-11 items-center justify-center rounded-[10px] bg-social-navy px-3 text-[13px] font-semibold text-white xl:text-[14px]"
            data-testid="button-balances-chase"
          >
            {model.buttonLabel}
          </Link>
        </>
      )}
    </section>
  );
}
