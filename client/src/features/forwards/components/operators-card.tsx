import { Skeleton } from "@/components/ui/skeleton";
import { CardNote } from "@/components/shared/card-note";
import { gbp } from "@/lib/money";
import type { ForwardsOverview } from "../types";
import { buildOperators } from "../lib/operators";
import { CARD } from "./styles";
import { OverviewGate } from "./overview-gate";

export function OperatorsCard({ data, isError, error }: { data: ForwardsOverview | undefined; isError: boolean; error: unknown }) {
  return (
    <section
      aria-labelledby="forwards-ops-title"
      className={`${CARD} flex min-w-[min(100%,360px)] flex-[1_1_360px] flex-col gap-3`}
      data-testid="forwards-operators"
    >
      <div>
        <h2 id="forwards-ops-title" className="text-[15px] font-semibold xl:text-[17px]">
          By tour operator
        </h2>
        <p className="mt-0.5 text-[12px] text-social-muted xl:text-[14px]">Next 12 months</p>
      </div>
      <OverviewGate
        data={data}
        isError={isError}
        error={error}
        testId="forwards-operators-body"
        skeleton={
          <div className="space-y-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        }
      >
        {(o) => {
          const model = buildOperators(o.byOperator);
          if (model.empty) return <CardNote testId="forwards-operators-empty">No commission is booked for the next 12 months yet.</CardNote>;
          return (
            <div className="flex flex-col gap-3">
              <div role="img" aria-label="Share of forward commission by tour operator" className="flex h-4 gap-0.5 overflow-hidden rounded-full" data-testid="bar-operators">
                {model.rows.map((r) => (
                  <span key={r.key} style={{ flex: Math.max(0, r.value), background: r.colour }} />
                ))}
              </div>
              <div>
                {model.rows.map((r) => (
                  <div key={r.key} className="flex items-center gap-2.5 border-t border-social-border py-2" data-testid={`row-operator-${r.key}`}>
                    <span aria-hidden="true" className="h-3 w-3 flex-none rounded" style={{ background: r.colour }} />
                    <span className="min-w-0 flex-1 truncate">{r.name}</span>
                    <span className="text-[13px] text-social-muted">{r.pct}%</span>
                    <b className="w-[76px] text-right font-semibold">{gbp(r.value)}</b>
                  </div>
                ))}
              </div>
            </div>
          );
        }}
      </OverviewGate>
    </section>
  );
}
