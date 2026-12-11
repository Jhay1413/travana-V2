import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  queries: [] as Array<{ text: string; values: unknown[] }>,
  respond: (_text: string, _values: unknown[]): { rows: unknown[] } | Error => ({ rows: [] }),
}));

vi.mock("../../config/database", async () => {
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const fakePool = {
    query: async (q: string | { text: string; values?: unknown[] }, values?: unknown[]) => {
      const text = typeof q === "string" ? q : q.text;
      const vals = typeof q === "string" ? (values ?? []) : (q.values ?? values ?? []);
      state.queries.push({ text, values: vals });
      const answer = state.respond(text, vals);
      if (answer instanceof Error) throw answer;
      return { rows: answer.rows, rowCount: answer.rows.length, fields: [] };
    },
  };
  return { db: drizzle(fakePool as never) };
});

import { quotePublicRepository } from "./quote-public.repository";

beforeEach(() => {
  state.queries.length = 0;
  state.respond = () => ({ rows: [] });
});

describe("findLinkValidUntil", () => {
  it("is null when the quote has no end date row", async () => {
    state.respond = () => ({ rows: [] });
    expect(await quotePublicRepository.findLinkValidUntil("q1")).toBeNull();
  });
  it("reads the end date from quote_link_expiry", async () => {
    const d = new Date("2026-12-17T00:00:00Z");
    state.respond = () => ({ rows: [[d]] });
    expect((await quotePublicRepository.findLinkValidUntil("q1"))?.getTime()).toBe(d.getTime());
    expect(state.queries[0].text).toContain("quote_link_expiry");
    expect(state.queries[0].text).not.toContain("quote_link_valid_until");
  });
  it("is null (the link never ends) while the table does not exist yet", async () => {
    state.respond = () => Object.assign(new Error("relation does not exist"), { code: "42P01" });
    expect(await quotePublicRepository.findLinkValidUntil("q1")).toBeNull();
  });
  it("lets any other database error through", async () => {
    state.respond = () => Object.assign(new Error("lost"), { code: "08006" });
    await expect(quotePublicRepository.findLinkValidUntil("q1")).rejects.toThrow();
  });
});

const NEW_DATE = new Date("2026-12-17T00:00:00Z");
const isSelectOf = (text: string, table: string) => text.startsWith("select") && text.includes(table);
const expiryWrites = () => state.queries.filter((q) => q.text.startsWith("insert into \"quote_link_expiry\""));

/** Fake database for updateSentInfo: the quote row (previous send time, org) and whether an expiry row exists. */
function respondWith(opts: { sentAt: Date | null; hasExpiry: boolean; missingTable?: boolean }) {
  state.respond = (text) => {
    if (text.includes("quote_link_expiry") && opts.missingTable) return Object.assign(new Error("relation does not exist"), { code: "42P01" });
    if (isSelectOf(text, "quote_link_expiry")) return { rows: opts.hasExpiry ? [[NEW_DATE]] : [] };
    if (text.startsWith("select")) return { rows: [[opts.sentAt, "org1"]] };
    return { rows: [] };
  };
}

describe("updateSentInfo", () => {
  it("never writes an end date when none is passed", async () => {
    respondWith({ sentAt: null, hasExpiry: false });
    await quotePublicRepository.updateSentInfo("q1", "sms");
    expect(expiryWrites()).toHaveLength(0);
  });
  it("writes the end date on the first send", async () => {
    respondWith({ sentAt: null, hasExpiry: false });
    await quotePublicRepository.updateSentInfo("q1", "sms", NEW_DATE);
    expect(expiryWrites()).toHaveLength(1);
    expect(state.queries.find((q) => q.text.startsWith("update"))?.text).not.toContain("quote_link_valid_until");
  });
  it("renews the end date on a re-send when the quote already has one", async () => {
    respondWith({ sentAt: new Date("2026-12-01T00:00:00Z"), hasExpiry: true });
    await quotePublicRepository.updateSentInfo("q1", "sms", NEW_DATE);
    expect(expiryWrites()).toHaveLength(1);
  });
  it("keeps a never-ending link on a re-send of a quote first sent before the agency had settings", async () => {
    respondWith({ sentAt: new Date("2026-12-01T00:00:00Z"), hasExpiry: false });
    await quotePublicRepository.updateSentInfo("q1", "sms", NEW_DATE);
    expect(expiryWrites()).toHaveLength(0);
  });
  it("does not fail the send when the table does not exist yet", async () => {
    respondWith({ sentAt: null, hasExpiry: false, missingTable: true });
    await expect(quotePublicRepository.updateSentInfo("q1", "sms", NEW_DATE)).resolves.toBeUndefined();
  });
});
