import { describe, expect, it } from "vitest";
import { canManageMessages, MESSAGE_CENTRE_PAGE_ROLES } from "./roles";

describe("canManageMessages", () => {
  it("allows the three manager roles", () => {
    for (const role of MESSAGE_CENTRE_PAGE_ROLES) expect(canManageMessages([role])).toBe(true);
  });
  it("denies agents and an empty role list", () => {
    expect(canManageMessages(["agent"])).toBe(false);
    expect(canManageMessages([])).toBe(false);
  });
  it("denies a homeworker even when they also manage", () => {
    expect(canManageMessages(["homeworker", "branch_manager"])).toBe(false);
  });
});
