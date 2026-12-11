import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  queries: [] as Array<{ text: string; values: unknown[] }>,
  respond: (_text: string): { rows: unknown[] } | Error => ({ rows: [] }),
}));

vi.mock("../../config/database", async () => {
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const fakePool = {
    query: async (q: string | { text: string; values?: unknown[] }, values?: unknown[]) => {
      const text = typeof q === "string" ? q : q.text;
      state.queries.push({ text, values: typeof q === "string" ? (values ?? []) : (q.values ?? values ?? []) });
      const answer = state.respond(text);
      if (answer instanceof Error) throw answer;
      return { rows: answer.rows, rowCount: answer.rows.length, fields: [] };
    },
  };
  return { db: drizzle(fakePool as never) };
});
vi.mock("../quote/quote-public.repository", () => ({ quotePublicRepository: { findNotifyInfo: vi.fn() } }));

import { isUndefinedTable, quoteMessageRepository } from "./quote-message.repository";

const pgError = (code: string, wrapped = false) => {
  const inner = Object.assign(new Error("relation does not exist"), { code });
  return wrapped ? Object.assign(new Error("Failed query"), { cause: inner }) : inner;
};

beforeEach(() => {
  state.queries.length = 0;
  state.respond = () => ({ rows: [] });
});

describe("isUndefinedTable", () => {
  it("sees 42P01 directly and wrapped", () => {
    expect(isUndefinedTable(pgError("42P01"))).toBe(true);
    expect(isUndefinedTable(pgError("42P01", true))).toBe(true);
    expect(isUndefinedTable(pgError("23505"))).toBe(false);
    expect(isUndefinedTable("nope")).toBe(false);
  });
});

describe("quoteMessageRepository.findByOrg", () => {
  it("is null when the agency has no row", async () => {
    expect(await quoteMessageRepository.findByOrg("o1")).toBeNull();
    expect(state.queries[0]?.values).toContain("o1");
  });
  it("is null (defaults) when the table does not exist yet", async () => {
    state.respond = () => pgError("42P01", true);
    expect(await quoteMessageRepository.findByOrg("o1")).toBeNull();
  });
  it("lets any other database error through", async () => {
    state.respond = () => pgError("08006");
    await expect(quoteMessageRepository.findByOrg("o1")).rejects.toThrow();
  });
  it("maps the row", async () => {
    state.respond = () => ({ rows: [[null, true, 14]] });
    expect(await quoteMessageRepository.findByOrg("o1")).toEqual({ body: null, signOffAgent: true, linkDays: 14 });
  });
});

describe("quoteMessageRepository.upsert", () => {
  const input = { body: null, signOffAgent: false, linkDays: 7 };
  it("answers a plain 503 when the table does not exist yet", async () => {
    state.respond = () => pgError("42P01", true);
    await expect(quoteMessageRepository.upsert("o1", input, "u1")).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringContaining("can't be saved until the latest database update has been applied"),
    });
  });
  it("lets any other database error through unchanged", async () => {
    state.respond = () => pgError("08006");
    await expect(quoteMessageRepository.upsert("o1", input, "u1")).rejects.toMatchObject({ code: "08006" });
  });
});
