import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({ error: null as unknown }));

vi.mock("../../config/database", () => {
  // A chainable stand-in for a drizzle query that rejects (or resolves empty) when awaited.
  const chain = (): unknown =>
    new Proxy(function noop() {}, {
      get: (_t, prop) => (prop === "then" ? (res: (v: unknown) => void, rej: (e: unknown) => void) => (state.error ? rej(state.error) : res([])) : chain()),
      apply: () => chain(),
    });
  return { db: { select: chain, insert: chain, update: chain, delete: chain } };
});

import { messageTemplatesRepository as repo } from "./message-templates.repository";

const missing = Object.assign(new Error("relation does not exist"), { code: "42P01" });

beforeEach(() => { state.error = null; });

describe("messageTemplatesRepository when the table is not there yet", () => {
  it("reads answer 'no drafts'", async () => {
    state.error = missing;
    await expect(repo.listActive("o1", "c1")).resolves.toEqual([]);
    await expect(repo.listSupersededNames("o1", "c1")).resolves.toEqual([]);
    await expect(repo.findById("o1", "d1")).resolves.toBeNull();
  });
  it("sees the code through a wrapped driver error", async () => {
    state.error = Object.assign(new Error("wrapped"), { cause: missing });
    await expect(repo.listActive("o1", "c1")).resolves.toEqual([]);
  });
  it("writes fail with a plain 503", async () => {
    state.error = missing;
    await expect(repo.markSuperseded("o1", ["d1"])).rejects.toMatchObject({ statusCode: 503 });
    await expect(repo.deleteDraft("o1", "d1")).rejects.toMatchObject({ statusCode: 503 });
  });
  it("other errors are not swallowed", async () => {
    state.error = new Error("connection reset");
    await expect(repo.listActive("o1", "c1")).rejects.toThrow("connection reset");
  });
  it("skips the query entirely for an empty id list", async () => {
    state.error = new Error("must not run");
    await expect(repo.markSuperseded("o1", [])).resolves.toBeUndefined();
  });
});
