import { lazy, Suspense, useEffect } from "react";
import { Switch, Route, useLocation, Redirect } from "wouter";
import { queryClient } from "@/api/queryClient";
import { authKeys } from "@/hooks/queries/use-auth-queries";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/use-auth";
import { useAuthStatus, useAuthStore } from "@/stores/auth-store";
import { useCurrentUser } from "@/hooks/queries";
import { routeForSession } from "@/config/deal-finder-access";
import { peekAuthNotice } from "@/lib/auth-notice";
import { LOGIN_PATH, staffRouteFor } from "@/lib/staff-route";
import { useAuthSync } from "@/hooks/use-auth-sync";
import { useRole } from "@/hooks/use-role";
import { BrandingApplier } from "@/components/branding-applier";
// Deep import, not the billing barrel: the barrel re-exports the whole Billing page, which has its own lazy chunk.
import { BillingLockGate } from "@/features/billing/components/billing-lock-gate";
import { AppLayout } from "@/components/layout/app-layout";
import { RoleRoute } from "@/components/role-route";
import { ADMIN_MENU_ROLES, MenuModeProvider, useMenuMode } from "@/components/layout/menu-mode-context";
// EmailInbox lives in components/ (not pages/) — kept as a static import.
import EmailInbox from "@/features/email/components/email-inbox";
// PortalPinGate is a named export used as a layout wrapper — kept static.
import { PortalPinGate } from "@/pages/portal/portal-pin-gate";
import { PortalThemeProvider } from "@/features/portal";
import { Loader2 } from "lucide-react";
import type { OrgRole } from "@/types/auth/auth.types";
import { env, portalHref, staffHref } from "@/config/env";
import { hostGuardAction, safeHostChangeTarget } from "@/config/hosts";
import { canRunOnboarding, onboardingRedirectFor, shouldHoldForOnboarding, useOnboardingGate } from "@/features/onboarding";

