// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { usageEvent, type InsertUsageEvent } from "@shared/schema";
import { makeOrg, truncateAll } from "../../test/factories";
import { usageEventRepository as repo } from "./usage-event.repository";

let orgA: { id: string };
let orgB: { id: string };

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
});

const event = (orgId: string, over: Partial<InsertUsageEvent> = {}): InsertUsageEvent => ({
  orgId,
  metric: "social",
  type: "facebook",
  ...over,
});
const rowsFor = (orgId: string) => db.select().from(usageEvent).where(eq(usageEvent.orgId, orgId));

describe("usageEventRepository", () => {
  it("inserts with the column defaults", async () => {
    const row = await repo.insert(event(orgA.id));
    expect(row).toMatchObject({ orgId: orgA.id, source: "manual", count: 1, dedupeKey: null, branchId: null, userId: null });
    expect(row!.occurredAt).toBeInstanceOf(Date);
  });

  it("ignores a repeated dedupe key, but not rows without one or another org's", async () => {
    expect(await repo.insert(event(orgA.id, { dedupeKey: "k1" }))).not.toBeNull();
    expect(await repo.insert(event(orgA.id, { dedupeKey: "k1" }))).toBeNull();
    expect(await repo.insert(event(orgB.id, { dedupeKey: "k1" }))).not.toBeNull();
    await repo.insert(event(orgA.id));
    await repo.insert(event(orgA.id));
    expect(await rowsFor(orgA.id)).toHaveLength(3);
  });

  it("deletes only the caller's org, metric and keys", async () => {
    await repo.insert(event(orgA.id, { dedupeKey: "k1" }));
    await repo.insert(event(orgA.id, { dedupeKey: "k2" }));
    await repo.insert(event(orgA.id, { metric: "scrape", dedupeKey: "k1" }));
    await repo.insert(event(orgB.id, { dedupeKey: "k1" }));

    expect(await repo.deleteByDedupeKeys("", "social", ["k1"])).toBe(0);
    expect(await repo.deleteByDedupeKeys(orgA.id, "social", [])).toBe(0);
    expect(await repo.deleteByDedupeKeys(orgA.id, "social", ["k1"])).toBe(1);

    expect(await rowsFor(orgA.id)).toHaveLength(2);
    expect(await rowsFor(orgB.id)).toHaveLength(1);
  });
});
