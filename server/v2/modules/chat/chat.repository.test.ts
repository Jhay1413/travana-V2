import { beforeEach, describe, expect, it, vi } from "vitest";

// A real drizzle instance over a fake pool: every statement is captured as text + params.
const captured = vi.hoisted(() => ({ queries: [] as Array<{ text: string; values: unknown[] }>, rows: [] as unknown[][][] }));

vi.mock("../../config/database", async () => {
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const fakePool = {
    query: async (q: string | { text: string; values?: unknown[] }, values?: unknown[]) => {
      const text = typeof q === "string" ? q : q.text;
      const vals = typeof q === "string" ? (values ?? []) : (q.values ?? values ?? []);
      captured.queries.push({ text, values: vals });
      return { rows: captured.rows.shift() ?? [], rowCount: 0, fields: [] };
    },
  };
  return { db: drizzle(fakePool as never) };
});

import { chatRepository } from "./chat.repository";

beforeEach(() => {
  captured.queries.length = 0;
  captured.rows.length = 0;
});

describe("starting a direct chat can never find or reopen a portal conversation", () => {
  it("the direct-chat lookup only matches direct chats with no portal client", async () => {
    await chatRepository.findDirectConversation("u1", "u2");
    const { text } = captured.queries[0];
    expect(text).toContain("cc.type = 'direct'");
    expect(text).toContain("cc.portal_client_id IS NULL");
  });
});

describe("findPortalLink", () => {
  it("returns the client and the client's agency for a portal chat, undefined for a staff chat", async () => {
    captured.rows.push([["11111111-1111-4111-8111-111111111111", "org-a"]]);
    expect(await chatRepository.findPortalLink("portal-1")).toEqual({ portalClientId: "11111111-1111-4111-8111-111111111111", orgId: "org-a" });
    expect(captured.queries[0].text).toContain(`left join "client_table"`);
    captured.rows.push([[null, null]]);
    expect(await chatRepository.findPortalLink("staff-1")).toBeUndefined();
    captured.rows.push([]);
    expect(await chatRepository.findPortalLink("missing")).toBeUndefined();
  });
});
