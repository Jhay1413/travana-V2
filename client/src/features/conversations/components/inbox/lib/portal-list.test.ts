import { describe, expect, it } from "vitest";
import type { SsConversation, SsPaginationMeta } from "../../../api/conversations.api";
import { EMPTY_FILTERS } from "./filters";
import {
  PORTAL_SCAN_PAGE_SIZE,
  filterPortalForChip,
  mergeConversationLists,
  needsReplyChipCount,
  portalListQuery,
  portalPageForChip,
  type PortalListScope,
} from "./portal-list";

const scope = (over: Partial<PortalListScope> = {}): PortalListScope => ({
  tab: "open",
  inboxId: null,
  filters: EMPTY_FILTERS,
  chip: "all",
  page: 1,
  pageSize: 25,
  ...over,
});

describe("portalListQuery (Inbox filters to portal query params)", () => {
  it("follows the tab, page, size, assignee and search", () => {
    expect(portalListQuery(scope({ tab: "snoozed", page: 3, assignedTo: "me", search: "smith" }))).toEqual({
      page: 3,
      pageSize: 25,
      status: "snoozed",
      assignedTo: "me",
      search: "smith",
    });
  });

  it("asks for Done as the 'closed' tab, like the SendSeven list", () => {
    expect(portalListQuery(scope({ tab: "done" }))?.status).toBe("closed");
    expect(portalListQuery(scope({ tab: "open" }))?.status).toBe("open");
  });

  it("never sends an unread filter (the Unread chip filters the loaded rows, as for SendSeven)", () => {
    const q = portalListQuery(scope({ chip: "unread" }));
    expect(q).not.toBeNull();
    expect(q && "unread" in q ? q.unread : undefined).toBeUndefined();
  });

  it("makes no request in a custom SendSeven inbox", () => {
    expect(portalListQuery(scope({ inboxId: "inbox-1" }))).toBeNull();
  });

  it("makes no request under a tag filter (portal chats have no tags)", () => {
    expect(portalListQuery(scope({ filters: { ...EMPTY_FILTERS, tags: ["t1"] } }))).toBeNull();
  });

  it("makes no request when the channel filter leaves Portal out, and does when it includes it", () => {
    expect(portalListQuery(scope({ filters: { ...EMPTY_FILTERS, channels: ["whatsapp", "email"] } }))).toBeNull();
    expect(portalListQuery(scope({ filters: { ...EMPTY_FILTERS, channels: ["portal"] } }))).not.toBeNull();
    expect(portalListQuery(scope({ filters: { ...EMPTY_FILTERS, channels: ["whatsapp", "portal"] } }))).not.toBeNull();
  });
});

const item = (id: string, at: string, over: Partial<SsConversation> = {}): SsConversation => ({
  id,
  tenant_id: "t",
  channel_id: "c",
  status: "open",
  created_at: "2026-03-01T00:00:00Z",
  last_message_at: at,
  ...over,
});

describe("filterPortalForChip", () => {
  const rows = [item("a", "2026-03-10T10:00:00Z", { needs_reply: true }), item("b", "2026-03-10T09:00:00Z", { needs_reply: false })];
  it("keeps only rows that need a reply for the Needs reply chip", () => {
    expect(filterPortalForChip(rows, "needs_reply").map((r) => r.id)).toEqual(["a"]);
  });
  it("leaves every other chip alone", () => {
    for (const chip of ["all", "unread", "mine"] as const) expect(filterPortalForChip(rows, chip)).toHaveLength(2);
  });
});

const page = (over: Partial<SsPaginationMeta> = {}): SsPaginationMeta => ({
  total: 10,
  page: 1,
  page_size: 25,
  total_pages: 1,
  has_next: false,
  has_prev: false,
  ...over,
});

