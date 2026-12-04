import { beforeEach, describe, expect, it, vi } from "vitest";

// A client merge combines the portal chat's Inbox state of the two clients. portal_conversation_state has ONE row per
// client (unique client_id), and the surviving row must never hide an unanswered customer message.
// The transaction is a scripted fake: every update/delete/insert is recorded with its table and values.

const h = vi.hoisted(() => {
  type Op = { op: "update" | "delete" | "insert"; table: unknown; values?: Record<string, unknown>; conflictSet?: Record<string, unknown> };
  const ops: Op[] = [];
  const selectQueue = new Map<unknown, unknown[][]>();
  // The table whose select answers the referral count (set once the schema is imported).
  const holder = { refTable: undefined as unknown };
  const chain = (rows: () => unknown[]) => {
    const c: Record<string, unknown> = {};
    for (const m of ["where", "limit", "orderBy", "returning"]) c[m] = () => c;
    c.then = (resolve: (v: unknown[]) => unknown) => resolve(rows());
    return c;
  };
  const tx = {
    select: () => ({
      from: (table: unknown) =>
        chain(() => {
          const queued = selectQueue.get(table)?.shift();
          return queued ?? (table === holder.refTable ? [{ cnt: 0 }] : []);
        }),
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => {
        ops.push({ op: "update", table, values });
        return chain(() => [{ id: "target-updated" }]);
      },
    }),
    delete: (table: unknown) => ({
      where: () => {
        ops.push({ op: "delete", table });
        return chain(() => []);
      },
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        const op: Op = { op: "insert", table, values };
        ops.push(op);
        const c = chain(() => []);
        c.onConflictDoUpdate = (cfg: { set: Record<string, unknown> }) => {
          op.conflictSet = cfg.set;
          return chain(() => []);
        };
        return c;
      },
    }),
  };
  return { ops, selectQueue, tx, holder };
});

vi.mock("../../config/database", () => ({
  db: { transaction: async (fn: (tx: typeof h.tx) => Promise<unknown>) => fn(h.tx) },
}));

import { portalConversationState, portalMessages, referral } from "@shared/schema";
import { clientRepository } from "./client.repository";

const source = { id: "src", orgId: "org-a", firstName: "A", surename: "B" } as never;
const target = { id: "tgt", orgId: "org-a", firstName: "A", surename: "B" } as never;
const T1 = new Date("2026-01-01T10:00:00Z");
const T2 = new Date("2026-02-01T10:00:00Z");
const SNOOZE = new Date("2026-03-01T10:00:00Z");

const stateOps = () => h.ops.filter((o) => o.table === portalConversationState);
const stateRow = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  orgId: "org-a",
  status: "open",
  snoozedUntil: null,
  assignedUserId: null,
  assignedAt: null,
  conversationType: null,
  staffLastReadAt: null,
  ...over,
});

/** The first state answer is the merged-away client's row, the second the survivor's ([] = none); then who spoke last. */
function script(sourceRow: object | null, targetRow: object | null, lastSender: "client" | "agent" | null) {
  h.selectQueue.set(portalConversationState, [sourceRow ? [sourceRow] : [], targetRow ? [targetRow] : []]);
  h.selectQueue.set(portalMessages, [lastSender ? [{ sender: lastSender }] : []]);
}

const merged = () => stateOps().find((o) => o.op === "insert")!;

beforeEach(() => {
  h.ops.length = 0;
  h.selectQueue.clear();
  h.holder.refTable = referral;
});

