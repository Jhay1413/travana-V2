import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { portalConversationState, portalMessages } from "@shared/schema";
import { makeClient, makeOrg, makeUser, truncateAll } from "../../test/factories";
import { portalInboxRepository as repo } from "./portal-inbox.repository";
import type { PortalInboxListParams } from "./portal-inbox.types";

// Needs a real Postgres (run with `npm run test:integration`; excluded from `npm test`). Covers what the unit tests can
// only assert as SQL text: the org scope, the lazily-missing state row, newest-activity ordering, pagination, the
// status / assignment / unread / search filters and the badge counts, against the real tables.

const NOW = new Date("2026-12-04T12:00:00Z");
const base: PortalInboxListParams = { page: 1, pageSize: 30 };

let orgA: { id: string };
let orgB: { id: string };
let agent: { id: string };

async function say(clientId: string, sender: "client" | "agent", text: string, at: string): Promise<void> {
  await db.insert(portalMessages).values({ clientId, sender, text, createdAt: new Date(at), ...(sender === "agent" ? { agentName: "Ann" } : {}) });
}

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
  agent = await makeUser();
});

describe("list: scope and lazily-missing state", () => {
  it("lists only the caller's org, only clients with messages, and a client without a state row as open / unassigned / unread", async () => {
    const mine = await makeClient({ orgId: orgA.id, firstName: "Sam", surename: "Mine" });
    const theirs = await makeClient({ orgId: orgB.id, firstName: "Tim", surename: "Theirs" });
    const silent = await makeClient({ orgId: orgA.id, firstName: "Quiet", surename: "Client" });
    await say(mine.id, "client", "Hello", "2026-12-03T09:00:00Z");
    await say(theirs.id, "client", "Hi", "2026-12-03T09:00:00Z");

    const out = await repo.list(orgA.id, base, agent.id, NOW);
    expect(out.total).toBe(1);
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({ clientId: mine.id, status: "open", assignedUserId: null, unreadCount: 1 });
    expect(out.rows.map((r) => r.clientId)).not.toContain(theirs.id);
    expect(out.rows.map((r) => r.clientId)).not.toContain(silent.id);

    expect(await repo.findOne(orgA.id, theirs.id)).toBeNull();
    expect(await repo.findOne(orgB.id, theirs.id)).not.toBeNull();
  });
});

describe("rollout default for a client with messages but NO state row", () => {
  it("agent spoke last: Done (out of Open, out of the badge); customer spoke last: Open; a state row then rules", async () => {
    const answered = await makeClient({ orgId: orgA.id });
    const waiting = await makeClient({ orgId: orgA.id });
    await say(answered.id, "client", "hi", "2026-12-01T09:00:00Z");
    await say(answered.id, "agent", "hello", "2026-12-01T10:00:00Z");
    await say(waiting.id, "agent", "hello", "2026-12-01T09:00:00Z");
    await say(waiting.id, "client", "thanks", "2026-12-01T10:00:00Z");
    const ids = async (status: "open" | "done") =>
      (await repo.list(orgA.id, { ...base, status }, agent.id, NOW)).rows.map((r) => r.clientId);
    expect(await ids("open")).toEqual([waiting.id]);
    expect(await ids("done")).toEqual([answered.id]);
    expect((await repo.findOne(orgA.id, answered.id))?.status).toBe("done");
    expect((await repo.badgeCounts(orgA.id, agent.id, NOW)).open).toBe(1);

    // Once a row exists it rules: an explicit Open row shows the answered chat in Open.
    await repo.applyState(orgA.id, answered.id, { status: "open" });
    expect(await ids("open")).toHaveLength(2);
    // A write that creates the row keeps the Done default via statusIfNew.
    const other = await makeClient({ orgId: orgA.id });
    await say(other.id, "agent", "hello", "2026-12-01T09:00:00Z");
    await repo.applyState(orgA.id, other.id, { staffLastReadAt: "now", statusIfNew: "done" });
    expect((await repo.findOne(orgA.id, other.id))?.status).toBe("done");
  });
});

describe("list: ordering and pagination", () => {
  it("newest activity first, whoever spoke last; pages do not overlap", async () => {
    const a = await makeClient({ orgId: orgA.id });
    const b = await makeClient({ orgId: orgA.id });
    const c = await makeClient({ orgId: orgA.id });
    await say(a.id, "client", "oldest", "2026-12-01T09:00:00Z");
    await say(b.id, "client", "middle", "2026-12-02T09:00:00Z");
    await say(c.id, "client", "newest", "2026-12-03T09:00:00Z");
    await say(a.id, "agent", "reply to the oldest, now the newest", "2026-12-03T10:00:00Z");

    const all = await repo.list(orgA.id, base, agent.id, NOW);
    expect(all.rows.map((r) => r.clientId)).toEqual([a.id, c.id, b.id]);

    const page1 = await repo.list(orgA.id, { page: 1, pageSize: 2 }, agent.id, NOW);
    const page2 = await repo.list(orgA.id, { page: 2, pageSize: 2 }, agent.id, NOW);
    expect(page1.total).toBe(3);
    expect([...page1.rows, ...page2.rows].map((r) => r.clientId)).toEqual([a.id, c.id, b.id]);
  });
});