// ── Lazy page imports ──────────────────────────────────────────────────────────
const NotFound = lazy(() => import("@/pages/not-found"));
const ForbiddenPage = lazy(() => import("@/pages/forbidden"));
const MarketingHomePage = lazy(() => import("@/pages/marketing/home"));
const MarketingPlatformPage = lazy(() => import("@/pages/marketing/platform"));
const MarketingPricingPage = lazy(() => import("@/pages/marketing/pricing"));
const LoginPage = lazy(() => import("@/pages/login"));
const SignupAgencyPage = lazy(() => import("@/pages/signup-agency"));
const OnboardingRoute = lazy(() => import("@/pages/onboarding"));
const WelcomeTeamPage = lazy(() => import("@/pages/welcome-team"));
const AgencyPage = lazy(() => import("@/pages/agency"));
const PlatformAdminDashboard = lazy(() => import("@/pages/platform-admin/dashboard"));
const PlatformAdminPage = lazy(() => import("@/pages/platform-admin/index"));
const PlatformAdminOrgPage = lazy(() => import("@/pages/platform-admin/org"));
const PlatformAdminUsersPage = lazy(() => import("@/pages/platform-admin/users"));
const PlatformAdminAuditPage = lazy(() => import("@/pages/platform-admin/audit"));
const PlatformAdminUsagePage = lazy(() => import("@/pages/platform-admin/usage"));
const PlatformAdminSupplierScrapersPage = lazy(() => import("@/pages/platform-admin/supplier-scrapers"));
const PlatformAdminCatalogueChangesPage = lazy(() => import("@/pages/platform-admin/catalogue-changes"));
const PlatformAdminPlansPage = lazy(() => import("@/pages/platform-admin/plans"));
const PlatformAdminGrokBotPage = lazy(() => import("@/pages/platform-admin/grok-bot"));
const ReferralAgentDashboard = lazy(() => import("@/pages/referral-agent"));
const PublicQuotePage = lazy(() => import("@/pages/public-quote"));
const AgentOverviewPage = lazy(() => import("@/pages/agent-overview"));
const AgentStatsPage = lazy(() => import("@/pages/agent-stats"));
const BranchOverviewPage = lazy(() => import("@/pages/branch-overview"));
const OrganizationOverviewPage = lazy(() => import("@/pages/organization-overview"));
const DailyBriefPage = lazy(() => import("@/pages/daily-brief"));
const AgentBriefPage = lazy(() => import("@/pages/agent-brief"));
const ClientsPage = lazy(() => import("@/pages/clients"));
const ClientsListPage = lazy(() => import("@/pages/clients-list"));
const ClientDuplicatesPage = lazy(() => import("@/pages/client-duplicates"));
const ClientPage = lazy(() => import("@/pages/client"));
const DealRedirectPage = lazy(() => import("@/pages/deal-redirect"));
const TicketsPage = lazy(() => import("@/pages/tickets"));
const TicketDetailPage = lazy(() => import("@/pages/tickets/ticket"));
const AdminImportPage = lazy(() => import("@/pages/admin-import"));
const AdminLookupPage = lazy(() => import("@/pages/admin-lookup"));
const SettingsLookupPage = lazy(() => import("@/pages/settings-lookup"));
const SettingsTravelDataPage = lazy(() => import("@/pages/settings-travel-data"));
const ToolsPage = lazy(() => import("@/pages/tools"));
const ImageUpscalePage = lazy(() => import("@/pages/image-upscale"));
const BookingsPage = lazy(() => import("@/pages/bookings"));
const ReportsPage = lazy(() => import("@/pages/reports"));
const PipelinePage = lazy(() => import("@/pages/pipeline"));
const ChatPage = lazy(() => import("@/pages/chat"));
const MyStatementPage = lazy(() => import("@/pages/my-statement"));
const MyTargetsPage = lazy(() => import("@/pages/my-targets"));
const ConversationsPage = lazy(() => import("@/pages/conversations"));
const HubPage = lazy(() => import("@/pages/hub"));
const SocialPostsPage = lazy(() => import("@/pages/social-posts"));
const CommunityPostsPage = lazy(() => import("@/pages/community-posts"));
const DealFinderRoute = lazy(() => import("@/pages/community-posts/deal-finder"));
const PlatformAdminCommunityPostsPage = lazy(() => import("@/pages/platform-admin/community-posts"));
const SocialPostsCalendarPage = lazy(() => import("@/pages/social-posts/calendar"));
const SocialPostsSettingsPage = lazy(() => import("@/pages/social-posts/settings"));
const SocialQuotePage = lazy(() => import("@/pages/social-quote"));
const DestinationGuruPage = lazy(() => import("@/pages/destination-guru"));
const SmsCenterPage = lazy(() => import("@/pages/sms-center"));
const HrPage = lazy(() => import("@/pages/hr"));
const HrV2Page = lazy(() => import("@/pages/hr-v2"));
const BranchTargetsPage = lazy(() => import("@/pages/branch-targets"));
const TripExplorerPage = lazy(() => import("@/pages/trip-explorer"));
const MyProfilePage = lazy(() => import("@/pages/my-profile"));
const FeedbackPage = lazy(() => import("@/pages/feedback"));
const ForgotPasswordPage = lazy(() => import("@/pages/forgot-password"));
const ResetPasswordPage = lazy(() => import("@/pages/reset-password"));
const VerifyEmailPendingPage = lazy(() => import("@/pages/verify-email-pending"));
const AcceptInvitePage = lazy(() => import("@/pages/accept-invite"));
const TravanaRouter = lazy(() => import("@/pages/travana"));
const CruiseQuotePreviewPage = lazy(() => import("@/pages/cruise-quote-preview"));
// Portal pages
const PortalLoginPage = lazy(() => import("@/pages/portal/portal-login"));
const PortalHomePage = lazy(() => import("@/pages/portal/portal-home"));
const PortalDealsPage = lazy(() => import("@/pages/portal/portal-deals"));
const PortalMessagesPage = lazy(() => import("@/pages/portal/portal-messages"));
const PortalQuoteViewPage = lazy(() => import("@/pages/portal/portal-quote-view"));
const PortalBookingViewPage = lazy(() => import("@/pages/portal/portal-booking-view"));
const PortalTagsPage = lazy(() => import("@/pages/portal/portal-tags"));
const PortalReferralsPage = lazy(() => import("@/pages/portal/portal-referrals"));
const PortalQuotesPage = lazy(() => import("@/pages/portal/portal-quotes"));
const PortalBookingsPage = lazy(() => import("@/pages/portal/portal-bookings"));
const PortalAccountPage = lazy(() => import("@/pages/portal/portal-account"));
const PortalLegacyRedirect = lazy(() => import("@/pages/portal/portal-redirect"));
// ──────────────────────────────────────────────────────────────────────────────

