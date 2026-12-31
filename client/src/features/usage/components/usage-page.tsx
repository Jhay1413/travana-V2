import { useState } from "react";
import { USAGE_MONTHS_BACK } from "@shared/usage/usage.contract";
import { londonDayKey } from "@/lib/london-day";
import { requestErrorMessage } from "@/lib/request-error";
import { useUsageMonth } from "../api/use-usage-queries";
import { monthLabel, monthSubLabel, overBanner, shiftMonth } from "../lib/usage-view";
import type { UsageMetric } from "../types";
import { AlertsCard } from "./alerts-card";
import { AllowanceCard } from "./allowance-card";
import { Breakdowns } from "./breakdowns";
import { PAGE_FRAME } from "./classes";
import { DailyChart } from "./daily-chart";
import { HistoryCard } from "./history-card";
import { MetricCards } from "./metric-cards";
import { OverBanner } from "./over-banner";
import { PlanFitCard } from "./plan-fit-card";
import { TipsCard } from "./tips-card";
import { UsageHeader } from "./usage-header";

/** /agency/usage: what the agency used this month and before, against its plan's allowances. Owner only. */
export function UsagePage() {
  const currentMonth = londonDayKey(new Date()).slice(0, 7);
  const [monthsBack, setMonthsBack] = useState(0);
  const [selected, setSelected] = useState<UsageMetric>("whatsapp");
  const month = shiftMonth(currentMonth, -monthsBack);
  const query = useUsageMonth(monthsBack === 0 ? undefined : month);
  const data = query.data;
  const metric = data?.metrics.find((m) => m.metric === selected);
  const banner = data ? overBanner(data) : null;

  return (
    <div className={PAGE_FRAME} data-testid="usage-page">
      <UsageHeader
        // The server's month once it has answered; the asked-for one while another month is loading.
        monthLabel={monthLabel(data && !query.isPlaceholderData ? data.month : month)}
        monthSub={data && !query.isPlaceholderData ? monthSubLabel(data) : ""}
        canGoBack={monthsBack < USAGE_MONTHS_BACK}
        canGoForward={monthsBack > 0}
        onPrevious={() => setMonthsBack((n) => Math.min(USAGE_MONTHS_BACK, n + 1))}
        onNext={() => setMonthsBack((n) => Math.max(0, n - 1))}
      />
      {query.isError ? (
        <div className="rounded-[18px] border border-[#FECACA] bg-[#FEF2F2] p-6 text-[#B91C1C]" role="alert" data-testid="usage-error">
          {requestErrorMessage(query.error, "Your usage couldn't be loaded.")}{" "}
          <button type="button" className="cursor-pointer font-semibold underline" onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      ) : null}
      {!data || !metric ? (
        query.isError ? null : <p className="py-16 text-center text-[#4B5563]">Loading your usage...</p>
      ) : (
        <>
          {banner ? <OverBanner banner={banner} onSee={setSelected} /> : null}
          <MetricCards data={data} selected={selected} onSelect={setSelected} />
          <div className="flex flex-wrap items-start gap-5">
            <div className="flex min-w-0 flex-[2_1_640px] flex-col gap-5">
              <DailyChart data={data} metric={metric} />
              <Breakdowns data={data} metric={metric} />
              <HistoryCard currentMonth={currentMonth} />
            </div>
            <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-5">
              <PlanFitCard />
              <TipsCard metric={selected} />
              <AlertsCard />
              <AllowanceCard data={data} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
