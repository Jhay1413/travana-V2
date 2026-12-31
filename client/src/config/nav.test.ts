import { describe, it, expect } from "vitest";
import { getNavForRole, getNavForRoles, isNavItem, type NavItem, type NavSection } from "./nav";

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
  "/agency/texts", "/settings/client-duplicates", "/agency/audit",
];

// Moved to the Super Admin (platform_admin) menu: agency owners no longer get these.
const MOVED_TO_SUPER_ADMIN_PATHS = [
  "/agency/supplier-scrapers", "/settings/bot", "/settings/knowledge-base",
  // Data Management (the global tour operator catalogue, /settings/tour-operators, was already platform-admin only).
  "/settings/countries", "/settings/destinations", "/settings/resorts", "/settings/airports",
  "/settings/accommodation-list", "/settings/accommodation-types", "/settings/board-basis", "/settings/room-types", "/settings/package-types",
  "/settings/parks", "/settings/lodges", "/settings/cottages",
  "/settings/cruise-lines", "/settings/cruise-ships", "/settings/cruise-itineraries", "/settings/cruise-voyages", "/settings/cruise-extras",
  "/settings/tags", "/settings/deletion-codes",
];

const DATA_MANAGEMENT_PATHS = MOVED_TO_SUPER_ADMIN_PATHS.filter((p) => p.startsWith("/settings/") && p !== "/settings/bot" && p !== "/settings/knowledge-base");

