import { AgencyTargetsPage } from "@/features/targets";

/** /agency/targets and its sub-routes (agents, shops, homeworkers pick the grid view; any other old path such as allocate shows the page as normal). Owner / admin only (the route guard). */
export default function AgencyTargetsRoute() {
  return <AgencyTargetsPage />;
}
