import { beforeEach, describe, expect, it, vi } from "vitest";

// A real drizzle instance over a fake pool: nothing connects; every statement the repository builds is captured as text
// plus params, so the scoping, filters, ordering and escaping can be asserted without a database.
const captured = vi.hoisted(() => ({ queries: [] as Array<{ text: string; values: unknown[] }>, rows: [] as unknown[][][] }));

vi.mock("../../config/database", async () => {
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const fakePool = {
    query: async (q: string | { text: string; values?: unknown[]; rowMode?: string }, values?: unknown[]) => {
      const text = typeof q === "string" ? q : q.text;
      const vals = typeof q === "string" ? (values ?? []) : (q.values ?? values ?? []);
      captured.queries.push({ text, values: vals });
      return { rows: captured.rows.shift() ?? [], rowCount: 0, fields: [] };
    },
  };
  return { db: drizzle(fakePool as never) };
});

import { portalInboxRepository as repo } from "./portal-inbox.repository";
import type { PortalInboxListParams } from "./portal-inbox.types";

const ORG = "org-a";
const ME = "user-me";
const NOW = new Date("2026-12-04T12:00:00Z");
const base: PortalInboxListParams = { page: 1, pageSize: 30 };
const rowsQuery = () => captured.queries[0];
const countQuery = () => captured.queries[1];

// A conversation with NO state row is Done when the last message is the agent's, Open when it is the customer's.
const LAST_IS_AGENT = `("last_agent_at" is not null and ("last_customer_at" is null or "last_agent_at" > "last_customer_at"))`;
const EFFECTIVE_STATUS = `coalesce("portal_conversation_state"."status", case when ${LAST_IS_AGENT} then 'done' else 'open' end)`;

/** One database row in the select's column order (a state-less conversation unless overridden). */
function row(clientId: string, over: { total?: string } = {}): unknown[] {
  return [
    clientId, ORG, "Sam", "Traveller", "07700900000", null,
    "2026-12-01T09:00:00.000Z", "2026-12-03T09:00:00.000Z", "2026-12-03T09:00:00.000Z", null, "1",
    "open", null, null, null, null, null, null, null, null, over.total ?? "1",
  ];
}

beforeEach(() => {
  captured.queries.length = 0;
  captured.rows.length = 0;
});