describe("the Needs reply chip on portal rows", () => {
  it("scans the newest portal chats of the tab as one big page 1, whatever page the list is on", () => {
    const q = portalListQuery(scope({ chip: "needs_reply", page: 3, pageSize: 25 }));
    expect(q).toMatchObject({ page: 1, pageSize: PORTAL_SCAN_PAGE_SIZE });
  });

  const rows = [item("a", "2026-03-10T10:00:00Z", { needs_reply: true }), item("b", "2026-03-10T09:00:00Z", { needs_reply: false })];
  const portalPage = { items: rows, pagination: page({ total: 80, total_pages: 4, has_next: true }) };

  it("shows only the filtered rows, on page 1, with a pager that adds nothing and a total that is the filtered count", () => {
    const out = portalPageForChip(portalPage, "needs_reply", 1);
    expect(out?.items.map((i) => i.id)).toEqual(["a"]);
    expect(out?.pagination).toMatchObject({ total: 1, total_pages: 1, has_next: false, has_prev: false });
  });

  it("shows no portal rows on later pages, so none repeat", () => {
    expect(portalPageForChip(portalPage, "needs_reply", 2)?.items).toEqual([]);
    expect(portalPageForChip(portalPage, "needs_reply", 2)?.pagination.has_next).toBe(false);
  });

  it("leaves the pager to SendSeven when merged (no Next that leads nowhere)", () => {
    const merged = mergeConversationLists(
      { items: [], pagination: page({ total_pages: 1, has_next: false }) },
      portalPageForChip(portalPage, "needs_reply", 1),
    );
    expect(merged?.pagination).toMatchObject({ has_next: false, total_pages: 1 });
  });

  it("passes the portal page through untouched for every other chip", () => {
    expect(portalPageForChip(portalPage, "all", 2)).toBe(portalPage);
    expect(portalPageForChip(undefined, "needs_reply", 1)).toBeUndefined();
  });

  it("counts the chip as SendSeven's loaded needs-reply rows plus the portal's total_unanswered", () => {
    const now = new Date("2026-03-10T12:00:00Z");
    const conv = (needs: boolean) => ({
      id: String(Math.random()),
      channel: "sms" as const,
      status: "open" as const,
      contact: { id: "c", displayName: "A", firstName: "A", lastName: "", languages: [], handle: "", handleLabel: "", customFields: [] },
      preview: "",
      lastActivityAt: "2026-03-10T11:00:00Z",
      unread: false,
      needsReply: needs,
      snoozed: false,
      messages: [{ id: "m", direction: needs ? ("inbound" as const) : ("outbound" as const), body: "", sentAt: "2026-03-10T11:00:00Z" }],
    });
    expect(needsReplyChipCount([conv(true), conv(false)], 7, now)).toBe(8);
    expect(needsReplyChipCount([], undefined, now)).toBe(0);
  });
});

describe("mergeConversationLists", () => {
  it("orders SendSeven and portal rows together by latest activity", () => {
    const merged = mergeConversationLists(
      { items: [item("s1", "2026-03-10T10:00:00Z"), item("s2", "2026-03-08T10:00:00Z")], pagination: page() },
      { items: [item("portal:p1", "2026-03-09T10:00:00Z"), item("portal:p2", "2026-03-11T10:00:00Z")], pagination: page() },
    );
    expect(merged?.items.map((i) => i.id)).toEqual(["portal:p2", "s1", "portal:p1", "s2"]);
  });

  it("uses the newer of last_message and last_message_at", () => {
    const merged = mergeConversationLists(
      { items: [item("s1", "2026-03-01T10:00:00Z", { last_message: { text: "x", created_at: "2026-03-12T10:00:00Z" } })], pagination: page() },
      { items: [item("portal:p1", "2026-03-10T10:00:00Z")], pagination: page() },
    );
    expect(merged?.items.map((i) => i.id)).toEqual(["s1", "portal:p1"]);
  });

  it("lists each id once", () => {
    const merged = mergeConversationLists(
      { items: [item("x", "2026-03-10T10:00:00Z")], pagination: page() },
      { items: [item("x", "2026-03-10T10:00:00Z"), item("portal:p1", "2026-03-09T10:00:00Z")], pagination: page() },
    );
    expect(merged?.items.map((i) => i.id)).toEqual(["x", "portal:p1"]);
  });

  it("still lists portal rows when SendSeven has no data (no SendSeven, or it failed)", () => {
    const merged = mergeConversationLists(undefined, { items: [item("portal:p1", "2026-03-09T10:00:00Z")], pagination: page({ total: 1 }) });
    expect(merged?.items.map((i) => i.id)).toEqual(["portal:p1"]);
    expect(merged?.pagination.total).toBe(1);
  });

  it("still lists SendSeven rows when the portal has no data", () => {
    const merged = mergeConversationLists({ items: [item("s1", "2026-03-09T10:00:00Z")], pagination: page() }, undefined);
    expect(merged?.items.map((i) => i.id)).toEqual(["s1"]);
  });

  it("is undefined when neither source has data", () => {
    expect(mergeConversationLists(undefined, undefined)).toBeUndefined();
  });

  it("keeps Next available while either source has more pages, and Prev likewise", () => {
    const merged = mergeConversationLists(
      { items: [], pagination: page({ total_pages: 2, has_next: true, total: 40 }) },
      { items: [], pagination: page({ total_pages: 5, has_next: true, has_prev: true, total: 100 }) },
    );
    expect(merged?.pagination).toMatchObject({ has_next: true, has_prev: true, total_pages: 5, total: 140 });
    const done = mergeConversationLists(
      { items: [], pagination: page({ total_pages: 2, has_next: false }) },
      { items: [], pagination: page({ total_pages: 1, has_next: false }) },
    );
    expect(done?.pagination).toMatchObject({ has_next: false, total_pages: 2 });
  });
});