describe("admin menu (Trip Explorer layout)", () => {
  const admin = getNavForRole("org_admin");
  const topLevel = admin[0]?.items.filter(isNavItem).map((i) => i.path);

  it("puts the Daily Brief first and the everyday pages after it, in order", () => {
    expect(admin[0]?.label).toBeUndefined();
    expect(topLevel).toEqual(["/agency/daily-brief", "/agency/overview", "/community-posts", "/pipeline", "/trip-explorer", "/clients", "/agency/departures", "/agency/balances", "/agency/messages", "/social-posts", "/agency/integrations", "/agency/team"]);
    expect(admin[0]?.items.filter(isNavItem)[0]?.label).toBe("Daily Brief");
    expect(admin[0]?.items.filter(isNavItem)[1]?.label).toBe("Home");
  });

  it("offers the Daily Brief to agency owners only", () => {
    expect(allPaths("org_admin").filter((p) => p === "/agency/daily-brief")).toHaveLength(1);
    for (const role of ["branch_manager", "agent", "homeworker", "referral_agent", "social_media_manager", "platform_admin"] as const) {
      expect(allPaths(role), role).not.toContain("/agency/daily-brief");
    }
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

  it("calls the usage page Monthly usage", () => {
    const walk = (entries: Array<NavItem | NavSection>): NavItem[] => entries.flatMap((e) => (isNavItem(e) ? [e] : walk(e.items)));
    const usage = walk(admin.flatMap((s) => s.items)).find((i) => i.path === "/agency/usage");
    expect(usage?.label).toBe("Monthly usage");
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

describe("balances nav", () => {
  it.each(["org_admin", "branch_manager"] as const)("offers Balances right after Departures to %s", (role) => {
    const all = allPaths(role);
    expect(all).toContain("/agency/balances");
    expect(all.indexOf("/agency/balances")).toBe(all.indexOf("/agency/departures") + 1);
  });

  it.each(["agent", "homeworker", "referral_agent", "social_media_manager"] as const)("is not offered to %s", (role) => {
    expect(allPaths(role)).not.toContain("/agency/balances");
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
    expect(allPaths("org_admin")).not.toContain("/settings/tags");
  });
});

describe("pages moved to the Super Admin", () => {
  it("are gone from the agency owner menu, and from every other agency role", () => {
    for (const role of ["org_admin", "branch_manager", "agent", "homeworker", "referral_agent", "social_media_manager"] as const) {
      for (const path of MOVED_TO_SUPER_ADMIN_PATHS) {
        expect(allPaths(role), `${role} ${path}`).not.toContain(path);
      }
    }
    // The agency owner has no AI Assistant or Data Management groups either.
    const ids: string[] = [];
    const walk = (entries: Array<NavItem | NavSection>) => entries.forEach((e) => { if (!isNavItem(e)) { ids.push(e.id); walk(e.items); } });
    walk(getNavForRole("org_admin"));
    expect(ids).not.toContain("ai-assistant");
    expect(ids).not.toContain("data-management");
  });

  it("keeps the audit log in the agency owner menu", () => {
    expect(allPaths("org_admin")).toContain("/agency/audit");
  });

  it("puts Travel data in the agency owner Settings group (read only) and the Super Admin menu (editable)", () => {
    expect(allPaths("org_admin")).toContain("/agency/travel-data");
    expect(allPaths("platform_admin")).toContain("/settings/travel-data");
    expect(allPaths("agent")).not.toContain("/agency/travel-data");
  });

  it("the Super Admin menu has the new order, then the Data Management group", () => {
    const platform = getNavForRole("platform_admin");
    expect(platform[0]?.items.filter(isNavItem).map((i) => i.path)).toEqual([
      "/platform-admin",
      "/platform-admin/organizations",
      "/platform-admin/users",
      "/platform-admin/usage",
      "/settings/client-duplicates",
      "/platform-admin/audit-log",
      "/platform-admin/supplier-scrapers",
      "/settings/travel-data",
      "/platform-admin/catalogue-changes",
      "/platform-admin/community-posts",
      "/platform-admin/plans",
    ]);
    expect(platform[1]?.id).toBe("data-management");
    const all = allPaths("platform_admin");
    for (const path of DATA_MANAGEMENT_PATHS) expect(all, path).toContain(path);
    expect(all).toContain("/settings/tour-operators");
  });

  it("does not list the old agency-side paths for the Super Admin", () => {
    const all = allPaths("platform_admin");
    for (const path of ["/agency/supplier-scrapers", "/settings/bot", "/settings/knowledge-base"]) expect(all).not.toContain(path);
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

  it("hides Social Posts, Community Posts and Inbox", () => {
    const p = paths("homeworker");
    expect(p).not.toContain("/social-posts");
    expect(p).not.toContain("/community-posts");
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

describe("community posts nav", () => {
  it.each(["agent", "branch_manager", "social_media_manager"] as const)("offers Social Posts then Community Posts to %s", (role) => {
    const all = allPaths(role);
    expect(all).toContain("/social-posts");
    expect(all).toContain("/community-posts");
    expect(all.indexOf("/community-posts")).toBe(all.indexOf("/social-posts") + 1);
  });

  it("puts Community Posts third in the admin menu, after Daily Brief and Home", () => {
    const all = allPaths("org_admin");
    expect(all.slice(0, 3)).toEqual(["/agency/daily-brief", "/agency/overview", "/community-posts"]);
    expect(all).toContain("/social-posts");
  });

  it.each(["homeworker", "referral_agent"] as const)("does not offer either page to %s", (role) => {
    expect(allPaths(role)).not.toContain("/social-posts");
    expect(allPaths(role)).not.toContain("/community-posts");
  });

  it("gives the Super Admin the moderation page, not the staff board", () => {
    expect(allPaths("platform_admin")).toContain("/platform-admin/community-posts");
    expect(allPaths("platform_admin")).not.toContain("/community-posts");
  });
});

describe("deal finder nav", () => {
  it("offers Community Posts and nothing else", () => {
    expect(allPaths("deal_finder")).toEqual(["/community-posts"]);
  });

  it("has none of the agency pages", () => {
    for (const path of ["/agent-overview", "/pipeline", "/conversations", "/social-posts", "/my-profile", "/tickets"]) {
      expect(allPaths("deal_finder")).not.toContain(path);
    }
  });

  it("does not fall back to the agent menu", () => {
    expect(allPaths("deal_finder")).not.toEqual(allPaths("agent"));
  });

  it("merges as its own group when combined with another role", () => {
    const merged = getNavForRoles(["deal_finder", "agent"]);
    expect(merged.some((s) => s.id === "role-deal_finder")).toBe(true);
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
