import { describe, expect, it } from "vitest";
import { HUB_ANCHOR_ID, MARKETING_LINKS, OPERATORS_ANCHOR_ID, STORY_ANCHOR_ID } from "./marketing-links";

describe("marketing links", () => {
  it("points the design's own pages at the three marketing routes", () => {
    expect(MARKETING_LINKS.home).toBe("/");
    expect(MARKETING_LINKS.platform).toBe("/platform");
    expect(MARKETING_LINKS.pricing).toBe("/pricing");
    expect(MARKETING_LINKS.story).toBe("/#story");
  });

  it("sends Log in to the sign-in page", () => {
    expect(MARKETING_LINKS.login).toBe("/login");
  });

  it("sends every Join button to the agency sign-up page", () => {
    expect(MARKETING_LINKS.joinHub).toBe("/signup");
    expect(MARKETING_LINKS.bookDemo).toBe("/signup");
    expect(MARKETING_LINKS.startPlan).toBe("/signup");
    expect(MARKETING_LINKS.startAgency).toBe("/signup");
  });

  it("sends the Hub pages the design links to (not built) to the sections on Home", () => {
    expect(MARKETING_LINKS.hubAgents).toBe("/#hub");
    expect(MARKETING_LINKS.hubOperators).toBe("/#operators");
    expect(HUB_ANCHOR_ID).toBe("hub");
    expect(OPERATORS_ANCHOR_ID).toBe("operators");
    expect(STORY_ANCHOR_ID).toBe("story");
  });

  it("keeps the footer placeholders as #", () => {
    expect(MARKETING_LINKS.contact).toBe("#");
    expect(MARKETING_LINKS.privacy).toBe("#");
  });

  it("only holds in-app paths or placeholders (no .dc.html file names)", () => {
    for (const target of Object.values(MARKETING_LINKS)) {
      expect(target.startsWith("/") || target === "#").toBe(true);
      expect(target).not.toContain(".html");
    }
  });
});