const ALL_ROLES: OrgRole[] = [
  "platform_admin",
  "org_admin",
  "branch_manager",
  "agent",
  "homeworker",
  "referral_agent",
];
import { INBOX_SOCIAL_ROLES, MY_TARGETS_ROLES, SOCIAL_ROLES } from "@/config/homeworker-access";

/** The retired standalone quote / booking / enquiry URLs; each redirects to the client page layout. */
function legacyDealRoute(kind: "quote" | "booking" | "enquiry", idParam: string) {
  return function LegacyDealRoute(params: Record<string, string | undefined>) {
    return <DealRedirectPage kind={kind} dealId={params[idParam] ?? ""} clientId={params.clientId} />;
  };
}
const LegacyQuoteRoute = legacyDealRoute("quote", "quoteId");
const LegacyBookingRoute = legacyDealRoute("booking", "quoteId");
const LegacyEnquiryRoute = legacyDealRoute("enquiry", "enquiryId");

const STAFF_ROLES: OrgRole[] = ["platform_admin", "org_admin", "branch_manager", "agent", "homeworker"];
// Client pages (client list/details + deal drill-downs) are also open to
// social media managers, who get org-wide read access to client deal history.
const CLIENT_VIEW_ROLES: OrgRole[] = [...STAFF_ROLES, "social_media_manager"];
const MANAGER_ROLES: OrgRole[] = ["platform_admin", "org_admin", "branch_manager"];
const ADMIN_ROLES: OrgRole[] = ["platform_admin", "org_admin"];
const PLATFORM_ROLES: OrgRole[] = ["platform_admin"];
const REFERRAL_ROLES: OrgRole[] = ["referral_agent", "platform_admin"];

/** /settings/tour-operators: the catalogue for platform admins, a redirect to /agency/tour-operators for everyone else. */
function TourOperatorsCatalogueRoute() {
  const { orgRole } = useRole();
  if (!PLATFORM_ROLES.includes(orgRole)) return <Redirect to="/agency/tour-operators" />;
  // The lookup page reads its table from the :tableSlug param.
  return (
    <Route path="/settings/:tableSlug">
      <SettingsLookupPage />
    </Route>
  );
}

function LoadingScreen() {
  return (
    <div className="min-h-screen bg-black flex items-center justify-center">
      <div className="text-center">
        <Loader2 className="w-8 h-8 text-white/60 animate-spin mx-auto mb-4" />
        <p className="text-white/40 text-sm">Loading...</p>
      </div>
    </div>
  );
}

