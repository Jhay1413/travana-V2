// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, afterAll, beforeEach } from "vitest";
import { eq, like } from "drizzle-orm";
import { db } from "../../config/database";
import { stripeWebhookEvent } from "@shared/schema";
import { STALE_CLAIM_MS, stripeWebhookEventRepository as repo } from "./stripe-webhook-event.repository";

const stamp = Date.now().toString(36);
const id = (n: string) => `evt_it_${stamp}_${n}`;

const clean = () => db.delete(stripeWebhookEvent).where(like(stripeWebhookEvent.id, `evt_it_${stamp}_%`));
beforeEach(clean);
afterAll(clean);

const get = async (eventId: string) => (await db.select().from(stripeWebhookEvent).where(eq(stripeWebhookEvent.id, eventId)))[0]!;

describe("claim: a new event", () => {
  it("stores it as 'received' and says this caller owns it", async () => {
    expect(await repo.claim({ id: id("a"), type: "invoice.paid", payload: { id: id("a") } })).toBe(true);
    expect(await get(id("a"))).toMatchObject({ type: "invoice.paid", status: "received", processedAt: null, error: null, orgId: null, payload: { id: id("a") } });
  });

  it("two simultaneous deliveries: exactly one wins", async () => {
    const results = await Promise.all([1, 2, 3].map(() => repo.claim({ id: id("c"), type: "customer.updated", payload: {} })));
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});

describe("claim: a delivery of an event we already know", () => {
  it("a fresh in-flight claim is a duplicate (the first row is kept)", async () => {
    await repo.claim({ id: id("b"), type: "invoice.paid", payload: { v: 1 } });
    expect(await repo.claim({ id: id("b"), type: "invoice.paid", payload: { v: 2 } })).toBe(false);
    expect((await get(id("b"))).payload).toEqual({ v: 1 });
  });

  it("a processed or ignored event is never claimed again", async () => {
    await repo.claim({ id: id("p"), type: "invoice.paid", payload: {} });
    await repo.markProcessed(id("p"), null);
    expect(await repo.claim({ id: id("p"), type: "invoice.paid", payload: {} })).toBe(false);
    await repo.claim({ id: id("i"), type: "charge.succeeded", payload: {} });
    await repo.markIgnored(id("i"), "unknown customer");
    expect(await repo.claim({ id: id("i"), type: "charge.succeeded", payload: {} })).toBe(false);
    expect((await get(id("i"))).status).toBe("ignored");
  });

  it("a failed event is claimed again, reset to 'received' with its error cleared", async () => {
    await repo.claim({ id: id("f"), type: "invoice.paid", payload: {} });
    await repo.markFailed(id("f"), "stripe down");
    expect(await repo.claim({ id: id("f"), type: "invoice.paid", payload: {} })).toBe(true);
    expect(await get(id("f"))).toMatchObject({ status: "received", error: null, processedAt: null });
  });

  it("a claim stuck for over the stale window (a crashed worker) is taken over; a younger one is not", async () => {
    const t0 = new Date("2026-12-18T12:00:00Z");
    await repo.claim({ id: id("s"), type: "invoice.paid", payload: {} }, t0);
    expect(await repo.claim({ id: id("s"), type: "invoice.paid", payload: {} }, new Date(t0.getTime() + STALE_CLAIM_MS - 1000))).toBe(false);
    expect(await repo.claim({ id: id("s"), type: "invoice.paid", payload: {} }, new Date(t0.getTime() + STALE_CLAIM_MS + 1000))).toBe(true);
  });

  it("two simultaneous retries of a failed event: exactly one re-claims it", async () => {
    await repo.claim({ id: id("r"), type: "invoice.paid", payload: {} });
    await repo.markFailed(id("r"), "boom");
    const results = await Promise.all([1, 2, 3].map(() => repo.claim({ id: id("r"), type: "invoice.paid", payload: {} })));
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});

describe("listRetryable", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const mine = (rows: { id: string }[]) => rows.map((r) => r.id).filter((x) => x.startsWith(`evt_it_${stamp}_`));

  it("returns failed events and stale 'received' ones, oldest first, with their payload", async () => {
    const t0 = new Date("2026-12-18T12:00:00Z");
    await repo.claim({ id: id("l1"), type: "invoice.paid", payload: { n: 1 } }, new Date(t0.getTime() - 2 * 60 * 60 * 1000));
    await repo.markFailed(id("l1"), "stripe down");
    await repo.claim({ id: id("l2"), type: "customer.updated", payload: { n: 2 } }, new Date(t0.getTime() - 60 * 60 * 1000));
    const rows = await repo.listRetryable(t0, 3 * DAY, 500);
    expect(mine(rows)).toEqual([id("l1"), id("l2")]);
    expect(rows.find((r) => r.id === id("l1"))).toMatchObject({ type: "invoice.paid", payload: { n: 1 } });
  });

  it("skips processed, ignored, a young in-flight 'received', and anything older than the window", async () => {
    const t0 = new Date("2026-12-18T12:00:00Z");
    await repo.claim({ id: id("m1"), type: "invoice.paid", payload: {} }, new Date(t0.getTime() - 60 * 60 * 1000));
    await repo.markProcessed(id("m1"), null);
    await repo.claim({ id: id("m2"), type: "charge.succeeded", payload: {} }, new Date(t0.getTime() - 60 * 60 * 1000));
    await repo.markIgnored(id("m2"), "unknown customer");
    await repo.claim({ id: id("m3"), type: "invoice.paid", payload: {} }, new Date(t0.getTime() - 60 * 1000));
    await repo.claim({ id: id("m4"), type: "invoice.paid", payload: {} }, new Date(t0.getTime() - 10 * DAY));
    await repo.markFailed(id("m4"), "old");
    expect(mine(await repo.listRetryable(t0, 3 * DAY, 500))).toEqual([]);
  });

  it("honours the limit", async () => {
    const t0 = new Date("2026-12-18T12:00:00Z");
    for (const n of ["n1", "n2", "n3"]) {
      await repo.claim({ id: id(n), type: "invoice.paid", payload: {} }, new Date(t0.getTime() - 60 * 60 * 1000));
      await repo.markFailed(id(n), "x");
    }
    expect((await repo.listRetryable(t0, 3 * DAY, 2)).length).toBeLessThanOrEqual(2);
  });
});

describe("outcome marks", () => {
  it("markProcessed stamps the time and the agency", async () => {
    await repo.claim({ id: id("d"), type: "invoice.paid", payload: {} });
    const orgId = "11111111-1111-1111-1111-111111111111";
    await repo.markProcessed(id("d"), orgId);
    const row = await get(id("d"));
    expect(row).toMatchObject({ status: "processed", orgId });
    expect(row.processedAt).toBeInstanceOf(Date);
  });

  it("markIgnored keeps the reason", async () => {
    await repo.claim({ id: id("e"), type: "charge.succeeded", payload: {} });
    await repo.markIgnored(id("e"), "unknown customer");
    expect(await get(id("e"))).toMatchObject({ status: "ignored", error: "unknown customer" });
  });

  it("markFailed keeps (a clipped) error", async () => {
    await repo.claim({ id: id("g"), type: "invoice.paid", payload: {} });
    await repo.markFailed(id("g"), "x".repeat(5000));
    const row = await get(id("g"));
    expect(row.status).toBe("failed");
    expect(row.error).toHaveLength(1000);
  });
});
