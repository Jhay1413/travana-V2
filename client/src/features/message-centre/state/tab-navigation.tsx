import { createContext, useContext } from "react";
import type { MessageTabId } from "../types";

interface TabNavigationValue {
  active: MessageTabId;
  /** Switches tab, asking "Discard your changes?" first when something is unsaved. */
  goToTab: (id: MessageTabId) => void;
}

export const TabNavigationContext = createContext<TabNavigationValue | null>(null);

/** For tabs that link to another tab ("Edit it in WhatsApp templates"). */
export function useTabNavigation(): TabNavigationValue {
  const value = useContext(TabNavigationContext);
  if (!value) throw new Error("useTabNavigation must be used inside MessageCentrePage");
  return value;
}