function AuthenticatedRouter() {
  const { orgRole } = useRole();
  const { mode } = useMenuMode();
  const [location] = useLocation();
  // On a reload the session is still loading: the persisted profile decides, so a deal finder never sees the agency layout.
  const { data: currentUser } = useCurrentUser();
  const storedUser = useAuthStore((s) => s.user);
  const dealFinderRoute = routeForSession(currentUser, storedUser) === "deal-finder";
  // Org admins whose onboarding is still pending land in the wizard instead of their home.
  const onboarding = useOnboardingGate();
  // Admin-eligible users default to the agent menu (see menu-mode-context), so
  // "/" lands them on the agent dashboard unless they've switched to admin —
  // otherwise they'd land on the agency dashboard with an agent sidebar.
  const isAdminMenuActive = ADMIN_MENU_ROLES.includes(orgRole) && mode === "admin";
  const homePath = onboarding.isPending
    ? "/onboarding"
    : orgRole === "referral_agent"
      ? "/referral-hub"
      : orgRole === "social_media_manager"
        ? "/social-posts"
        : isAdminMenuActive
          ? orgRole === "platform_admin"
            ? "/platform-admin"
            : "/agency/overview"
          : orgRole === "branch_manager"
            ? "/branch-overview"
            : "/agent-overview";

  // A deal finder belongs to no agency: its own shell, standalone like /hub, so no agency provider, stream or API call runs.
  if (dealFinderRoute) return <DealFinderRoute />;

  // Hard gate: a pending org admin can only reach the wizard (fails open on error/loading).
  if (shouldHoldForOnboarding(location, onboarding.isLoading)) return <LoadingScreen />;
  const onboardingRedirect = onboardingRedirectFor(location, onboarding);
  if (onboardingRedirect) return <Redirect to={onboardingRedirect} />;

  // The onboarding wizard has its own full-screen shell (icon rail), outside AppLayout.
  if (location === "/onboarding") {
    if (onboarding.isLoading) return <LoadingScreen />;
    return canRunOnboarding(orgRole) ? <OnboardingRoute /> : <ForbiddenPage />;
  }

  // TheHUB ships its own full-page shell (HubShell) and must NOT inherit the CRM
  // AppLayout chrome. Render it standalone — still auth-gated (we're inside
  // AuthenticatedRouter) and role-gated to staff, mirroring the /portal and
  // /travana early-returns above.
  if (location === "/hub" || location.startsWith("/hub/")) {
    return STAFF_ROLES.includes(orgRole) ? <HubPage /> : <ForbiddenPage />;
  }

  return (
    <AppLayout>
      <Switch>
        <Route path="/">{() => (onboarding.isLoading ? <LoadingScreen /> : <Redirect to={homePath} />)}</Route>
        <Route path="/welcome-team" component={WelcomeTeamPage} />
        <Route path="/forbidden" component={ForbiddenPage} />

        <RoleRoute path="/agent-overview" allow={STAFF_ROLES} component={AgentOverviewPage} />
        <RoleRoute path="/branch-overview" allow={MANAGER_ROLES} component={BranchOverviewPage} />
        <RoleRoute path="/agency/overview" allow={ADMIN_ROLES} component={OrganizationOverviewPage} />
        <RoleRoute path="/agency/daily-brief" allow={ADMIN_ROLES} component={DailyBriefPage} />
        <RoleRoute path="/agency/daily-brief/agents/:agentId" allow={ADMIN_ROLES} component={AgentBriefPage} />
        <RoleRoute path="/agents/:agentId" allow={MANAGER_ROLES} component={AgentStatsPage} />
        <RoleRoute path="/agents/:agentId/:tab" allow={MANAGER_ROLES} component={AgentStatsPage} />

        <RoleRoute path="/platform-admin/audit-log" allow={PLATFORM_ROLES} component={PlatformAdminAuditPage} />
        <RoleRoute path="/platform-admin/supplier-scrapers" allow={PLATFORM_ROLES} component={PlatformAdminSupplierScrapersPage} />
        <RoleRoute path="/platform-admin/catalogue-changes" allow={PLATFORM_ROLES} component={PlatformAdminCatalogueChangesPage} />
        <RoleRoute path="/platform-admin/community-posts" allow={PLATFORM_ROLES} component={PlatformAdminCommunityPostsPage} />
        <RoleRoute path="/platform-admin/plans" allow={PLATFORM_ROLES} component={PlatformAdminPlansPage} />
        <RoleRoute path="/platform-admin/grok-bot" allow={PLATFORM_ROLES} component={PlatformAdminGrokBotPage} />
        <RoleRoute path="/platform-admin/usage" allow={PLATFORM_ROLES} component={PlatformAdminUsagePage} />
        <RoleRoute path="/platform-admin/users" allow={PLATFORM_ROLES} component={PlatformAdminUsersPage} />
        <RoleRoute path="/platform-admin/organizations/:id" allow={PLATFORM_ROLES} component={PlatformAdminOrgPage} />
        <RoleRoute path="/platform-admin/organizations" allow={PLATFORM_ROLES} component={PlatformAdminPage} />
        <RoleRoute path="/platform-admin" allow={PLATFORM_ROLES} component={PlatformAdminDashboard} />
        <RoleRoute path="/referral-hub" allow={REFERRAL_ROLES} component={ReferralAgentDashboard} />

        <RoleRoute path="/agency/departures/balances" allow={MANAGER_ROLES} component={AgencyPage} />
        <RoleRoute path="/agency/departures" allow={MANAGER_ROLES} component={AgencyPage} />
        <RoleRoute path="/agency/balances" allow={MANAGER_ROLES} component={AgencyPage} />
        <RoleRoute path="/agency/integrations" allow={MANAGER_ROLES} component={AgencyPage} />
        <RoleRoute path="/agency/messages" allow={MANAGER_ROLES} component={AgencyPage} />
        <RoleRoute path="/agency/team/invite" allow={MANAGER_ROLES} component={AgencyPage} />
        <RoleRoute path="/agency/team" allow={MANAGER_ROLES} component={AgencyPage} />
        {/* Staff read the list; writes are enforced by the server. Above '/agency/*'. */}
        <RoleRoute path="/agency/tour-operators" allow={STAFF_ROLES} component={AgencyPage} />
        <RoleRoute path="/agency/*" allow={ADMIN_ROLES} component={AgencyPage} />
        <RoleRoute path="/agency" allow={ADMIN_ROLES} component={AgencyPage} />
        <RoleRoute path="/admin/import" allow={ADMIN_ROLES} component={AdminImportPage} />
        <RoleRoute path="/admin/lookup/:tableSlug" allow={PLATFORM_ROLES} component={AdminLookupPage} />
        <RoleRoute path="/tools/upscale" allow={CLIENT_VIEW_ROLES} component={ImageUpscalePage} />
        <RoleRoute path="/tools" allow={STAFF_ROLES} component={ToolsPage} />
        {/* The AI Assistant moved to the Super Admin area (an agency's page under All Agencies); old links go home. */}
        <Route path="/settings/bot">{() => <Redirect to="/" />}</Route>
        <Route path="/settings/knowledge-base">{() => <Redirect to="/" />}</Route>
        {/* Must stay above the '/settings/:tableSlug' catch-all below — Switch
            takes the first match, so the param route would swallow it. */}
        <RoleRoute path="/settings/client-duplicates" allow={ADMIN_ROLES} component={ClientDuplicatesPage} />
        {/* The global operator catalogue is curated by platform admins only; other staff
            with an old bookmark go to their own list. Social media managers and referral
            agents are still denied by the route guard. */}
        <RoleRoute path="/settings/tour-operators" allow={STAFF_ROLES} component={TourOperatorsCatalogueRoute} />
        {/* The editable Travel data page (Super Admin). Agency owners read it at /agency/travel-data. Above the catch-all. */}
        <RoleRoute path="/settings/travel-data" allow={PLATFORM_ROLES} component={SettingsTravelDataPage} />
        {/* Data Management is Super Admin only; agencies add entries from the forms. */}
        <RoleRoute path="/settings/:tableSlug" allow={PLATFORM_ROLES} component={SettingsLookupPage} />
        <RoleRoute path="/hr" allow={MANAGER_ROLES} component={HrPage} />
        <RoleRoute path="/hr-v2" allow={MANAGER_ROLES} component={HrV2Page} />
        <RoleRoute path="/branch/targets" allow={MANAGER_ROLES} component={BranchTargetsPage} />

        <RoleRoute path="/bookings" allow={MANAGER_ROLES} component={BookingsPage} />
        <RoleRoute path="/reports" allow={MANAGER_ROLES} component={ReportsPage} />

        <RoleRoute path="/clients" allow={CLIENT_VIEW_ROLES} component={ClientsListPage} />
        <RoleRoute path="/clients/all" allow={CLIENT_VIEW_ROLES} component={ClientsPage} />
        <RoleRoute path="/clients/:clientId" allow={CLIENT_VIEW_ROLES} component={ClientPage} />
        <RoleRoute path="/clients/:clientId/quotes/:quoteId" allow={CLIENT_VIEW_ROLES} component={LegacyQuoteRoute} />
        <RoleRoute path="/quotes/:quoteId" allow={CLIENT_VIEW_ROLES} component={LegacyQuoteRoute} />
        <RoleRoute path="/clients/:clientId/bookings/:quoteId" allow={CLIENT_VIEW_ROLES} component={LegacyBookingRoute} />
        <RoleRoute path="/bookings/:quoteId" allow={CLIENT_VIEW_ROLES} component={LegacyBookingRoute} />
        <RoleRoute path="/clients/:clientId/enquiries/:enquiryId" allow={CLIENT_VIEW_ROLES} component={LegacyEnquiryRoute} />
        <RoleRoute path="/enquiries/:enquiryId" allow={CLIENT_VIEW_ROLES} component={LegacyEnquiryRoute} />
        <RoleRoute path="/pipeline" allow={STAFF_ROLES} component={PipelinePage} />
        <RoleRoute path="/trip-explorer" allow={STAFF_ROLES} component={TripExplorerPage} />
        {/* Trip Explorer replaced the Opportunities page; old bookmarks land on it. */}
        <Route path="/opportunities">{() => <Redirect to="/trip-explorer" />}</Route>
        <RoleRoute path="/my-profile" allow={STAFF_ROLES} component={MyProfilePage} />
        <RoleRoute path="/chat" allow={STAFF_ROLES} component={ChatPage} />
        <RoleRoute path="/my-statement" allow={["homeworker"]} component={MyStatementPage} />
        <RoleRoute path="/my-targets" allow={MY_TARGETS_ROLES} component={MyTargetsPage} />
        <RoleRoute path="/conversations" allow={INBOX_SOCIAL_ROLES} component={ConversationsPage} />
        <RoleRoute path="/email" allow={STAFF_ROLES} component={EmailInbox} />
        <RoleRoute path="/destination-guru" allow={STAFF_ROLES} component={DestinationGuruPage} />
        <RoleRoute path="/sms-center" allow={STAFF_ROLES} component={SmsCenterPage} />
        <RoleRoute path="/social-posts" allow={SOCIAL_ROLES} component={SocialPostsPage} />
        <RoleRoute path="/community-posts" allow={SOCIAL_ROLES} component={CommunityPostsPage} />
        <RoleRoute path="/social-posts/calendar" allow={SOCIAL_ROLES} component={SocialPostsCalendarPage} />
        <RoleRoute path="/social-posts/settings" allow={SOCIAL_ROLES} component={SocialPostsSettingsPage} />
        <RoleRoute path="/social-posts/quotes/:quoteId" allow={SOCIAL_ROLES} component={SocialQuotePage} />
        <RoleRoute path="/tickets" allow={STAFF_ROLES} component={TicketsPage} />
        <RoleRoute path="/tickets/:ticketId" allow={STAFF_ROLES} component={TicketDetailPage} />
        {/* /hub is handled standalone (outside AppLayout) above — TheHUB has its own shell. */}
        <RoleRoute path="/feedback" allow={ALL_ROLES} component={FeedbackPage} />

        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

/** The customer portal screens, behind the PIN gate and the agency theme. */
function PortalRoutes() {
  return (
    <PortalThemeProvider>
      <PortalPinGate>
        <Switch>
          <Route path="/portal/login" component={PortalLoginPage} />
          <Route path="/portal/tags" component={PortalTagsPage} />
          <Route path="/portal/quote/:token" component={PortalQuoteViewPage} />
          <Route path="/portal/booking/:id" component={PortalBookingViewPage} />
          <Route path="/portal/quotes" component={PortalQuotesPage} />
          <Route path="/portal/bookings" component={PortalBookingsPage} />
          {/* The short-lived Trips tab: its paths now redirect to the separate screens. */}
          <Route path="/portal/trips" component={PortalLegacyRedirect} />
          <Route path="/portal/trips/quotes" component={PortalLegacyRedirect} />
          <Route path="/portal/trips/bookings" component={PortalLegacyRedirect} />
          <Route path="/portal/account" component={PortalAccountPage} />
          <Route path="/portal/deals" component={PortalDealsPage} />
          <Route path="/portal/messages" component={PortalMessagesPage} />
          <Route path="/portal/referrals" component={PortalReferralsPage} />
          <Route path="/portal" component={PortalHomePage} />
          <Route path="/portal/:rest*" component={PortalHomePage} />
        </Switch>
      </PortalPinGate>
    </PortalThemeProvider>
  );
}

function PublicQuoteRoutes() {
  return (
    <Switch>
      <Route path="/view-quote/:token" component={PublicQuotePage} />
    </Switch>
  );
}

function isPortalPath(location: string): boolean {
  return location === "/portal" || location.startsWith("/portal/");
}

/** Everything on the main host (and on the only host when there is just one): staff session plumbing plus every page. */
function StaffHostRouter() {
  const { isLoading, isAuthenticated } = useAuth();
  const status = useAuthStatus();
  const [location] = useLocation();

  // On a 401, re-validate the session instead of hard-reloading the page. If the
  // session is gone, useCurrentUser resolves to null and the signed-out view renders;
  // if the 401 was resource-specific, the user stays put — no reload either way.
  useEffect(() => {
    const onUnauthorized = () => {
      queryClient.invalidateQueries({ queryKey: authKeys.all });
    };
    window.addEventListener("auth:unauthorized", onUnauthorized);
    return () => window.removeEventListener("auth:unauthorized", onUnauthorized);
  }, []);

  if (isPortalPath(location)) return <PortalRoutes />;

  if (location === "/travana" || location.startsWith("/travana/")) {
    return <TravanaRouter />;
  }

  if (location === "/cruise-quote-preview") {
    return <CruiseQuotePreviewPage />;
  }

  if (location.startsWith("/view-quote/")) return <PublicQuoteRoutes />;

  if (location === "/forgot-password") {
    return <ForgotPasswordPage />;
  }

  // The public marketing pages: the same for signed-in and signed-out visitors, so they come before the auth check.
  if (location === "/platform") return <MarketingPlatformPage />;
  if (location === "/pricing") return <MarketingPricingPage />;

  if (location === "/signup" || location === "/signup-agency") {
    return <SignupAgencyPage />;
  }

  if (location === "/verify-email") {
    return <VerifyEmailPendingPage />;
  }

  if (location === "/accept-invite") {
    return <AcceptInvitePage />;
  }

  if (location.startsWith("/reset-password")) {
    if (location === "/reset-password" || location === "/reset-password/") {
      window.location.href = "/forgot-password";
      return null;
    }
    return (
      <Switch>
        <Route path="/reset-password/:token" component={ResetPasswordPage} />
      </Switch>
    );
  }

  // /login waits for the confirmed session status; signed-out "/" is the marketing home (or /login when a session just
  // ended with a reason to show); any other signed-out path is a deep link and shows the sign-in form.
  const route = staffRouteFor({
    location,
    status,
    isLoading,
    isAuthenticated,
    hasAuthNotice: peekAuthNotice(typeof window === "undefined" ? null : window.sessionStorage) !== null,
  });
  if (route === "loading") return <LoadingScreen />;
  if (route === "redirect-home") return <Redirect to="/" />;
  if (route === "redirect-login") return <Redirect to={LOGIN_PATH} />;
  if (route === "home") return <MarketingHomePage />;
  if (route === "login") return <LoginPage />;

  return (
    <BillingLockGate>
      <BrandingApplier />
      <AuthenticatedRouter />
    </BillingLockGate>
  );
}

/**
 * The portal host: only customer pages ever render here, so none of the staff plumbing (the /api/auth/user session
 * check, the staff 401 listener) is mounted. The route guard below has already sent every other page to the staff host.
 */
function PortalHostRouter({ location }: { location: string }) {
  return isPortalPath(location) ? <PortalRoutes /> : <PublicQuoteRoutes />;
}

/**
 * Two-host set-up: before anything renders, a page that belongs to the other host is replaced with its address there
 * (nothing flashes); with one host (kind "single") this is a no-op and the old router runs as before.
 */
function AppRouter() {
  const [location] = useLocation();
  const action = hostGuardAction(env.hostKind, location, window.location.search);
  // A host change never goes to an address on the origin we are already on (that could only loop); then the page just renders.
  const target =
    action.type === "redirect"
      ? safeHostChangeTarget((action.host === "portal" ? portalHref : staffHref)(`${action.path}${window.location.hash}`), window.location.origin)
      : action.type === "same-host-path"
        ? `${action.path}${window.location.search}`
        : null;

  useEffect(() => {
    if (target) window.location.replace(target);
  }, [target]);

  if (target) return null;
  if (env.hostKind === "portal") return <PortalHostRouter location={location} />;
  return <StaffHostRouter />;
}

// Runs the single backend session validation and mirrors it into the auth store.
// Rendered once inside QueryClientProvider; renders nothing.
function AuthSync() {
  useAuthSync();
  return null;
}

function App() {
  // Warm the hottest route chunks shortly after first paint so navigating to
  // them doesn't hit a lazy-load (Suspense) spinner. import() is deduped by the
  // bundler, so this just primes the same chunks the lazy() imports use.
  useEffect(() => {
    // The portal host never shows staff pages, so their chunks are not worth fetching there.
    if (env.hostKind === "portal") return;
    const t = setTimeout(() => {
      void import("@/pages/agent-overview");
      void import("@/pages/clients");
      void import("@/pages/client");
      void import("@/pages/pipeline");
    }, 1500);
    return () => clearTimeout(t);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        {/* The staff session check calls /api/auth/user, which the portal host refuses. */}
        {env.hostKind !== "portal" && <AuthSync />}
        <MenuModeProvider>
          <Suspense fallback={<LoadingScreen />}>
            <AppRouter />
          </Suspense>
        </MenuModeProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;