import { useState } from "react";
import { Link } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";
import { agentBriefPath } from "@/lib/agent-brief-links";
import { useTeamSales } from "../api/use-money-first";
import {
  TEAM_METRICS,
  TEAM_VIEWS,
  avgText,
  buildShopSalesView,
  buildTeamSalesView,
  effectiveView,
  memberTag,
  metricText,
  resolveShop,
  shopOptions,
  shopViewAvailable,
  type TeamSalesView,
  targetProgress,
  type TeamMetric,
  type TeamView,
} from "../lib/team-sales-model";
import { CardNote } from "./shared/bits";
import { ChipGroup, MemberName, PressSwitch, SECTION_CARD, SectionHead, TD, TH } from "./shared/controls";

const NUM = `${TD} whitespace-nowrap text-right text-[14px] font-semibold xl:text-[15px] tabular-nums`;
const TOTAL_TD = "border-t-2 border-social-border px-2.5 py-3";
const TARGET_PAD = "pl-12";

export function TeamSalesCard({ branchId }: { branchId?: string }) {
  const [metric, setMetric] = useState<TeamMetric>("profit");
  const [view, setView] = useState<TeamView>("all");
  const [shopPick, setShopPick] = useState<string | null>(null);
  // The header picker already scopes the page to one shop: no Shop chip, and Shop falls back to All.
  const activeView = effectiveView(view, branchId);
  const all = useTeamSales(branchId);

  const shops = shopViewAvailable(branchId) && all.data ? shopOptions(all.data.rows) : [];
  const shopId = resolveShop(shops, shopPick);
  const shopName = shops.find((s) => s.id === shopId)?.name ?? null;
  // The Shop view is that shop's own response, not the unfiltered rows narrowed down.
  const shopActive = activeView === "shop" && shopId !== null;
  const shopQ = useTeamSales(shopActive ? (shopId ?? undefined) : undefined, shopActive);
  const shopReady = shopActive && shopQ.data !== undefined && !shopQ.isPlaceholderData;

  let model: TeamSalesView | null = null;
  let failed = false;
  if (activeView !== "shop") {
    model = all.data ? buildTeamSalesView(all.data, activeView, null) : null;
    failed = all.isError && !all.data;
  } else if (!shopActive) {
    model = all.data ? buildTeamSalesView(all.data, "shop", null) : null;
    failed = all.isError && !all.data;
  } else if (shopReady && shopQ.data) {
    model = buildShopSalesView(shopQ.data, shopName ?? "");
  } else {
    failed = shopQ.isError;
  }
  const views = shopViewAvailable(branchId) ? TEAM_VIEWS : TEAM_VIEWS.filter((v) => v.value !== "shop");

  return (
    <section aria-labelledby="team-sales-title" className={`${SECTION_CARD} flex flex-col gap-3.5`} data-testid="card-team-sales">
      <SectionHead
        id="team-sales-title"
        title="Team sales"
        sub={model?.subtitle}
        right={
          <div className="flex flex-wrap gap-3">
            <PressSwitch label="Show" value={metric} items={TEAM_METRICS} onChange={setMetric} testId="switch-team-metric" />
            <ChipGroup label="Team members" value={activeView} items={views} onChange={setView} testId="chips-team-view" />
          </div>
        }
      />
      {activeView === "shop" && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="row-team-shops">
          <span className="mr-1 text-social-muted">Shop:</span>
          {shops.length === 0 ? (
            <span className="text-social-muted">No shops found</span>
          ) : (
            <ChipGroup label="Choose a shop" value={shopId} items={shops.map((s) => ({ value: s.id, label: s.name }))} onChange={setShopPick} testId="chips-team-shop" />
          )}
        </div>
      )}
      {failed ? (
        <CardNote tone="error" testId="team-sales-error">
          Couldn't load team sales.
        </CardNote>
      ) : !model ? (
        <div className="space-y-2" data-testid="team-sales-loading">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : model.rows.length === 0 ? (
        <CardNote testId="team-sales-empty">No team members in this view.</CardNote>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse">
            <caption className="sr-only">Team sales today, this week and this month</caption>
            <thead>
              <tr className="text-left">
                <th scope="col" className={TH}>Team member</th>
                <th scope="col" className={`${TH} text-right`}>Today</th>
                <th scope="col" className={`${TH} text-right`}>This week</th>
                <th scope="col" className={`${TH} text-right`}>This month</th>
                <th scope="col" className={`${TH} text-right`}>Avg. per booking</th>
                <th scope="col" className={`${TH} ${TARGET_PAD} w-[260px]`}>Month profit target</th>
              </tr>
            </thead>
            <tbody>
              {model.rows.map((r) => {
                const progress = targetProgress(r);
                return (
                  <tr key={r.id} data-testid={`row-team-sales-${r.id}`}>
                    <td className={TD}>
                      <MemberName name={r.name} tag={memberTag(r, activeView === "shop" ? shopName : null)} href={agentBriefPath(r.id)} />
                    </td>
                    <td className={NUM}>{metricText(r.today, metric)}</td>
                    <td className={NUM}>{metricText(r.week, metric)}</td>
                    <td className={NUM}>{metricText(r.month, metric)}</td>
                    <td className={NUM}>{avgText(r.month)}</td>
                    <td className={`${TD} ${TARGET_PAD}`}>
                      {progress ? (
                        <>
                          <span className="block h-2 overflow-hidden rounded-full bg-status-draft-bg">
                            <span className="block h-full rounded-full bg-social-orange" style={{ width: `${progress.barPct}%` }} />
                          </span>
                          <span className="mt-1 block text-[12px] text-social-muted">{progress.line}</span>
                        </>
                      ) : (
                        <span className="flex flex-wrap items-center gap-2 text-[12px] text-social-muted">
                          No target set
                          <Link href="/agency/targets/agents" className="font-semibold text-social-orange-text hover:underline">
                            Set target
                          </Link>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              <tr className="bg-muted" data-testid="row-team-sales-total">
                <th scope="row" className={`${TOTAL_TD} text-left font-semibold`}>{model.totalLabel}</th>
                <td className={`${NUM} border-t-2`}>{metricText(model.totals.today, metric)}</td>
                <td className={`${NUM} border-t-2`}>{metricText(model.totals.week, metric)}</td>
                <td className={`${NUM} border-t-2`}>{metricText(model.totals.month, metric)}</td>
                <td className={`${NUM} border-t-2`}>{model.totals.avgText}</td>
                <td className={`${TOTAL_TD} ${TARGET_PAD} text-[12px] text-social-muted`}>{model.totals.targetLine}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
