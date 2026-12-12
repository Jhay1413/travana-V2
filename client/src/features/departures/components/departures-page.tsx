import { Link, useLocation, useSearch } from "wouter";
import { ChevronRight } from "lucide-react";
import { useCurrentOrganization } from "@/features/organization/api/use-organization-queries";
import { useRole } from "@/hooks/use-role";
import { useDepartureFacets } from "../api/use-departures";
import { londonLongDate } from "../lib/day-labels";
import { branchFromSearch, breadcrumbRoot, tabCounts, tabFromPath, tabPath } from "../lib/tabs";
import { useCheckHandler } from "../state/use-check-handler";
import { useResyncPagesOnce } from "../state/use-list-paging";
import { BalancesList } from "./balances/balances-list";
import { DeparturesTabs } from "./departures-tabs";
import { ListError } from "./shared/list-bits";
import { TicketsList } from "./tickets/tickets-list";

/** /agency/departures and /agency/departures/balances: the full lists behind the dashboard card. */
export function DeparturesPage() {
  const [path, navigate] = useLocation();
  const tab = tabFromPath(path);
  const { orgRole } = useRole();
  const { data: org } = useCurrentOrganization();
  // The dashboard's "Open balances list" carries the shop picked in its header as ?branchId=<id>.
  const search = useSearch();
  const branchId = branchFromSearch(search);
  const { data: facets, isError: facetsError, error, isPlaceholderData: facetsStale, isFetching: facetsFetching } = useDepartureFacets(branchId);
  useResyncPagesOnce(branchId ?? "", facets !== undefined && !facetsStale && !facetsFetching);
  const onCheck = useCheckHandler();

  const root = breadcrumbRoot(orgRole === "org_admin" || orgRole === "platform_admin");
  const date = londonLongDate();
  const subline = [org?.name, date, "Ticks save straight away and everyone sees the same list"].filter(Boolean).join(" · ");

  return (
    <div className="text-compact -m-4 flex min-h-full min-w-0 flex-col gap-5 bg-social-page p-4 md:-m-6 md:p-6" data-testid="departures-page">
      <div className="flex flex-col gap-2">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-[13px] text-social-muted xl:text-[14px]" data-testid="departures-breadcrumb">
          <Link href={root.href} className="font-medium text-social-navy hover:underline">
            {root.label}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          <span aria-current="page" className="font-semibold text-foreground">
            Departures and balances
          </span>
        </nav>
        <div>
          <h1 className="text-[22px] font-semibold leading-tight xl:text-2xl" data-testid="text-departures-title">
            Departures and balances
          </h1>
          <p className="mt-1 text-[13px] text-social-muted xl:text-[14px]" data-testid="text-departures-subline">
            {subline}
          </p>
        </div>
      </div>

      <DeparturesTabs tab={tab} counts={facets ? tabCounts(facets) : null} onChange={(t) => navigate(`${tabPath(t)}${branchId ? `?branchId=${branchId}` : ""}`)} />

      <div id="departures-panel" role="tabpanel" aria-labelledby={`departures-tab-${tab}`}>
        {facetsError && !facets ? (
          <ListError error={error} />
        ) : tab === "tickets" ? (
          <TicketsList branchId={branchId} facets={facets} onCheck={onCheck} />
        ) : (
          <BalancesList branchId={branchId} facets={facets} onCheck={onCheck} />
        )}
      </div>
    </div>
  );
}
