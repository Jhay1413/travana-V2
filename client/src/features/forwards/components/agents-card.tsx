import { Skeleton } from "@/components/ui/skeleton";
import { CardNote } from "@/components/shared/card-note";
import { gbp } from "@/lib/money";
import type { ForwardsOverview } from "../types";
import { buildAgentRows } from "../lib/agents";
import { CARD } from "./styles";
import { OverviewGate } from "./overview-gate";

export function AgentsCard({ data, isError, error }: { data: ForwardsOverview | undefined; isError: boolean; error: unknown }) {
  return (
    <section
      aria-labelledby="forwards-agents-title"
      className={`${CARD} flex min-w-[min(100%,360px)] flex-[1_1_360px] flex-col gap-1.5`}
      data-testid="forwards-agents"
    >
      <div className="mb-1.5">
        <h2 id="forwards-agents-title" className="text-[15px] font-semibold xl:text-[17px]">
          Who booked it
        </h2>
        <p className="mt-0.5 text-[12px] text-social-muted xl:text-[14px]">Forward commission by agent, next 12 months</p>
      </div>
      <OverviewGate
        data={data}
        isError={isError}
        error={error}
        testId="forwards-agents-body"
        skeleton={
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        }
      >
        {(o) => {
          const rows = buildAgentRows(o.byAgent);
          if (rows.length === 0) return <CardNote testId="forwards-agents-empty">No bookings in the next 12 months yet.</CardNote>;
          return (
            <>
              {rows.map((a) => (
                <div key={a.key} className="flex flex-col gap-1.5 border-t border-social-border py-2.5" data-testid={`row-agent-${a.key}`}>
                  <div className="flex justify-between gap-2">
                    <b className="font-semibold">{a.name}</b>
                    <b className="font-semibold">{gbp(a.value)}</b>
                  </div>
                  <span className="block h-2 overflow-hidden rounded-full bg-status-draft-bg">
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${a.barPct}%`, background: "linear-gradient(90deg, #FCD34D, #F59E0B)" }}
                      data-testid={`bar-agent-${a.key}`}
                    />
                  </span>
                  <span className="text-[12px] text-social-muted">{a.sub}</span>
                </div>
              ))}
            </>
          );
        }}
      </OverviewGate>
    </section>
  );
}
