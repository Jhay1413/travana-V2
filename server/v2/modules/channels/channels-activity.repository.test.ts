import { describe, it, expect, vi, beforeEach } from "vitest";

// A chainable stand-in for the Drizzle builder: every call returns itself and awaiting it rejects with `failure`.
const state = vi.hoisted(() => ({ failure: undefined as unknown, rows: [] as unknown[] }));
vi.mock("../../config/database", () => {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  for (const m of ["select", "from", "where", "limit", "innerJoin", "leftJoin", "orderBy"]) chain[m] = vi.fn(self);
  chain.then = (resolve: (v: unknown) => void, reject: (e: unknown) => void) => (state.failure ? reject(state.failure) : resolve(state.rows));
  return { db: { ...chain } };
});

import { channelsActivityRepository as repo } from "./channels-activity.repository";

beforeEach(() => {
  state.failure = undefined;
  state.rows = [];
});

const missingTable = Object.assign(new Error("relation \"channel_events\" does not exist"), { code: "42P01" });

describe("listEvents before the channel_events table exists", () => {
  it("answers an empty list", async () => {
    state.failure = missingTable;
    expect(await repo.listEvents("org-1", 20)).toEqual([]);
  });

  it("recognises the error when the driver wraps it in `cause`", async () => {
    state.failure = Object.assign(new Error("wrapped"), { cause: missingTable });
    expect(await repo.listEvents("org-1", 20)).toEqual([]);
  });

  it("still throws any other database error", async () => {
    state.failure = new Error("connection reset");
    await expect(repo.listEvents("org-1", 20)).rejects.toThrow("connection reset");
  });

  it("maps rows normally when the table exists", async () => {
    state.rows = [{ id: "1", channelType: "whatsapp", channelId: "w", channelName: null, event: "disconnected", actorName: null, createdAt: new Date() }];
    const rows = await repo.listEvents("org-1", 20);
    expect(rows[0].event).toBe("disconnected");
  });
});
