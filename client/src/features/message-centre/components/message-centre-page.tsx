import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { useMessageCentreOverview } from "../api/use-overview";
import { buildHeroTiles } from "../lib/hero-tiles";
import { DEFAULT_TAB, TAB_IDS, TAB_LABELS, tabCount, tabFromSearch } from "../lib/tabs";
import { DirtyGuardProvider, useDiscardGuard } from "../state/dirty-guard";
import { TabNavigationContext } from "../state/tab-navigation";
import type { MessageTabId } from "../types";
import { PAGE_FRAME } from "./classes";
import { Hero } from "./hero";
import { TabList } from "./tab-list";

// The tab packages replace the files behind these four index files; nothing here changes.
const TemplatesTab = lazy(() => import("./templates").then((m) => ({ default: m.TemplatesTab })));
const QuoteTab = lazy(() => import("./quote").then((m) => ({ default: m.QuoteTab })));
const UpdatesTab = lazy(() => import("./updates").then((m) => ({ default: m.UpdatesTab })));
const AutomaticTab = lazy(() => import("./automatic").then((m) => ({ default: m.AutomaticTab })));

function TabSlot({ id }: { id: MessageTabId }) {
  switch (id) {
    case "templates":
      return <TemplatesTab />;
    case "quote":
      return <QuoteTab />;
    case "updates":
      return <UpdatesTab />;
    case "automatic":
      return <AutomaticTab />;
  }
}

function initialTab(): MessageTabId {
  return typeof window === "undefined" ? DEFAULT_TAB : tabFromSearch(window.location.search);
}

function PageBody() {
  const overview = useMessageCentreOverview();
  const guard = useDiscardGuard();
  const [active, setActive] = useState<MessageTabId>(initialTab);

  const goToTab = useCallback(
    (id: MessageTabId) => {
      if (id === active) return;
      guard(() => {
        setActive(id);
        const url = new URL(window.location.href);
        url.searchParams.set("tab", id);
        window.history.replaceState(window.history.state, "", url);
      });
    },
    [active, guard],
  );

  const navigation = useMemo(() => ({ active, goToTab }), [active, goToTab]);
  const tiles = useMemo(() => buildHeroTiles(overview.data), [overview.data]);
  const tabs = useMemo(
    () => TAB_IDS.map((id) => ({ id, label: TAB_LABELS[id], count: tabCount(id, overview.data) })),
    [overview.data],
  );

  return (
    <TabNavigationContext.Provider value={navigation}>
      <Hero
        tiles={tiles}
        notice={
          overview.isError ? (
            <>
              We couldn&rsquo;t load these numbers just now.{" "}
              <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[#FBBF24] underline" onClick={() => void overview.refetch()}>
                Try again
              </button>
            </>
          ) : null
        }
      />
      <TabList tabs={tabs} active={active} onSelect={goToTab} ariaLabel="Message types" />
      <div role="tabpanel" id={`mc-panel-${active}`} aria-labelledby={`mc-tab-${active}`} className="flex min-w-0 flex-col gap-[22px]">
        <Suspense
          fallback={
            <div className="flex items-center gap-2 text-[13px] text-[#4B5563]" role="status">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading
            </div>
          }
        >
          <TabSlot id={active} />
        </Suspense>
      </div>
    </TabNavigationContext.Provider>
  );
}

/** /agency/messages: hero, tabs and the four tab slots. Sits inside the app shell. */
export function MessageCentrePage() {
  return (
    <DirtyGuardProvider>
      <div className={PAGE_FRAME} data-testid="message-centre-page">
        <PageBody />
      </div>
    </DirtyGuardProvider>
  );
}
