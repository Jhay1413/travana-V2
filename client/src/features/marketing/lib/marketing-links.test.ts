import { describe, expect, it } from "vitest";
import { HUB_ANCHOR_ID, HUB_SITE_URL, MARKETING_LINKS, OPERATORS_ANCHOR_ID, STORY_ANCHOR_ID, isExternalHref } from "./marketing-links";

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

  it("sends the platform's Join buttons to the agency sign-up page", () => {
    expect(MARKETING_LINKS.bookDemo).toBe("/signup");
    expect(MARKETING_LINKS.startPlan).toBe("/signup");
    expect(MARKETING_LINKS.startAgency).toBe("/signup");
  });

  it("sends every Hub link to the Hub's own site", () => {
    expect(HUB_SITE_URL).toBe("https://dev.thehub.travana.app/");
    expect(MARKETING_LINKS.hubAgents).toBe(HUB_SITE_URL);
    expect(MARKETING_LINKS.hubOperators).toBe(HUB_SITE_URL);
    expect(MARKETING_LINKS.joinHub).toBe(HUB_SITE_URL);
  });

  it("tells a link to another site from an in-app one", () => {
    expect(isExternalHref(HUB_SITE_URL)).toBe(true);
    expect(isExternalHref("http://example.test/x")).toBe(true);
    expect(isExternalHref("/signup")).toBe(false);
    expect(isExternalHref("/#story")).toBe(false);
    expect(isExternalHref("#")).toBe(false);
  });

  it("keeps the header's Platform Agents link on this site, at Home's Hub section", () => {
    expect(MARKETING_LINKS.agentsSection).toBe("/#hub");
    expect(isExternalHref(MARKETING_LINKS.agentsSection)).toBe(false);
  });

  it("keeps the section ids on Home", () => {
    expect(HUB_ANCHOR_ID).toBe("hub");
    expect(OPERATORS_ANCHOR_ID).toBe("operators");
    expect(STORY_ANCHOR_ID).toBe("story");
  });

  it("keeps the footer placeholders as #", () => {
    expect(MARKETING_LINKS.contact).toBe("#");
    expect(MARKETING_LINKS.privacy).toBe("#");
  });

  it("only holds in-app paths, placeholders or the Hub site (no .dc.html file names)", () => {
    for (const target of Object.values(MARKETING_LINKS)) {
      expect(target.startsWith("/") || target === "#" || target === HUB_SITE_URL).toBe(true);
      expect(target).not.toContain(".html");
    }
  });
});
