import { describe, expect, it } from "vitest";
import { portalConversationsKeys } from "./use-portal-conversations";
import { conversationsKeys } from "./use-conversations-queries";
import { messagesKeys } from "./messages-keys";

const startsWith = (key: readonly unknown[], prefix: readonly unknown[]) => prefix.every((p, i) => key[i] === p);

describe("portal query keys", () => {
  it("the portal list and counts have their own root, outside conversationsKeys.all (so SendSeven events cannot refetch them)", () => {
    expect(startsWith(portalConversationsKeys.list({ status: "open" }), portalConversationsKeys.all)).toBe(true);
    expect(startsWith(portalConversationsKeys.badgeCounts(), portalConversationsKeys.all)).toBe(true);
    expect(startsWith(portalConversationsKeys.list({}), conversationsKeys.all)).toBe(false);
    expect(startsWith(portalConversationsKeys.badgeCounts(), conversationsKeys.all)).toBe(false);
    expect(startsWith(conversationsKeys.list({}), portalConversationsKeys.all)).toBe(false);
  });

  it("a portal thread lives under messagesKeys.list(<portal id>)", () => {
    const id = "portal:0b7c9e66-7425-40de-944b-e07fc1f90ae7";
    expect(startsWith(portalConversationsKeys.messages(id), messagesKeys.list(id))).toBe(true);
  });

  it("the portal list key changes with the query, so each tab and page caches on its own", () => {
    expect(portalConversationsKeys.list({ status: "open", page: 1 })).not.toEqual(portalConversationsKeys.list({ status: "open", page: 2 }));
  });
});
