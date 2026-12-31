import { describe, expect, it } from "vitest";
import type { CompletenessItem } from "@shared/agency-profile/completeness";
import { fileSummary, leavesPage, missingText } from "./profile-view";

const item = (label: string): CompletenessItem => ({ key: label, label, tab: "details" });

describe("missingText", () => {
  it("names the first three and counts the rest", () => {
    expect(missingText(["Main logo", "VAT number", "ABTA number", "ATOL number", "Privacy policy"].map(item))).toBe(
      "Still to add: main logo, VAT number, ABTA number and 2 more",
    );
  });

  it("handles a short list and none", () => {
    expect(missingText([item("Square icon")])).toBe("Still to add: square icon");
    expect(missingText([])).toBe("Everything is filled in");
  });
});

describe("fileSummary", () => {
  it("shows the size in whole KB, at least 1", () => {
    expect(fileSummary("a.png", 10)).toBe("a.png · 1 KB");
    expect(fileSummary("a.png", 2048)).toBe("a.png · 2 KB");
  });
});

describe("leavesPage", () => {
  const here = "https://app.test/agency/profile";

  it("is true only for another path", () => {
    expect(leavesPage(here, "/agency/team")).toBe(true);
    expect(leavesPage(here, "/agency/profile?tab=1")).toBe(false);
    expect(leavesPage(here, undefined)).toBe(false);
  });
});
