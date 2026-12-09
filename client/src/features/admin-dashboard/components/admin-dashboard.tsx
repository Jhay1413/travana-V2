import { AlertCircle, Loader2 } from "lucide-react";
import { requestErrorStatus } from "@/lib/request-error";
import { Card } from "@/components/ui/card";
import { NoOrganisationCard } from "@/components/shared/no-organisation-card";
import { AdminSetupChecklist } from "@/features/onboarding";
import { useOrganizationOverviewStats } from "@/hooks/queries";
import { useExportTeamSales } from "../api/use-money-first";
import { useDashboardBranch } from "../state/use-dashboard-branch";
import { AlertStrip } from "./alert-strip";
import { BalancesCard } from "./balances-card";
import { DeparturesNextCard } from "./departures-next-card";
import { PageHead } from "./page-head";
import { ProfitSection } from "./profit-section";
import { ProfitTrendCard } from "./profit-trend-card";
import { TeamActivityCard } from "./team-activity-card";
import { TeamSalesCard } from "./team-sales-card";

const errorStatus = requestErrorStatus;

export function AdminDashboard() {
  const branch = useDashboardBranch();
  const { data, isLoading, isError, error, isPlaceholderData } = useOrganizationOverviewStats(branch.branchId);
  const exportCsv = useExportTeamSales(branch.branchId);

  // Full-page loader only when there is nothing to show; a branch switch keeps the
  // previous figures on screen (keepPreviousData) while the new ones load.
  if (isLoading && !data) {
    return (
      <div className="flex h-full min-h-[60vh] items-center justify-center" data-testid="organization-overview-loading">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading agency overview…
        </div>
      </div>
    );
  }

  if (isError && errorStatus(error) === 403) {
    // Platform admins with no organisation in context: keep the head, explain, render no widgets.
    return (
      <div className="text-compact -m-4 flex min-h-full min-w-0 flex-col gap-6 bg-social-page p-4 md:-m-6 md:p-6" data-testid="organization-overview-page">
        <PageHead showBranchSelect={false} branches={[]} selectedBranch={branch.selected} onBranchChange={branch.setBranch} />
        <NoOrganisationCard page="dashboard" testId="organization-overview-no-org" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <Card className="mx-auto mt-8 max-w-md p-6 text-center" data-testid="organization-overview-error">
        <AlertCircle className="mx-auto mb-2 h-6 w-6 text-status-failed-fg" aria-hidden />
        <h2 className="text-base font-semibold">Couldn't load agency overview</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {error instanceof Error ? error.message : "Please try again in a moment."}
        </p>
      </Card>
    );
  }

  return (
    <div
      className="text-compact -m-4 flex min-h-full min-w-0 flex-col gap-[22px] bg-social-page p-4 md:-m-6 md:p-6"
      data-testid="organization-overview-page"
    >
      <PageHead
        showBranchSelect={branch.showSelect}
        branches={branch.sortedBranches}
        selectedBranch={branch.selected}
        onBranchChange={branch.setBranch}
        onExport={() => exportCsv.mutate()}
        exporting={exportCsv.isPending}
      />

      <AdminSetupChecklist />

      <ProfitSection branchId={branch.branchId} monthTarget={data.kpis.monthTarget} monthName={data.kpis.currentMonthName} targetStale={isPlaceholderData} />
      <AlertStrip branchId={branch.branchId} />
      <TeamSalesCard branchId={branch.branchId} />
      <ProfitTrendCard branchId={branch.branchId} />

      <div className="flex flex-wrap items-start gap-[22px]" data-testid="row-departures-balances">
        <DeparturesNextCard branchId={branch.branchId} className="min-w-[min(100%,520px)] flex-[1.3_1_520px]" />
        <BalancesCard branchId={branch.branchId} className="min-w-[min(100%,380px)] flex-[1_1_380px]" />
      </div>

      <TeamActivityCard branchId={branch.branchId} />
    </div>
  );
}
