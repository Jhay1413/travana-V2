import { describe, expect, it } from "vitest";
import type { SsBadgeCounts } from "../api/conversations.api";
import { mergeBadgeCounts } from "./merge-badge-counts";

const counts = (over: Partial<SsBadgeCounts> = {}): SsBadgeCounts => ({
  unanswered_assigned_to_me: 0,
  unassigned_count: 0,
  total_unanswered: 0,
  open_count: 0,
  snoozed_count: 0,
  is_multi_agent: false,
  ...over,
});

describe("mergeBadgeCounts", () => {
  it("adds SendSeven's counts and the portal's", () => {
    const merged = mergeBadgeCounts(
      counts({ open_count: 5, snoozed_count: 2, unassigned_count: 3, total_unanswered: 4, unanswered_assigned_to_me: 1, is_multi_agent: true }),
      counts({ open_count: 2, snoozed_count: 1, unassigned_count: 1, total_unanswered: 2, unanswered_assigned_to_me: 1, unread_count: 2, unread_assigned_to_me: 1 }),
    );
    expect(merged).toMatchObject({
      open_count: 7,
      snoozed_count: 3,
      unassigned_count: 4,
      total_unanswered: 6,
      unanswered_assigned_to_me: 2,
      unread_count: 2,
      unread_assigned_to_me: 1,
      is_multi_agent: true,
    });
  });

  it("counts the portal alone when SendSeven is missing or failed", () => {
    expect(mergeBadgeCounts(undefined, counts({ open_count: 3 }))?.open_count).toBe(3);
  });

  it("counts SendSeven alone when the portal is missing or failed", () => {
    expect(mergeBadgeCounts(counts({ open_count: 3 }), undefined)?.open_count).toBe(3);
  });

  it("is unknown (not zero) when neither is known", () => {
    expect(mergeBadgeCounts(undefined, undefined)).toBeUndefined();
  });
});
