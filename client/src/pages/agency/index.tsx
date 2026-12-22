import { Switch, Route, Redirect } from "wouter";
import AgencyProfilePage from "./profile";
import AgencyBranchesPage from "./branches";
import AgencyBranchDetailPage from "./branch-detail";
import AgencyHomeworkersPage from "./homeworkers";
import AgencyTeamPage from "./team";
import AgencyTeamInvitePage from "./team-invite";
import AgencyDeparturesPage from "./departures";
import AgencyBalancesPage from "./balances";
import AgencyIntegrationsPage from "./integrations";
import AgencyMessagesPage from "./messages";
import AgencyBillingPage from "./billing";
import AgencyUsagePage from "./usage";
import AgencyTargetsPage from "./targets";
import AgencyForwardsPage from "./forwards";
import AgencyLeaderboardPage from "./leaderboard";
import AgencyTravelDataPage from "./travel-data";
import AgencyTextsPage from "./texts";
import AgencyAuditPage from "./audit";
import AgencyTourOperatorsPage from "./tour-operators";

export default function AgencyPage() {
  return (
    <Switch>
      <Route path="/agency" component={() => <Redirect to="/agency/profile" />} />
      <Route path="/agency/profile" component={AgencyProfilePage} />
      <Route path="/agency/branding" component={() => <Redirect to="/agency/profile" />} />
      <Route path="/agency/branches" component={AgencyBranchesPage} />
      <Route path="/agency/branches/:branchId" component={AgencyBranchDetailPage} />
      <Route path="/agency/homeworkers" component={AgencyHomeworkersPage} />
      <Route path="/agency/departures" component={AgencyDeparturesPage} />
      <Route path="/agency/balances" component={AgencyBalancesPage} />
      {/* The old Balances tab moved to its own page; the shop in ?branchId= is kept. */}
      <Route path="/agency/departures/balances" component={() => <Redirect to={`/agency/balances${window.location.search}`} />} />
      <Route path="/agency/team/invite" component={AgencyTeamInvitePage} />
      <Route path="/agency/team" component={AgencyTeamPage} />
      <Route path="/agency/messaging" component={() => <Redirect to="/agency/integrations" />} />
      <Route path="/agency/integrations" component={AgencyIntegrationsPage} />
      <Route path="/agency/messages" component={AgencyMessagesPage} />
      <Route path="/agency/billing" component={AgencyBillingPage} />
      <Route path="/agency/usage" component={AgencyUsagePage} />
      <Route path="/agency/targets" component={AgencyTargetsPage} />
      <Route path="/agency/targets/:rest*" component={AgencyTargetsPage} />
      <Route path="/agency/forwards" component={AgencyForwardsPage} />
      <Route path="/agency/leaderboard" component={AgencyLeaderboardPage} />
      <Route path="/agency/templates" component={() => <Redirect to="/agency/messages" />} />
      {/* The old Reference data placeholder became the Travel data page. */}
      <Route path="/agency/data" component={() => <Redirect to="/agency/travel-data" />} />
      <Route path="/agency/travel-data" component={AgencyTravelDataPage} />
      <Route path="/agency/texts" component={AgencyTextsPage} />
      <Route path="/agency/audit" component={AgencyAuditPage} />
      <Route path="/agency/tour-operators" component={AgencyTourOperatorsPage} />
      {/* Supplier Scrapers moved to the Super Admin area (/platform-admin/supplier-scrapers). */}
      <Route path="/agency/supplier-scrapers" component={() => <Redirect to="/" />} />
      <Route component={() => <Redirect to="/agency/profile" />} />
    </Switch>
  );
}