describe("list: org scope (every query is scoped by the CLIENT's org)", () => {
  it("scopes the rows and the aggregate by the caller's org, hides soft-deleted clients, and needs ONE query (the total rides on a window count)", async () => {
    await repo.list(ORG, base, ME, NOW);
    expect(captured.queries).toHaveLength(1);
    const q = rowsQuery();
    expect(q.text).toContain(`"client_table"."org_id" = $`);
    expect(q.values.filter((v) => v === ORG).length).toBeGreaterThanOrEqual(2); // outer where + the aggregate's own
    expect(q.text).toContain(`"client_table"."deleted_at" is null`);
    expect(q.text).toContain("count(*) over()");
  });

  it("is driven from portal_messages: only clients that have messages are conversations", async () => {
    await repo.list(ORG, base, ME, NOW);
    expect(rowsQuery().text).toContain(`from "portal_messages"`);
    expect(rowsQuery().text).toContain(`inner join "client_table"`);
    expect(rowsQuery().text).toMatch(/inner join \(select .*from "portal_messages"/s);
  });

  it("left-joins the state row, so a client with no state row still lists", async () => {
    await repo.list(ORG, base, ME, NOW);
    expect(rowsQuery().text).toContain(`left join "portal_conversation_state"`);
    expect(rowsQuery().text).not.toMatch(/inner join "portal_conversation_state"/);
  });

  it("a single-client read (findOne) pins both the org and the client", async () => {
    await repo.findOne(ORG, "c1");
    const { text, values } = captured.queries[0];
    expect(text).toContain(`"client_table"."org_id" = $`);
    expect(text).toContain(`"client_table"."id" = $`);
    expect(values).toEqual(expect.arrayContaining([ORG, "c1"]));
  });
});

describe("list: ordering and pagination", () => {
  it("newest activity first with a stable tie-break, and page/page_size become limit/offset", async () => {
    await repo.list(ORG, { page: 3, pageSize: 20 }, ME, NOW);
    const { text, values } = rowsQuery();
    expect(text).toMatch(/order by "last_message_at" desc, "client_table"\."id" desc/);
    expect(text).toContain("limit $");
    expect(text).toContain("offset $");
    expect(values).toEqual(expect.arrayContaining([20, 40]));
  });

  it("takes the total from the window count carried by the page's rows (no second query)", async () => {
    captured.rows.push([row("c1", { total: "61" })]);
    const out = await repo.list(ORG, { ...base, status: "open" }, ME, NOW);
    expect(out.total).toBe(61);
    expect(captured.queries).toHaveLength(1);
  });

  it("a page past the end has no rows to carry the total: only then a count runs, over the same filters", async () => {
    captured.rows.push([], [["61"]]);
    const out = await repo.list(ORG, { page: 5, pageSize: 30, status: "open" }, ME, NOW);
    expect(out).toEqual({ rows: [], total: 61 });
    expect(countQuery().text).toContain("count(*)");
    expect(countQuery().text).toContain(EFFECTIVE_STATUS + ` <> 'done'`);
  });

  it("an empty first page needs no count", async () => {
    const out = await repo.list(ORG, base, ME, NOW);
    expect(out).toEqual({ rows: [], total: 0 });
    expect(captured.queries).toHaveLength(1);
  });
});

describe("list: filters", () => {
  const where = async (over: Partial<PortalInboxListParams>) => {
    captured.queries.length = 0;
    await repo.list(ORG, { ...base, ...over }, ME, NOW);
    return rowsQuery();
  };

  it("open: not done and not snoozed into the future (a lapsed snooze is open again)", async () => {
    const { text, values } = await where({ status: "open" });
    expect(text).toContain(EFFECTIVE_STATUS + ` <> 'done'`);
    expect(text).toContain(`"portal_conversation_state"."snoozed_until" is null or "portal_conversation_state"."snoozed_until" <= $`);
    expect(values).toContain(NOW.toISOString());
  });

  it("snoozed: not done and snoozed_until in the future", async () => {
    const { text } = await where({ status: "snoozed" });
    expect(text).toContain(`"portal_conversation_state"."snoozed_until" > $`);
    expect(text).toContain(EFFECTIVE_STATUS + ` <> 'done'`);
  });

  it("done: the effective status is done (a state row's status rules; with no row, the agent spoke last)", async () => {
    const { text } = await where({ status: "done" });
    expect(text).toContain(EFFECTIVE_STATUS + ` = 'done'`);
  });

  it("no state row: customer-last reads Open and agent-last reads Done, in the SAME predicate every filter shares", async () => {
    for (const status of ["open", "snoozed", "done"] as const) {
      const { text } = await where({ status });
      expect(text).toContain(`case when ${LAST_IS_AGENT} then 'done' else 'open' end`);
    }
    // The row's own status column also carries the effective status, so the DTO agrees with the filters.
    expect(rowsQuery().text).toContain(`select "client_table"."id", "client_table"."org_id"`);
    expect(rowsQuery().text).toMatch(/coalesce\("portal_conversation_state"\."status", case when .* end\), "portal_conversation_state"\."snoozed_until"/);
  });

  it("assigned to me / unassigned / me-and-unassigned / a given user", async () => {
    let q = await where({ assignedTo: "me" });
    expect(q.text).toContain(`"portal_conversation_state"."assigned_user_id" = $`);
    expect(q.values).toContain(ME);
    q = await where({ assignedTo: "unassigned" });
    expect(q.text).toContain(`"portal_conversation_state"."assigned_user_id" is null`);
    q = await where({ assignedTo: "me_and_unassigned" });
    expect(q.text).toContain(`"portal_conversation_state"."assigned_user_id" is null or "portal_conversation_state"."assigned_user_id" = $`);
    q = await where({ assignedTo: "user-9" });
    expect(q.values).toContain("user-9");
  });

  it("'me' for a caller with no user id matches nothing rather than everything", async () => {
    captured.queries.length = 0;
    await repo.list(ORG, { ...base, assignedTo: "me" }, null, NOW);
    expect(rowsQuery().text).toContain("false");
  });

  it("unread: the aggregate's unread count is above zero", async () => {
    const { text } = await where({ unread: true });
    expect(text).toContain(`and "unread_count" > 0`);
  });

  it("unread counts customer messages newer than staff_last_read_at (all of them when never read)", async () => {
    const { text } = await where({});
    expect(text).toContain(`"portal_messages"."sender" = 'client' and ("portal_conversation_state"."staff_last_read_at" is null or coalesce("portal_messages"."created_at", 'epoch'::timestamptz) > "portal_conversation_state"."staff_last_read_at")`);
  });

  it("an automatic reply (agent row, no user, the automatic sender name) is not staff answering: left out of last_agent_at", async () => {
    const { text, values } = await where({});
    expect(text).toContain(`filter (where "portal_messages"."sender" = 'agent' and not ("portal_messages"."agent_id" is null and "portal_messages"."agent_name" = $`);
    expect(values).toContain("Your Travel Agent");
  });

  it("clientId narrows the aggregate itself (not just the outer query)", async () => {
    const { text, values } = await where({ clientId: "c1" });
    expect(text).toContain(`"portal_messages"."client_id" = $`);
    expect(values).toContain("c1");
  });

  it("search matches every word against the full name, or the message text, with LIKE wildcards escaped", async () => {
    const { text, values } = await where({ search: "100%_off sam" });
    expect(text).toContain(`concat_ws(' ', "client_table"."firstName", "client_table"."surename") ilike $`);
    expect(text).toContain(`"pm_search"."text" ilike $`);
    expect(values).toEqual(expect.arrayContaining(["%100\\%\\_off%", "%sam%", "%100\\%\\_off sam%"]));
    expect(values).not.toContain("%100%_off%");
  });

  it("a search of only spaces adds no condition", async () => {
    const plain = await where({});
    const spaced = await where({ search: "   " });
    expect(spaced.text).toBe(plain.text);
  });
});

describe("list: row mapping", () => {
  it("maps database rows (timestamps may arrive as strings) to dates, a missing state row to nulls, and the assignee to a name", async () => {
    captured.rows.push(
      [
        [
          "c1", ORG, "Sam", "Traveller", "07700900000", "sam@example.com",
          "2026-12-01T09:00:00.000Z", "2026-12-03T09:00:00.000Z", "2026-12-03T09:00:00.000Z", null, "2",
          "open", null, null, null, null, null, null, null, null, "2",
        ],
        [
          "c2", ORG, "Bea", null, "0", null,
          "2026-12-01T09:00:00.000Z", "2026-12-02T09:00:00.000Z", null, "2026-12-02T09:00:00.000Z", "0",
          "done", "2026-12-09T09:00:00.000Z", "u1", "Ann", "Agent", "ann", "sales", "2026-12-02T10:00:00.000Z",
          "2026-12-02T10:05:00.000Z", "2",
        ],
      ],
    );
    const out = await repo.list(ORG, base, ME, NOW);
    expect(out.total).toBe(2);
    const [a, b] = out.rows;
    expect(a).toMatchObject({ clientId: "c1", status: "open", assignedUserId: null, assigneeName: null, conversationType: null, unreadCount: 2, lastAgentAt: null, stateUpdatedAt: null });
    expect(b.stateUpdatedAt).toEqual(new Date("2026-12-02T10:05:00.000Z"));
    expect(a.lastMessageAt).toEqual(new Date("2026-12-03T09:00:00.000Z"));
    expect(b).toMatchObject({ status: "done", assignedUserId: "u1", assigneeName: "Ann Agent", conversationType: "sales", unreadCount: 0, lastCustomerAt: null });
    expect(b.snoozedUntil).toEqual(new Date("2026-12-09T09:00:00.000Z"));
    expect(b.staffLastReadAt).toEqual(new Date("2026-12-02T10:00:00.000Z"));
  });
});

describe("findLastMessages", () => {
  it("one DISTINCT ON query for the page's clients; none for an empty page", async () => {
    expect((await repo.findLastMessages([])).size).toBe(0);
    expect(captured.queries).toHaveLength(0);
    captured.rows.push([]);
    await repo.findLastMessages(["c1", "c2"]);
    expect(captured.queries[0].text).toContain("DISTINCT ON (client_id)");
    expect(captured.queries[0].values).toEqual(["c1", "c2"]);
  });
});

describe("listMessages", () => {
  it("newest first, one over the limit to detect more, scoped to the client", async () => {
    await repo.listMessages("c1", 20);
    const { text, values } = captured.queries[0];
    expect(text).toContain(`"portal_messages"."client_id" = $`);
    // A row with no created_at sorts as the OLDEST (epoch), never first (Postgres puts NULLs first in DESC order).
    expect(text).toContain(`order by coalesce("portal_messages"."created_at", 'epoch'::timestamptz) desc, "portal_messages"."id" desc`);
    expect(values).toEqual(expect.arrayContaining(["c1", 21]));
  });

  it("a legacy message with no time is returned as the epoch, the value it sorts by", async () => {
    captured.rows.push([["m1", "client", null, null, "old", null]]);
    const page = await repo.listMessages("c1", 20);
    expect(page.rows[0].createdAt).toEqual(new Date(0));
  });

  it("the cursor means strictly older than that message (created_at, then id), within the same client", async () => {
    await repo.listMessages("c1", 20, "m9");
    const { text, values } = captured.queries[0];
    expect(text).toContain(`(coalesce("portal_messages"."created_at", 'epoch'::timestamptz), "portal_messages"."id") < (select coalesce(pm_c.created_at, 'epoch'::timestamptz), pm_c.id from portal_messages pm_c where pm_c.id = $`);
    expect(text).toContain(`pm_c.client_id = $`);
    expect(values).toEqual(expect.arrayContaining(["m9", "c1"]));
  });

  it("reports hasMore when the extra row comes back, and trims it", async () => {
    captured.rows.push([
      ["m3", "agent", "u1", "Ann", "c", "2026-12-03T10:00:00.000Z"],
      ["m2", "client", null, null, "b", "2026-12-03T09:00:00.000Z"],
      ["m1", "client", null, null, "a", "2026-12-03T08:00:00.000Z"],
    ]);
    const page = await repo.listMessages("c1", 2);
    expect(page.hasMore).toBe(true);
    expect(page.rows.map((m) => m.id)).toEqual(["m3", "m2"]);
    expect(page.rows[0].createdAt).toEqual(new Date("2026-12-03T10:00:00.000Z"));
  });
});

describe("applyState", () => {
  it("upserts on the client (unique), changing only the given fields plus updated_at", async () => {
    await repo.applyState(ORG, "c1", { status: "open", snoozedUntil: null });
    const { text } = captured.queries[0];
    expect(text).toContain(`insert into "portal_conversation_state"`);
    expect(text).toContain(`on conflict ("client_id") do update set`);
    expect(text).toMatch(/"status" = \$\d+/);
    expect(text).toContain(`"snoozed_until" = $`);
    expect(text).toContain(`"updated_at" = now()`);
    expect(text).not.toContain(`"assigned_user_id" = `);
    expect(text).not.toContain(`"org_id" = `); // the org of an existing row is never rewritten
  });

  it("assigning stamps assigned_at; unassigning clears it", async () => {
    await repo.applyState(ORG, "c1", { assignedUserId: "u2" });
    expect(captured.queries[0].text).toContain(`"assigned_at" = now()`);
    await repo.applyState(ORG, "c1", { assignedUserId: null });
    expect(captured.queries[1].text).toContain(`"assigned_at" = $`);
  });

  it("a claim (auto-assign on reply) takes the user only when nobody is assigned at the moment of the write", async () => {
    await repo.applyState(ORG, "c1", { assignedUserIdIfUnassigned: "u2" });
    const { text, values } = captured.queries[0];
    // New row: the user. Existing row: coalesce(existing assignee, user) and assigned_at only if it was empty.
    expect(text).toContain(`"assigned_user_id" = coalesce("portal_conversation_state"."assigned_user_id", $`);
    expect(text).toContain(`"assigned_at" = case when "portal_conversation_state"."assigned_user_id" is null then now() else "portal_conversation_state"."assigned_at" end`);
    expect(values.filter((v) => v === "u2").length).toBe(2);
  });

  it("statusIfNew applies to a NEW row only (never in the update), so a write cannot flip a state-less Done conversation to Open", async () => {
    await repo.applyState(ORG, "c1", { staffLastReadAt: "now", statusIfNew: "done" });
    const { text, values } = captured.queries[0];
    expect(text).toMatch(/insert into "portal_conversation_state" \([^)]*"status"[^)]*\)/);
    expect(values).toContain("done");
    const update = text.slice(text.indexOf("do update set"));
    expect(update).not.toContain(`"status"`);
  });

  it("an explicit status in the patch wins over statusIfNew, and updates the row", async () => {
    await repo.applyState(ORG, "c1", { status: "open", statusIfNew: "done" });
    const { text, values } = captured.queries[0];
    expect(text.slice(text.indexOf("do update set"))).toContain(`"status" = $`);
    expect(values).not.toContain("done");
  });

  it("read uses the database clock; mark-unread uses the given time", async () => {
    await repo.applyState(ORG, "c1", { staffLastReadAt: "now" });
    expect(captured.queries[0].text).toContain(`"staff_last_read_at" = now()`);
    await repo.applyState(ORG, "c1", { staffLastReadAt: new Date("2026-12-03T09:00:00Z") });
    expect(captured.queries[1].text).toContain(`"staff_last_read_at" = $`);
  });
});

