import { describe, it, expect } from "vitest";
import { getNavForRole, isNavItem, type NavItem, type NavSection } from "./nav";

function paths(role: Parameters<typeof getNavForRole>[0]): string[] {
  return getNavForRole(role).flatMap((s) => s.items.filter(isNavItem).map((i) => i.path));
}

function allPaths(role: Parameters<typeof getNavForRole>[0]): string[] {
  const walk = (entries: Array<NavItem | NavSection>): string[] =>
    entries.flatMap((e) => (isNavItem(e) ? [e.path] : walk(e.items)));
  return walk(getNavForRole(role).flatMap((s) => s.items));
}

const OLD_ADMIN_PATHS = [
  "/agency/overview", "/tools",
  "/agency/profile", "/agency/team", "/agency/branches", "/agency/homeworkers", "/agency/integrations", "/agency/messages", "/hr",
  "/agency/targets", "/agency/tour-operators", "/agency/departures", "/agency/forwards", "/agency/leaderboard",
  "/agency/billing", "/agency/usage",
  "/agency/templates", "/agency/texts", "/agency/supplier-scrapers", "/settings/client-duplicates", "/agency/audit",
  "/settings/bot", "/settings/knowledge-base",
  // Data Management (the global tour operator catalogue, /settings/tour-operators, is platform-admin only).
  "/settings/countries", "/settings/destinations", "/settings/resorts", "/settings/airports",
  "/settings/accommodation-list", "/settings/accommodation-types", "/settings/board-basis", "/settings/room-types", "/settings/package-types",
  "/settings/parks", "/settings/lodges", "/settings/cottages",
  "/settings/cruise-lines", "/settings/cruise-ships", "/settings/cruise-itineraries", "/settings/cruise-voyages", "/settings/cruise-extras",
  "/settings/tags", "/settings/deletion-codes",
];

describe("admin menu (Trip Explorer layout)", () => {
  const admin = getNavForRole("org_admin");
  const topLevel = admin[0]?.items.filter(isNavItem).map((i) => i.path);

  it("puts the six everyday pages on top, in order", () => {
    expect(admin[0]?.label).toBeUndefined();
    expect(topLevel).toEqual(["/agency/overview", "/pipeline", "/trip-explorer", "/clients", "/agency/departures", "/agency/messages", "/agency/integrations"]);
    expect(admin[0]?.items.filter(isNavItem)[0]?.label).toBe("Home");
  });

  it("keeps every old admin path exactly once and adds the three new ones", () => {
    const all = allPaths("org_admin");
    for (const path of [...OLD_ADMIN_PATHS, "/pipeline", "/trip-explorer", "/clients"]) {
      expect(all.filter((p) => p === path), path).toHaveLength(1);
    }
    expect(all).not.toContain("/opportunities");
  });

  it("groups everything else under one labelled Settings section", () => {
    expect(admin).toHaveLength(2);
    expect(admin[1]?.label).toBe("Settings");
    const settingsPaths = (admin[1]?.items ?? []).flatMap((e) => (isNavItem(e) ? [e.path] : []));
    expect(settingsPaths).toEqual(["/tools"]);
  });

  it("has no duplicate section ids", () => {
    const ids: string[] = [];
    const walk = (entries: Array<NavItem | NavSection>) => entries.forEach((e) => { if (!isNavItem(e)) { ids.push(e.id); walk(e.items); } });
    walk(admin);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("trip explorer nav", () => {
  it.each(["agent", "homeworker", "branch_manager", "org_admin"] as const)("is offered to %s instead of Opportunities", (role) => {
    expect(allPaths(role)).toContain("/trip-explorer");
    expect(allPaths(role)).not.toContain("/opportunities");
  });

  it.each(["referral_agent", "social_media_manager", "platform_admin"] as const)("is not offered to %s", (role) => {
    expect(allPaths(role)).not.toContain("/trip-explorer");
  });
});

describe("homeworkers admin nav", () => {
  it("is offered to org_admin", () => {
    expect(allPaths("org_admin")).toContain("/agency/homeworkers");
  });

  it.each(["agent", "homeworker", "branch_manager", "platform_admin", "referral_agent", "social_media_manager"] as const)(
    "is not offered to %s",
    (role) => {
      expect(allPaths(role)).not.toContain("/agency/homeworkers");
    },
  );
});

describe("departures nav", () => {
  it.each(["org_admin", "branch_manager"] as const)("is offered to %s", (role) => {
    expect(allPaths(role)).toContain("/agency/departures");
  });

  it.each(["agent", "homeworker", "referral_agent", "social_media_manager"] as const)("is not offered to %s", (role) => {
    expect(allPaths(role)).not.toContain("/agency/departures");
  });
});

describe("tour operators nav", () => {
  it.each(["org_admin", "branch_manager", "agent", "homeworker"] as const)("offers the page to %s", (role) => {
    expect(allPaths(role)).toContain("/agency/tour-operators");
  });

  it.each(["social_media_manager", "referral_agent"] as const)("does not offer the page to %s", (role) => {
    expect(allPaths(role)).not.toContain("/agency/tour-operators");
  });

  it("keeps the global catalogue for platform admins only", () => {
    expect(allPaths("platform_admin")).toContain("/settings/tour-operators");
    expect(allPaths("org_admin")).not.toContain("/settings/tour-operators");
    expect(allPaths("org_admin")).toContain("/settings/tags");
  });
});

describe("homeworker nav", () => {
  it("offers My Statement to homeworkers only", () => {
    expect(paths("homeworker")).toContain("/my-statement");
    expect(paths("agent")).not.toContain("/my-statement");
  });

  it("offers My Targets to homeworkers only", () => {
    expect(paths("homeworker")).toContain("/my-targets");
    for (const role of ["agent", "branch_manager", "referral_agent", "social_media_manager"] as const) {
      expect(allPaths(role)).not.toContain("/my-targets");
    }
    expect(allPaths("org_admin")).not.toContain("/my-targets");
  });

  it("hides Social Posts and Inbox", () => {
    const p = paths("homeworker");
    expect(p).not.toContain("/social-posts");
    expect(p).not.toContain("/conversations");
  });

  it("keeps the rest of the agent nav", () => {
    expect(paths("homeworker")).toContain("/pipeline");
  });

  it.each(["agent", "homeworker", "branch_manager", "org_admin", "platform_admin", "referral_agent", "social_media_manager"] as const)(
    "has no /tasks entry for %s (the My Tasks page was removed)",
    (role) => {
      expect(paths(role)).not.toContain("/tasks");
    },
  );

  it("leaves the agent nav untouched", () => {
    expect(paths("agent")).toContain("/social-posts");
    expect(paths("agent")).toContain("/conversations");
  });
});

describe("social media manager nav", () => {
  it("offers Social Posts", () => {
    expect(paths("social_media_manager")).toContain("/social-posts");
    expect(paths("social_media_manager")).not.toContain("/conversations");
  });

  it("does not offer the Dashboard, which the role cannot access", () => {
    expect(paths("social_media_manager")).not.toContain("/agent-overview");
  });

  it("does not offer Pipeline, which the role cannot access", () => {
    expect(paths("social_media_manager")).not.toContain("/pipeline");
    expect(paths("agent")).toContain("/pipeline");
    expect(paths("homeworker")).toContain("/pipeline");
  });
});
