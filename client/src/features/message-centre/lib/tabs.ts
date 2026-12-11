import type { MessageCentreOverview, MessageTabId } from "../types";

export const TAB_IDS: readonly MessageTabId[] = ["templates", "quote", "updates", "automatic"];

export const TAB_LABELS: Record<MessageTabId, string> = {
  templates: "WhatsApp templates",
  quote: "Quote link message",
  updates: "General updates",
  automatic: "Automatic messages",
};

export const DEFAULT_TAB: MessageTabId = "templates";

/** Reads `?tab=` from the address, falling back to the first tab. */
export function tabFromSearch(search: string): MessageTabId {
  const value = new URLSearchParams(search).get("tab");
  return TAB_IDS.find((id) => id === value) ?? DEFAULT_TAB;
}

/** The small count after each tab label; empty until the overview has loaded. */
export function tabCount(id: MessageTabId, overview: MessageCentreOverview | undefined): string | null {
  if (!overview) return null;
  if (id === "templates") return overview.templates ? String(overview.templates.total) : null;
  if (id === "automatic") return `${overview.automatic.on} on`;
  return null;
}
