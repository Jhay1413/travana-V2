import { describe, expect, it } from "vitest";
import {
  buildClientInboxHref,
  buildConversationInboxHref,
  deepLinkPending,
  parseInboxDeepLink,
  pickConversationToOpen,
  tabForConversation,
} from "./inbox-links";

const NOW = new Date("2026-03-10T12:00:00Z");

function conv(id: string, over: Partial<Parameters<typeof pickConversationToOpen>[0][number]> = {}) {
  return {
    id,
    status: "open" as const,
    snoozed: false,
    snoozedUntil: null,
    lastActivityAt: "2026-03-10T10:00:00Z",
    ...over,
  };
}

describe("parseInboxDeepLink", () => {
  it("reads conversation and client", () => {
    expect(parseInboxDeepLink("?conversation=a1&client=c9")).toEqual({ conversationId: "a1", clientId: "c9" });
  });
  it("returns nulls when absent or blank", () => {
    expect(parseInboxDeepLink("")).toEqual({ conversationId: null, clientId: null });
    expect(parseInboxDeepLink("?client=%20")).toEqual({ conversationId: null, clientId: null });
  });
});

describe("href builders", () => {
  it("builds and round-trips the client link", () => {
    const href = buildClientInboxHref("a b/1");
    expect(href).toBe("/conversations?client=a%20b%2F1");
    expect(parseInboxDeepLink(href.split("?")[1]).clientId).toBe("a b/1");
  });
  it("builds the conversation link", () => {
    expect(buildConversationInboxHref("x")).toBe("/conversations?conversation=x");
  });
  it("encodes a portal conversation id as the notification link does, and reads it back", () => {
    const id = "portal:0b7c9e66-7425-40de-944b-e07fc1f90ae7";
    const href = buildConversationInboxHref(id);
    expect(href).toBe("/conversations?conversation=portal%3A0b7c9e66-7425-40de-944b-e07fc1f90ae7");
    expect(parseInboxDeepLink(href.split("?")[1]).conversationId).toBe(id);
    // The server's own link form parses to the same id.
    expect(parseInboxDeepLink("?conversation=portal%3A0b7c9e66-7425-40de-944b-e07fc1f90ae7").conversationId).toBe(id);
  });
});

describe("tabForConversation", () => {
  it("maps status and snooze to tabs", () => {
    expect(tabForConversation(conv("1"), NOW)).toBe("open");
    expect(tabForConversation(conv("1", { status: "closed" }), NOW)).toBe("done");
    expect(tabForConversation(conv("1", { snoozed: true, snoozedUntil: "2026-03-11T00:00:00Z" }), NOW)).toBe("snoozed");
    expect(tabForConversation(conv("1", { snoozed: true, snoozedUntil: "2027-03-10T00:00:00Z" }), NOW)).toBe("done");
  });
});

describe("pickConversationToOpen over SendSeven and portal conversations together (?client= deep link)", () => {
  it("picks the most recent open one whichever source it came from", () => {
    const pick = pickConversationToOpen(
      [conv("ss1", { lastActivityAt: "2026-03-09T10:00:00Z" }), conv("portal:p1", { lastActivityAt: "2026-03-10T11:00:00Z" })],
      NOW,
    );
    expect(pick).toEqual({ id: "portal:p1", tab: "open" });
  });
  it("prefers an open SendSeven chat over a newer Done portal chat", () => {
    const pick = pickConversationToOpen(
      [conv("ss1", { lastActivityAt: "2026-03-09T10:00:00Z" }), conv("portal:p1", { status: "closed", lastActivityAt: "2026-03-10T11:00:00Z" })],
      NOW,
    );
    expect(pick?.id).toBe("ss1");
  });
  it("opens the portal chat on the Done tab when it is the only one and is done", () => {
    expect(pickConversationToOpen([conv("portal:p1", { status: "closed" })], NOW)).toEqual({ id: "portal:p1", tab: "done" });
  });
});

describe("pickConversationToOpen", () => {
  it("returns null with no conversations", () => {
    expect(pickConversationToOpen([], NOW)).toBeNull();
  });
  it("prefers the most recent open conversation over a newer closed one", () => {
    const pick = pickConversationToOpen(
      [
        conv("old-open", { lastActivityAt: "2026-03-01T00:00:00Z" }),
        conv("new-closed", { status: "closed", lastActivityAt: "2026-03-10T11:00:00Z" }),
        conv("new-open", { lastActivityAt: "2026-03-05T00:00:00Z" }),
      ],
      NOW,
    );
    expect(pick).toEqual({ id: "new-open", tab: "open" });
  });
  it("falls back to the most recent of any status and reports its tab", () => {
    const pick = pickConversationToOpen(
      [
        conv("a", { status: "closed", lastActivityAt: "2026-02-01T00:00:00Z" }),
        conv("b", { snoozed: true, snoozedUntil: "2026-03-12T00:00:00Z", lastActivityAt: "2026-03-09T00:00:00Z" }),
      ],
      NOW,
    );
    expect(pick).toEqual({ id: "b", tab: "snoozed" });
  });
});

describe("deepLinkPending", () => {
  const base = { urlSearch: "", appliedConversation: null, appliedClient: null, targetId: null, clientTarget: null };

  it("is idle for a plain inbox URL", () => {
    expect(deepLinkPending(base)).toEqual({ client: false, conversationId: null });
  });

  it("is pending on first render for ?client= before the effect applies it", () => {
    expect(deepLinkPending({ ...base, urlSearch: "?client=c1" }).client).toBe(true);
  });

  it("is pending on first render for ?conversation=", () => {
    expect(deepLinkPending({ ...base, urlSearch: "?conversation=v1" }).conversationId).toBe("v1");
  });

  it("stays pending while the client target resolves, then settles", () => {
    const applied = { ...base, urlSearch: "?client=c1", appliedClient: "c1" };
    expect(deepLinkPending({ ...applied, clientTarget: "c1" }).client).toBe(true);
    expect(deepLinkPending(applied).client).toBe(false);
  });

  it("keeps the conversation pending while it is fetched by id", () => {
    const applied = { ...base, urlSearch: "?conversation=v1", appliedConversation: "v1" };
    expect(deepLinkPending({ ...applied, targetId: "v1" }).conversationId).toBe("v1");
    expect(deepLinkPending(applied).conversationId).toBeNull();
  });
});
