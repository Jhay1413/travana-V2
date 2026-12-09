import { Link } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";
import { useDepartureSummary } from "@/features/departures";
import { cn } from "@/lib/utils";
import { buildAlertStrip, type AlertDot } from "../lib/alert-strip";
import { CardNote } from "./shared/bits";

const DOT: Record<AlertDot, string> = {
  amber: "bg-social-orange",
  red: "bg-red-600",
  blue: "bg-blue-500",
  purple: "bg-violet-600",
};

/** Four link tiles: money still to come in and trips leaving. Counts only. */
export function AlertStrip({ branchId }: { branchId?: string }) {
  const q = useDepartureSummary(14, branchId);
  return (
    <section
      aria-label="Money still to come in and trips leaving"
      className="grid grid-cols-1 gap-4 min-[721px]:grid-cols-2 min-[1101px]:grid-cols-4"
      data-testid="section-alert-strip"
    >
      {q.isError ? (
        <div className="min-[721px]:col-span-2 min-[1101px]:col-span-4">
          <CardNote tone="error" testId="alert-strip-error">
            Couldn't load departures and balances.
          </CardNote>
        </div>
      ) : !q.data ? (
        [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[84px] rounded-2xl" />)
      ) : (
        buildAlertStrip(q.data).map((t) => (
          <Link
            key={t.key}
            href={t.href}
            className="flex items-center gap-3.5 rounded-2xl border border-social-border bg-card px-[18px] py-4 text-foreground"
            data-testid={`alert-${t.key}`}
          >
            <span aria-hidden className={cn("h-3 w-3 flex-none rounded-full", DOT[t.dot])} />
            <span className="flex min-w-0 flex-col">
              <span className="text-[12px] text-social-muted xl:text-[13px]">{t.label}</span>
              <b className="text-[17px] font-semibold xl:text-[20px]">{t.value}</b>
              <span className="text-[11px] text-social-muted xl:text-[12px]">{t.sub}</span>
            </span>
          </Link>
        ))
      )}
    </section>
  );
}
