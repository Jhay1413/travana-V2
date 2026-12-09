import { useState } from "react";
import { NoOrganisationCard } from "@/components/shared/no-organisation-card";
import { requestErrorCode, requestErrorStatus } from "@/lib/request-error";
import { useExportForwards, useForwardsOverview } from "../api/use-forwards";
import { resolveSelectedIndex } from "../lib/selection";
import { AgentsCard } from "./agents-card";
import { ForwardsChart } from "./forwards-chart";
import { ForwardsHero } from "./forwards-hero";
import { ForwardsSteps } from "./forwards-steps";
import { MonthDrawer } from "./month-drawer";
import { MonthTableCard } from "./month-table-card";
import { OperatorsCard } from "./operators-card";
import { UpcomingCard } from "./upcoming-card";

const PAGE = "text-compact -m-4 flex min-h-full min-w-0 flex-col gap-6 bg-social-page p-4 md:-m-6 md:px-8 md:pb-12 md:pt-7";
const NO_ORGANISATION_CODE = "NO_ORGANISATION";

export function ForwardsPage() {
  const overview = useForwardsOverview();
  const exportCsv = useExportForwards();
  const [now] = useState(() => new Date());
  // The selected month is kept by its key so a refetch after a month rollover keeps the same month selected.
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [showTarget, setShowTarget] = useState(true);
  const [drawerMonth, setDrawerMonth] = useState<string | null>(null);

  // A platform admin with no agency in context gets a 403 with this code; any other 403 shows the normal error note.
  if (overview.isError && requestErrorStatus(overview.error) === 403 && requestErrorCode(overview.error) === NO_ORGANISATION_CODE) {
    return (
      <div className={PAGE} data-testid="forwards-page">
        <NoOrganisationCard page="page" testId="forwards-no-org" />
      </div>
    );
  }

  const { data, isError, error } = overview;
  const months = data?.months ?? [];
  const selectedIndex = resolveSelectedIndex(months, selectedMonth);
  const select = (index: number) => setSelectedMonth(months[index]?.month ?? null);

  return (
    <div className={PAGE} data-testid="forwards-page">
      <ForwardsHero data={data} isError={isError} error={error} now={now} onExport={() => exportCsv.mutate()} exporting={exportCsv.isPending} />
      <ForwardsSteps data={data} isError={isError} error={error} />
      <ForwardsChart
        data={data}
        isError={isError}
        error={error}
        selectedIndex={selectedIndex}
        onSelect={select}
        showTarget={showTarget}
        onToggleTarget={() => setShowTarget((v) => !v)}
        onOpenMonth={setDrawerMonth}
      />
      <div className="flex flex-wrap items-start gap-[22px]" data-testid="forwards-row-soon-operators">
        {/* Mounted only once the overview has loaded, so a denied or no-organisation user makes one failing call. */}
        {data && <UpcomingCard onSeeAll={setDrawerMonth} />}
        <OperatorsCard data={data} isError={isError} error={error} />
      </div>
      <div className="flex flex-wrap items-start gap-[22px]" data-testid="forwards-row-table-agents">
        <MonthTableCard data={data} isError={isError} error={error} selectedIndex={selectedIndex} onSelect={select} />
        <AgentsCard data={data} isError={isError} error={error} />
      </div>
      <MonthDrawer month={drawerMonth} onClose={() => setDrawerMonth(null)} />
    </div>
  );
}
