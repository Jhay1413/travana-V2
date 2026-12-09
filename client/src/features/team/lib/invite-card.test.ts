import { describe, expect, it } from "vitest";
import type { InviteOrgRole } from "@/features/invite/api/invite.api";
import { HOME_BASE, INVITE_ERROR_BASIC, draftToRow, initialDraft, inviteRoleChips, inviteSentence, pickBase, pickRole, validateDraft } from "./invite-card";
import type { ValidationContext } from "./invite-rows";

const adminRoles: InviteOrgRole[] = ["branch_manager", "agent", "social_media_manager", "homeworker", "referral_agent"];
const ctx = (over: Partial<ValidationContext> = {}): ValidationContext => ({
  branches: [{ id: "h", name: "Houghton" }, { id: "d", name: "Durham" }],
  takenEmails: new Set(["taken@x.com"]),
  allowedRoles: adminRoles,
  lockedBranchId: null,
  ...over,
});

describe("role chips and defaults", () => {
  it("puts Manager, Agent, Homeworker first then the others", () => {
    expect(inviteRoleChips(adminRoles)).toEqual(["branch_manager", "agent", "homeworker", "social_media_manager", "referral_agent"]);
  });
  it("branch managers only see Agent", () => {
    expect(inviteRoleChips(["agent"])).toEqual(["agent"]);
  });
  it("starts as an agent in the default shop", () => {
    expect(initialDraft(adminRoles, "d")).toMatchObject({ role: "agent", base: "d" });
  });
});

describe("role and base coupling", () => {
  const d = initialDraft(adminRoles, "d");
  it("picking Homeworker moves Works from to home", () => {
    expect(pickRole(d, "homeworker", "d")).toMatchObject({ role: "homeworker", base: HOME_BASE });
  });
  it("picking another role leaves home for the default shop", () => {
    const hw = pickRole(d, "homeworker", "d");
    expect(pickRole(hw, "branch_manager", "h")).toMatchObject({ role: "branch_manager", base: "h" });
    expect(pickRole(d, "branch_manager", "h").base).toBe("d");
  });
  it("picking From home selects Homeworker", () => {
    expect(pickBase(d, HOME_BASE, adminRoles)).toMatchObject({ role: "homeworker", base: HOME_BASE });
  });
  it("picking a shop turns a homeworker into an agent", () => {
    const hw = pickRole(d, "homeworker", "d");
    expect(pickBase(hw, "h", adminRoles)).toMatchObject({ role: "agent", base: "h" });
  });
  it("ignores From home when homeworker is not allowed", () => {
    expect(pickBase(initialDraft(["agent"], "d"), HOME_BASE, ["agent"]).base).toBe("d");
  });
});

describe("sentence and validation", () => {
  it("builds the sentence from the real permissions", () => {
    expect(inviteSentence("agent")).toBe("They get an email to set a password. As an agent they can: create and edit quotes, see every booking in their shop, export the tour-operator list.");
  });
  it("maps the draft to a row, splitting the name; homeworkers carry no shop", () => {
    const row = draftToRow({ name: "Priya Anne Shah", email: " p@x.com ", role: "agent", base: "d" });
    expect(row).toMatchObject({ first: "Priya", last: "Anne Shah", email: "p@x.com", role: "agent", branchId: "d" });
    expect(draftToRow({ name: "P", email: "p@x.com", role: "homeworker", base: HOME_BASE }).branchId).toBe("");
  });
  it("needs a name and a valid email", () => {
    expect(validateDraft({ name: "", email: "a@b.co", role: "agent", base: "d" }, ctx())).toBe(INVITE_ERROR_BASIC);
    expect(validateDraft({ name: "A", email: "nope", role: "agent", base: "d" }, ctx())).toBe(INVITE_ERROR_BASIC);
  });
  it("accepts a good draft and a single-word name", () => {
    expect(validateDraft({ name: "Cher", email: "cher@x.com", role: "agent", base: "d" }, ctx())).toBeNull();
    expect(validateDraft({ name: "P", email: "p@x.com", role: "homeworker", base: HOME_BASE }, ctx())).toBeNull();
  });
  it("rejects a taken email, a role not allowed and another shop for a locked manager", () => {
    expect(validateDraft({ name: "A", email: "TAKEN@x.com", role: "agent", base: "d" }, ctx())).toMatch(/already uses/);
    expect(validateDraft({ name: "A", email: "a@x.com", role: "branch_manager", base: "d" }, ctx({ allowedRoles: ["agent"] }))).toMatch(/can't invite/);
    expect(validateDraft({ name: "A", email: "a@x.com", role: "agent", base: "d" }, ctx({ lockedBranchId: "h", allowedRoles: ["agent"] }))).toMatch(/own branch/);
  });
});
