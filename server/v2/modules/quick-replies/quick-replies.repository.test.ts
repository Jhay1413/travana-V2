import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  respond: (): { rows: unknown[] } | Error => ({ rows: [] }),
}));

vi.mock("../../config/database", async () => {
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const fakePool = {
    query: async () => {
      const answer = state.respond();
      if (answer instanceof Error) throw answer;
      return { rows: answer.rows, rowCount: answer.rows.length, fields: [] };
    },
  };
  return { db: drizzle(fakePool as never) };
});

import { quickRepliesRepository as repo } from "./quick-replies.repository";

const pgError = (code: string, wrapped = false) => {
  const inner = Object.assign(new Error("relation does not exist"), { code });
  return wrapped ? Object.assign(new Error("Failed query"), { cause: inner }) : inner;
};
const data = { title: "Hello", body: "Hi", channels: ["whatsapp" as const], visibility: "team" as const, ownerUserId: null };

beforeEach(() => {
  state.respond = () => ({ rows: [] });
});

describe("quick replies repository without the table", () => {
  const sentence = "can't be saved until the latest database update has been applied";
  it("reads see no rows", async () => {
    state.respond = () => pgError("42P01", true);
    expect(await repo.listVisible("o1", "u1")).toEqual([]);
    expect(await repo.findVisibleById("o1", "u1", "r1")).toBeNull();
  });
  it("insert, update and delete answer the plain 503", async () => {
    state.respond = () => pgError("42P01", true);
    await expect(repo.insert("o1", "u1", data)).rejects.toMatchObject({ statusCode: 503, message: expect.stringContaining(sentence) });
    await expect(repo.update("o1", "u1", "r1", data)).rejects.toMatchObject({ statusCode: 503, message: expect.stringContaining(sentence) });
    await expect(repo.delete("o1", "u1", "r1")).rejects.toMatchObject({ statusCode: 503, message: expect.stringContaining(sentence) });
  });
  it("other database errors pass through unchanged", async () => {
    state.respond = () => pgError("08006");
    await expect(repo.insert("o1", "u1", data)).rejects.toMatchObject({ code: "08006" });
    await expect(repo.delete("o1", "u1", "r1")).rejects.toMatchObject({ code: "08006" });
  });
  it("delete says false when nothing matched", async () => {
    expect(await repo.delete("o1", "u1", "r1")).toBe(false);
  });
});