describe("badgeCounts", () => {
  it("counts per org with filtered aggregates over the same joins, never across orgs", async () => {
    captured.rows.push([["7", "2", "3", "4", "1", "5", "2"]]);
    const out = await repo.badgeCounts(ORG, ME, NOW);
    expect(out).toEqual({ open: 7, snoozed: 2, unassigned: 3, unanswered: 4, unansweredMine: 1, unread: 5, unreadMine: 2 });
    const { text, values } = captured.queries[0];
    expect(text).toContain(`"client_table"."org_id" = $`);
    expect(text).toContain("filter (where");
    expect(text).toContain(`left join "portal_conversation_state"`);
    expect(values).toEqual(expect.arrayContaining([ORG, ME]));
  });

  it("uses the same no-row default as the list: an unanswered customer message is open, an answered chat is not counted as open", async () => {
    await repo.badgeCounts(ORG, ME, NOW);
    const { text } = captured.queries[0];
    expect(text).toContain(`${EFFECTIVE_STATUS} <> 'done'`);
    expect(text).not.toContain(`coalesce("portal_conversation_state"."status", 'open')`);
  });

  it("no rows reads as zeros", async () => {
    expect(await repo.badgeCounts(ORG, ME, NOW)).toEqual({ open: 0, snoozed: 0, unassigned: 0, unanswered: 0, unansweredMine: 0, unread: 0, unreadMine: 0 });
  });
});

