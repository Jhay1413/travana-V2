import { describe, expect, it } from "vitest";
import { extraRoles, isAssignableInPanel, roleName, roleWithArticle } from "./team-roles";

describe("team roles", () => {
  it("uses the page's names", () => {
    expect(roleName("org_admin")).toBe("Owner");
    expect(roleName("branch_manager")).toBe("Manager");
    expect(roleName("agent")).toBe("Agent");
    expect(roleName("homeworker")).toBe("Homeworker");
    expect(roleName("social_media_manager")).toBe("Social Media Manager");
    expect(roleName("referral_agent")).toBe("Referral partner");
    expect(roleName("some_new_role")).toBe("Some new role");
    expect(roleName(null)).toBe("Agent");
  });

  it("adds the right article", () => {
    expect(roleWithArticle("agent")).toBe("an agent");
    expect(roleWithArticle("org_admin")).toBe("an owner");
    expect(roleWithArticle("branch_manager")).toBe("a manager");
  });

  it("lists extra roles without the primary or duplicates", () => {
    expect(extraRoles("org_admin", ["org_admin", "agent", "agent"])).toEqual(["agent"]);
    expect(extraRoles("agent", undefined)).toEqual([]);
  });

  it("only offers Homeworker to someone who already is one", () => {
    expect(isAssignableInPanel("homeworker", "agent")).toBe(false);
    expect(isAssignableInPanel("homeworker", "homeworker")).toBe(true);
    expect(isAssignableInPanel("agent", "homeworker")).toBe(true);
  });
});