describe("list: filters", () => {
  it("status tabs: open (incl. a lapsed snooze), snoozed (future), done", async () => {
    const open = await makeClient({ orgId: orgA.id });
    const lapsed = await makeClient({ orgId: orgA.id });
    const snoozed = await makeClient({ orgId: orgA.id });
    const done = await makeClient({ orgId: orgA.id });
    for (const c of [open, lapsed, snoozed, done]) await say(c.id, "client", "hi", "2026-12-03T09:00:00Z");
    await db.insert(portalConversationState).values([
      { orgId: orgA.id, clientId: lapsed.id, status: "open", snoozedUntil: new Date("2026-12-04T11:00:00Z") },
      { orgId: orgA.id, clientId: snoozed.id, status: "open", snoozedUntil: new Date("2026-12-05T09:00:00Z") },
      { orgId: orgA.id, clientId: done.id, status: "done" },
    ]);
    const ids = async (status: "open" | "snoozed" | "done") =>
      (await repo.list(orgA.id, { ...base, status }, agent.id, NOW)).rows.map((r) => r.clientId).sort();
    expect(await ids("open")).toEqual([open.id, lapsed.id].sort());
    expect(await ids("snoozed")).toEqual([snoozed.id]);
    expect(await ids("done")).toEqual([done.id]);
  });

  it("assignment and unread", async () => {
    const mine = await makeClient({ orgId: orgA.id });
    const free = await makeClient({ orgId: orgA.id });
    await say(mine.id, "client", "a", "2026-12-03T09:00:00Z");
    await say(free.id, "client", "b", "2026-12-03T09:00:00Z");
    await db.insert(portalConversationState).values([
      { orgId: orgA.id, clientId: mine.id, assignedUserId: agent.id, staffLastReadAt: new Date("2026-12-03T09:30:00Z") },
    ]);
    const list = (over: Partial<PortalInboxListParams>) => repo.list(orgA.id, { ...base, ...over }, agent.id, NOW);
    expect((await list({ assignedTo: "me" })).rows.map((r) => r.clientId)).toEqual([mine.id]);
    expect((await list({ assignedTo: "unassigned" })).rows.map((r) => r.clientId)).toEqual([free.id]);
    expect((await list({ assignedTo: "me_and_unassigned" })).total).toBe(2);
    // mine was read after the customer's message; free never was.
    expect((await list({ unread: true })).rows.map((r) => r.clientId)).toEqual([free.id]);
  });

  it("search finds the client name or a message's text, and treats % and _ literally", async () => {
    const sam = await makeClient({ orgId: orgA.id, firstName: "Sam", surename: "Traveller" });
    const bea = await makeClient({ orgId: orgA.id, firstName: "Bea", surename: "Other" });
    await say(sam.id, "client", "Looking at Cyprus", "2026-12-03T09:00:00Z");
    await say(bea.id, "client", "50% deposit please", "2026-12-03T09:00:00Z");
    const find = async (search: string) => (await repo.list(orgA.id, { ...base, search }, agent.id, NOW)).rows.map((r) => r.clientId);
    expect(await find("sam trav")).toEqual([sam.id]);
    expect(await find("cyprus")).toEqual([sam.id]);
    expect(await find("50%")).toEqual([bea.id]);
    expect(await find("%")).toEqual([bea.id]);
    expect(await find("_")).toEqual([]);
  });
});

describe("findLastMessages, listMessages and badge counts", () => {
  it("the newest message per client; messages newest-first with a working cursor", async () => {
    const c = await makeClient({ orgId: orgA.id });
    await say(c.id, "client", "one", "2026-12-01T09:00:00Z");
    await say(c.id, "agent", "two", "2026-12-02T09:00:00Z");
    await say(c.id, "client", "three", "2026-12-03T09:00:00Z");
    expect((await repo.findLastMessages([c.id])).get(c.id)).toMatchObject({ text: "three", sender: "client" });

    const first = await repo.listMessages(c.id, 2);
    expect(first.rows.map((m) => m.text)).toEqual(["three", "two"]);
    expect(first.hasMore).toBe(true);
    const next = await repo.listMessages(c.id, 2, first.rows[first.rows.length - 1].id);
    expect(next.rows.map((m) => m.text)).toEqual(["one"]);
    expect(next.hasMore).toBe(false);
  });

  it("badge counts cover open / snoozed / unassigned / unanswered / unread, per org", async () => {
    const waiting = await makeClient({ orgId: orgA.id });
    const answered = await makeClient({ orgId: orgA.id });
    const snoozed = await makeClient({ orgId: orgA.id });
    const other = await makeClient({ orgId: orgB.id });
    await say(waiting.id, "client", "hi", "2026-12-03T09:00:00Z");
    await say(answered.id, "client", "hi", "2026-12-03T09:00:00Z");
    await say(answered.id, "agent", "hello", "2026-12-03T10:00:00Z");
    await say(snoozed.id, "client", "hi", "2026-12-03T09:00:00Z");
    await say(other.id, "client", "hi", "2026-12-03T09:00:00Z");
    await db.insert(portalConversationState).values([
      { orgId: orgA.id, clientId: answered.id, assignedUserId: agent.id, staffLastReadAt: new Date("2026-12-03T10:00:00Z") },
      { orgId: orgA.id, clientId: snoozed.id, snoozedUntil: new Date("2026-12-09T09:00:00Z") },
    ]);
    expect(await repo.badgeCounts(orgA.id, agent.id, NOW)).toEqual({
      open: 2, snoozed: 1, unassigned: 1, unanswered: 1, unansweredMine: 0, unread: 1, unreadMine: 0,
    });
  });
});

describe("applyState", () => {
  it("creates the row on first use and changes only the given fields afterwards; one row per client", async () => {
    const c = await makeClient({ orgId: orgA.id });
    await repo.applyState(orgA.id, c.id, { assignedUserId: agent.id });
    await repo.applyState(orgA.id, c.id, { status: "done" });
    const rows = await db.select().from(portalConversationState).where(eq(portalConversationState.clientId, c.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "done", assignedUserId: agent.id, orgId: orgA.id });
  });
});
