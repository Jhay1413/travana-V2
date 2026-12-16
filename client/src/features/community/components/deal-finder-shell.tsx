import { LogOut } from "lucide-react";
import { Redirect, Route, Switch } from "wouter";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { DEAL_FINDER_HOME } from "../lib/deal-finder-home";
import { DealFinderPage } from "./deal-finder-page";

/**
 * The whole app for a deal finder: a header and Community Posts, nothing else. A deal finder belongs to no agency,
 * so none of the agency shell runs here (no sidebar, realtime stream, notifications, chat widget or inbox provider);
 * every one of those calls an agency API that would refuse them.
 */
export function DealFinderShell() {
  const { user, logout, isLoggingOut } = useAuth();
  const name = user?.name || user?.email || "Deal finder";

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F6F8] dark:bg-background" data-testid="deal-finder-shell">
      <header className="flex h-14 shrink-0 items-center gap-3 bg-[#2E3D50] px-4 md:px-6">
        <img src="/Travana-Platform-Logo-White.png" alt="Travana" className="h-7 w-auto max-w-full object-contain" />
        <span className="flex-1" />
        <span className="max-w-[220px] truncate text-sm font-medium text-white" data-testid="text-deal-finder-name">
          {name}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isLoggingOut}
          onClick={() => logout()}
          className="gap-2 text-white hover:bg-white/10 hover:text-white"
          data-testid="button-deal-finder-signout"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </Button>
      </header>
      <main className="min-w-0 flex-1 p-4 md:p-6">
        <Switch>
          <Route path={DEAL_FINDER_HOME} component={DealFinderPage} />
          <Route>{() => <Redirect to={DEAL_FINDER_HOME} />}</Route>
        </Switch>
      </main>
    </div>
  );
}
