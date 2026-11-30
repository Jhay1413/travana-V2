/** The product tour switcher on the Platform page: five tabs, exactly one panel shown at a time. */
export const PLATFORM_TABS = [
  { id: "dash", label: "Dashboard" },
  { id: "quote", label: "Quotes" },
  { id: "inbox", label: "Travana Inbox" },
  { id: "social", label: "Social Posts" },
  { id: "app", label: "Client app" },
] as const;

export type PlatformTabId = (typeof PLATFORM_TABS)[number]["id"];

export const DEFAULT_PLATFORM_TAB: PlatformTabId = "dash";

export function isTabActive(active: PlatformTabId, id: PlatformTabId): boolean {
  return active === id;
}

/** The tabs with their selected flag, in display order. */
export function platformTabStates(active: PlatformTabId): { id: PlatformTabId; label: string; selected: boolean }[] {
  return PLATFORM_TABS.map((tab) => ({ id: tab.id, label: tab.label, selected: isTabActive(active, tab.id) }));
}

/** The ids of the panels that are shown: always exactly one. */
export function visiblePanelIds(active: PlatformTabId): PlatformTabId[] {
  return PLATFORM_TABS.filter((tab) => isTabActive(active, tab.id)).map((tab) => tab.id);
}
