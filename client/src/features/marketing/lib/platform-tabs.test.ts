import { describe, expect, it } from "vitest";
import { DEFAULT_PLATFORM_TAB, PLATFORM_TABS, isTabActive, platformTabStates, visiblePanelIds, type PlatformTabId } from "./platform-tabs";

const IDS: PlatformTabId[] = PLATFORM_TABS.map((tab) => tab.id);

describe("platform tour tabs", () => {
  it("has the design's five tabs in order", () => {
    expect(PLATFORM_TABS.map((tab) => tab.label)).toEqual(["Dashboard", "Quotes", "Travana Inbox", "Social Posts", "Client app"]);
    expect(IDS).toEqual(["dash", "quote", "inbox", "social", "app"]);
  });

  it("starts on the Dashboard", () => {
    expect(DEFAULT_PLATFORM_TAB).toBe("dash");
    expect(platformTabStates(DEFAULT_PLATFORM_TAB).find((tab) => tab.selected)?.label).toBe("Dashboard");
  });

  it("selects exactly the tab that was picked", () => {
    for (const id of IDS) {
      const selected = platformTabStates(id).filter((tab) => tab.selected);
      expect(selected.map((tab) => tab.id)).toEqual([id]);
      expect(isTabActive(id, id)).toBe(true);
    }
  });

  it("shows exactly one panel whichever tab is active", () => {
    for (const id of IDS) {
      expect(visiblePanelIds(id)).toEqual([id]);
    }
  });
});
