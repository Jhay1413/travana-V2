import { describe, expect, it } from "vitest";
import { getNavForRole, getNavForRoles, isNavItem, type NavSection } from "@/config/nav";
import { ancestorChain, buildSectionParentMap, findActiveSectionId } from "./nav-active-section";

const sectionsFor = (role: Parameters<typeof getNavForRole>[0]): NavSection[] => getNavForRole(role);
const openFor = (sections: NavSection[], path: string, search = ""): string[] => {
  const id = findActiveSectionId(sections, path, search);
  return id ? ancestorChain(id, buildSectionParentMap(sections)) : [];
};

describe("opening the menu for a deep link", () => {
  const admin = sectionsFor("org_admin");

  it("opens every section around the page: Settings and Sales for Forwards", () => {
    expect(openFor(admin, "/agency/forwards").sort()).toEqual(["sales", "settings"]);
  });

  it("opens Data Management and Destinations for Airports in the Super Admin menu", () => {
    expect(openFor(sectionsFor("platform_admin"), "/settings/airports").sort()).toEqual(["catalog-destinations", "data-management"]);
  });

  it("opens nothing for Airports in the agency owner menu (Data Management moved to the Super Admin)", () => {
    expect(openFor(admin, "/settings/airports")).toEqual([]);
  });

  it("opens only Settings for a page that sits directly in it", () => {
    expect(openFor(admin, "/tools")).toEqual(["settings"]);
  });

  it("opens nothing for an everyday page on top of the menu, or an unknown one", () => {
    expect(openFor(admin, "/pipeline")).toEqual([]);
    expect(openFor(admin, "/trip-explorer")).toEqual([]);
    expect(openFor(admin, "/nowhere")).toEqual([]);
  });

  it("works the same inside a multi-role menu", () => {
    const multi = getNavForRoles(["org_admin", "agent"]);
    for (const path of ["/agency/forwards", "/agency/audit"]) {
      const open = openFor(multi, path);
      const all = multi.flatMap((s) => collectIds(s));
      expect(open.length).toBeGreaterThan(0);
      for (const id of open) expect(all).toContain(id);
    }
  });

  it("a sub-section's parent chain never includes siblings", () => {
    const parents = buildSectionParentMap(admin);
    expect(parents.get("sales")).toBe("settings");
    expect(parents.get("settings")).toBeNull();
    const platformParents = buildSectionParentMap(sectionsFor("platform_admin"));
    expect(platformParents.get("catalog-destinations")).toBe("data-management");
    expect(platformParents.get("data-management")).toBeNull();
  });
});

function collectIds(section: NavSection): string[] {
  return [section.id, ...section.items.flatMap((e) => (isNavItem(e) ? [] : collectIds(e)))];
}