describe("assignee lookup", () => {
  it("only an active member of THIS org (primary org or an active branch membership), not suspended or banned", async () => {
    await repo.findActiveOrgMember(ORG, "u2");
    const { text, values } = captured.queries[0];
    expect(text).toContain(`"user"."org_id" = $`);
    expect(text).toContain(`"branch_members"."org_id" = $`);
    expect(text).toContain(`"branch_members"."is_active" = $`);
    expect(text).toContain(`"banned" IS NOT TRUE`);
    expect(values).toEqual(expect.arrayContaining([ORG, "u2"]));
  });
});

describe("Live Chat access", () => {
  it("the copy writes ONLY a chat_messages row (no portal_messages row) and bumps the thread", async () => {
    await repo.insertLiveChatMessage("chat-1", "u1", "hello");
    expect(captured.queries).toHaveLength(2);
    expect(captured.queries[0].text).toContain(`insert into "chat_messages"`);
    expect(captured.queries[1].text).toContain(`update "chat_conversations"`);
    expect(captured.queries.some((q) => q.text.includes("portal_messages"))).toBe(false);
  });

  it("a Live Chat conversation resolves to its portal client and that client's org", async () => {
    captured.rows.push([["c1", ORG]]);
    expect(await repo.findPortalClientForLiveChat("chat-1")).toEqual({ clientId: "c1", orgId: ORG });
    expect(captured.queries[0].text).toContain(`inner join "client_table"`);
    captured.rows.push([]);
    expect(await repo.findPortalClientForLiveChat("chat-2")).toBeNull();
  });
});
