import { describe, it, expect } from "vitest";
import {
  ACTIVITY_ACTIONS,
  ACTIVITY_ACTION_KEYS,
  ACTIVITY_CATEGORIES,
  ACTIVITY_LOG_RETENTION_DAYS,
  activityActionCategory,
  activityActionLabel,
  activityActionsInCategory,
  isActivityAction,
} from "./activity-log.contract";

describe("activity log contract", () => {
  it("every action has a label and one of the nine categories", () => {
    for (const key of ACTIVITY_ACTION_KEYS) {
      expect(ACTIVITY_ACTIONS[key].label.length, key).toBeGreaterThan(0);
      expect(ACTIVITY_CATEGORIES, key).toContain(ACTIVITY_ACTIONS[key].category);
    }
    expect(ACTIVITY_CATEGORIES).toHaveLength(9);
  });
  it("keys fit the 60-character column and every category is used", () => {
    for (const key of ACTIVITY_ACTION_KEYS) expect(key.length).toBeLessThanOrEqual(60);
    for (const c of ACTIVITY_CATEGORIES) expect(activityActionsInCategory(c).length, c).toBeGreaterThan(0);
  });
  it("keeps the team and target actions the audit service already writes", () => {
    for (const key of ["member.role.change", "member.suspend", "invite.send", "homeworker.archive", "targets.business.set", "targets.breakeven.set"]) {
      expect(isActivityAction(key), key).toBe(true);
    }
  });
  it("label and category fall back safely for an unknown key", () => {
    expect(activityActionLabel("something.new")).toBe("something.new");
    expect(activityActionCategory("something.new")).toBeNull();
    expect(activityActionLabel("auth.sign_in_failed")).toBe("Failed sign-in");
  });
  it("retention is one week", () => {
    expect(ACTIVITY_LOG_RETENTION_DAYS).toBe(7);
  });
});
