import { useEffect, useState } from "react";
import { leavesPage } from "../lib/profile-view";

/**
 * While there are unsaved changes: the browser warns before closing or reloading, and an in-app
 * link is held until the user chooses. wouter has no blocker and navigates with history.pushState,
 * so that is what is held. The browser's own Back button is not covered.
 */
export function useLeaveGuard(dirty: boolean) {
  const [pending, setPending] = useState<(() => void) | null>(null);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);

    const original = window.history.pushState;
    let active = true;
    const guarded: History["pushState"] = (data, unused, url) => {
      const go = () => original.call(window.history, data, unused, url);
      if (active && leavesPage(window.location.href, url)) setPending(() => go);
      else go();
    };
    window.history.pushState = guarded;

    return () => {
      active = false;
      window.removeEventListener("beforeunload", warn);
      if (window.history.pushState === guarded) window.history.pushState = original;
    };
  }, [dirty]);

  return {
    open: pending !== null,
    stay: () => setPending(null),
    leave: () => {
      const go = pending;
      setPending(null);
      go?.();
    },
  };
}
