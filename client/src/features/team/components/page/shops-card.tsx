import { CardNote } from "@/components/shared/card-note";
import { cn } from "@/lib/utils";
import { shopCovered, shopPeopleLine } from "../../lib/team-kpis";
import { shopLabel } from "../../lib/team-rows";
import type { TeamOverview } from "../../types";
import { CARD } from "./team-bits";

interface ShopsCardProps {
  overview: TeamOverview | undefined;
  loading: boolean;
  errorMessage: string | null;
}

export function ShopsCard({ overview, loading, errorMessage }: ShopsCardProps) {
  return (
    <section aria-labelledby="cover" className={cn(CARD, "min-w-0 flex-[1_1_460px]")} data-testid="shops-card">
      <h2 id="cover" className="m-0 text-[18px] font-semibold">
        Shops today
      </h2>
      <p className="mb-1.5 mt-0.5 text-[#4B5563]">Who is in, and whether each shop is covered</p>
      {loading && <CardNote testId="shops-loading">Loading today&apos;s cover…</CardNote>}
      {errorMessage && (
        <CardNote tone="error" testId="shops-error">
          {errorMessage}
        </CardNote>
      )}
      {overview && overview.shops.length === 0 && <CardNote testId="shops-empty">No shops to show yet.</CardNote>}
      {overview?.shops.map((s) => {
        const ok = shopCovered(s);
        return (
          <div key={s.branchId} className="flex items-center gap-3.5 border-t border-[#F1F4F8] py-3.5" data-testid={`shop-row-${s.branchId}`}>
            <div className="min-w-0 flex-1">
              <b className="font-semibold">{shopLabel(s.name)}</b>
              <div className="text-[13px] text-[#4B5563]" data-testid={`shop-people-${s.branchId}`}>
                {shopPeopleLine(s)}
              </div>
            </div>
            <span
              className={cn("whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-semibold", ok ? "bg-[#D1FAE5] text-[#047857]" : "bg-[#FEE2E2] text-[#B91C1C]")}
              data-testid={`shop-badge-${s.branchId}`}
            >
              {ok ? "Covered" : "Needs cover"}
            </span>
          </div>
        );
      })}
    </section>
  );
}
