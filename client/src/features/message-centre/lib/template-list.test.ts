import { describe, expect, it } from "vitest";
import type { MessageTemplateItem } from "../types";
import { hasWaiting, listRowModel, pendingPill, resolveSelection, selectionAfterWrite } from "./template-list";

function item(over: Partial<MessageTemplateItem> = {}): MessageTemplateItem {
  return {
    key: "live:1", name: "a", category: "UTILITY", language: "en_GB", header: null, body: "b", footer: null, buttonText: null, details: [],
    status: "approved", liveTemplateId: "1", draftId: null, rejectionReason: null, usedBy: [], pendingChange: null, ...over,
  };
}
const change = (state: "not_sent" | "waiting" | "rejected" | "blocked"): NonNullable<MessageTemplateItem["pendingChange"]> => ({
  ...item(), draftId: "d", state, rejectionReason: null,
});

describe("list rows", () => {
  it("shows one pill and the category", () => {
    expect(listRowModel(item({ category: "MARKETING" }))).toEqual({ key: "live:1", name: "a", pills: ["approved"], sub: "Marketing" });
  });
  it("adds the extra pill beside Approved for each pending state", () => {
    expect(listRowModel(item({ pendingChange: change("not_sent") })).pills).toEqual(["approved", "changes_not_sent"]);
    expect(listRowModel(item({ pendingChange: change("waiting") })).pills).toEqual(["approved", "pending"]);
    expect(listRowModel(item({ pendingChange: change("rejected") })).pills).toEqual(["approved", "rejected"]);
    expect(pendingPill(item({ pendingChange: change("blocked") }))).toBe("changes_not_sent");
    expect(pendingPill(item())).toBeNull();
  });
  it("says so when an approved version could not be switched in", () => {
    const row = listRowModel(item({ pendingChange: change("blocked") }));
    expect(row.sub).toMatch(/switch not made/);
    expect(row.pills).toEqual(["approved", "changes_not_sent"]);
  });
});

describe("waiting and selection", () => {
  it("polls only while something is with Meta", () => {
    expect(hasWaiting(undefined)).toBe(false);
    expect(hasWaiting([item()])).toBe(false);
    expect(hasWaiting([item({ status: "pending" })])).toBe(true);
    expect(hasWaiting([item({ pendingChange: change("waiting") })])).toBe(true);
  });
  it("falls back to the first item, and to nothing for New", () => {
    const list = [item(), item({ key: "live:2" })];
    expect(resolveSelection(list, "live:2")?.key).toBe("live:2");
    expect(resolveSelection(list, "gone")?.key).toBe("live:1");
    expect(resolveSelection(list, null)?.key).toBe("live:1");
    expect(resolveSelection(list, "new")).toBeNull();
    expect(resolveSelection([], null)).toBeNull();
  });
  it("follows the item a write returns, even when its key changed from draft to live", () => {
    expect(selectionAfterWrite(item({ key: "live:9" }), "draft:abc")).toBe("live:9");
    expect(selectionAfterWrite(undefined, "draft:abc")).toBe("draft:abc");
    expect(selectionAfterWrite(null, null)).toBeNull();
    const list = [item(), item({ key: "live:9" })];
    expect(resolveSelection(list, selectionAfterWrite(list[1], "draft:abc"))?.key).toBe("live:9");
  });
});