describe("mergeAtomic and the portal chat's Inbox state", () => {
  it("does nothing when neither client has a state row", async () => {
    script(null, null, "client");
    await clientRepository.mergeAtomic(source, target, "actor");
    expect(stateOps()).toEqual([]);
  });

  it("only the merged-away client had a row: it becomes the survivor's row (source deleted, then the survivor upserted)", async () => {
    script(stateRow("s1", { status: "open", staffLastReadAt: T1 }), null, "agent");
    await clientRepository.mergeAtomic(source, target, "actor");
    expect(stateOps().map((o) => o.op)).toEqual(["delete", "insert"]);
    expect(merged().values).toMatchObject({ clientId: "tgt", orgId: "org-a", status: "open" });
    // The target never had a read time, so the merged thread counts as never read.
    expect(merged().values).toMatchObject({ staffLastReadAt: null });
  });

  it("a DONE survivor must not hide an unanswered message that came from the merged-away client: it ends Open, snooze cleared", async () => {
    script(stateRow("s1", { status: "open", snoozedUntil: SNOOZE }), stateRow("t1", { status: "done" }), "agent");
    await clientRepository.mergeAtomic(source, target, "actor");
    expect(merged().values).toMatchObject({ status: "open", snoozedUntil: null });
  });

  it("both Done but the merged thread's last message is the customer's: Open", async () => {
    script(stateRow("s1", { status: "done" }), stateRow("t1", { status: "done" }), "client");
    await clientRepository.mergeAtomic(source, target, "actor");
    expect(merged().values).toMatchObject({ status: "open", snoozedUntil: null });
  });

  it("both Done and staff spoke last: stays Done", async () => {
    script(stateRow("s1", { status: "done" }), stateRow("t1", { status: "done" }), "agent");
    await clientRepository.mergeAtomic(source, target, "actor");
    expect(merged().values).toMatchObject({ status: "done", snoozedUntil: null });
  });

  it("only the survivor had a (Done) row, yet the merged thread now ends with a customer message: Open", async () => {
    script(null, stateRow("t1", { status: "done" }), "client");
    await clientRepository.mergeAtomic(source, target, "actor");
    expect(stateOps().map((o) => o.op)).toEqual(["insert"]); // nothing to delete
    expect(merged().values).toMatchObject({ status: "open" });
  });

  it("read time is the EARLIER of the two, and null if either never read", async () => {
    script(stateRow("s1", { staffLastReadAt: T2 }), stateRow("t1", { staffLastReadAt: T1 }), "agent");
    await clientRepository.mergeAtomic(source, target, "actor");
    expect(merged().values).toMatchObject({ staffLastReadAt: T1 });
    h.ops.length = 0;
    script(stateRow("s1", { staffLastReadAt: T2 }), stateRow("t1", { staffLastReadAt: null }), "agent");
    await clientRepository.mergeAtomic(source, target, "actor");
    expect(merged().values).toMatchObject({ staffLastReadAt: null });
  });

  it("keeps the survivor's assignee and type, falling back to the merged-away client's", async () => {
    const assignedAt = new Date("2026-01-05T00:00:00Z");
    script(stateRow("s1", { assignedUserId: "u-src", assignedAt, conversationType: "admin" }), stateRow("t1", { assignedUserId: "u-tgt", assignedAt: T1, conversationType: "sales" }), "agent");
    await clientRepository.mergeAtomic(source, target, "actor");
    expect(merged().values).toMatchObject({ assignedUserId: "u-tgt", assignedAt: T1, conversationType: "sales" });
    h.ops.length = 0;
    script(stateRow("s1", { assignedUserId: "u-src", assignedAt, conversationType: "admin" }), stateRow("t1"), "agent");
    await clientRepository.mergeAtomic(source, target, "actor");
    expect(merged().values).toMatchObject({ assignedUserId: "u-src", assignedAt, conversationType: "admin" });
  });

  it("is concurrency-safe: the source row is deleted first and the survivor is UPSERTED (on conflict update), so a racing write for the target cannot abort the merge", async () => {
    script(stateRow("s1"), stateRow("t1"), "agent");
    await clientRepository.mergeAtomic(source, target, "actor");
    expect(stateOps().map((o) => o.op)).toEqual(["delete", "insert"]);
    expect(merged().conflictSet).toBeDefined();
    expect(merged().conflictSet).toMatchObject({ status: expect.any(String) });
    // No plain "move" of the source row to the target (the update that could hit the unique constraint) remains.
    expect(stateOps().some((o) => o.op === "update")).toBe(false);
  });
});
