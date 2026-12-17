import { Link, useSearch } from "wouter";
import { ChevronRight } from "lucide-react";
import { useCurrentOrganization } from "@/features/organization/api/use-organization-queries";
import { useRole } from "@/hooks/use-role";
import { useDepartureFacets } from "../api/use-departures";
import { londonLongDate } from "../lib/day-labels";
import { branchFromSearch, breadcrumbRoot } from "../lib/tabs";
import { useCheckHandler } from "../state/use-check-handler";
import { useResyncPagesOnce } from "../state/use-list-paging";
import { ListError } from "./shared/list-bits";
import { TicketsList } from "./tickets/tickets-list";

/** /agency/departures: the Tickets list behind the dashboard card (balances moved to /agency/balances). */
export function DeparturesPage() {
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
            Departures
          </span>
        </nav>
        <div>
          <h1 className="text-[22px] font-semibold leading-tight xl:text-2xl" data-testid="text-departures-title">
            Departures
          </h1>
          <p className="mt-1 text-[13px] text-social-muted xl:text-[14px]" data-testid="text-departures-subline">
            {subline}
          </p>
        </div>
      </div>

      <div id="departures-panel">
        {facetsError && !facets ? <ListError error={error} /> : <TicketsList branchId={branchId} facets={facets} onCheck={onCheck} />}
      </div>
    </div>
  );
}
