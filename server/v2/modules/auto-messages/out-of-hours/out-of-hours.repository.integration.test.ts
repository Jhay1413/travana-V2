import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../../config/database";
import { autoMessageSends, branches, portalMessages } from "@shared/schema";
import { makeClient, makeOrg, truncateAll } from "../../../test/factories";
import { outOfHoursRepository as repo } from "./out-of-hours.repository";

// Needs a real Postgres (run with `npm run test:integration`; excluded from `npm test`). Covers the ledger lock and
// the org-scoped reads against the real tables.

let orgA: { id: string };
let orgB: { id: string };

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
});

describe("claimPeriod (the lock)", () => {
  const input = () => ({ orgId: orgA.id, conversationId: "conv-1", periodKey: "2026-06-10T16:30:00.000Z" });

  it("the first insert wins, a repeat loses, and only one row exists", async () => {
    expect(await repo.claimPeriod(input())).toBe("won");
    expect(await repo.claimPeriod(input())).toBe("lost");
    const rows = await db.select().from(autoMessageSends).where(eq(autoMessageSends.orgId, orgA.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ purpose: "out_of_hours", subjectType: "conversation", subjectId: "conv-1" });
  });

  it("of several simultaneous claims exactly one wins", async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => repo.claimPeriod(input())));
    expect(results.filter((r) => r === "won")).toHaveLength(1);
    expect(results.filter((r) => r === "lost")).toHaveLength(7);
  });

  it("a different closed period, conversation or agency is a separate lock", async () => {
    expect(await repo.claimPeriod(input())).toBe("won");
    expect(await repo.claimPeriod({ ...input(), periodKey: "2026-06-11T16:30:00.000Z" })).toBe("won");
    expect(await repo.claimPeriod({ ...input(), conversationId: "conv-2" })).toBe("won");
    expect(await repo.claimPeriod({ ...input(), orgId: orgB.id })).toBe("won");
  });
});

describe("branch and client reads are scoped to the agency", () => {
  it("findBranch returns only this agency's branch; listShopBranches lists active shops, default first", async () => {
    const [mine] = await db.insert(branches).values({ organizationId: orgA.id, name: "York", isDefault: false }).returning();
    const [def] = await db.insert(branches).values({ organizationId: orgA.id, name: "Leeds", isDefault: true }).returning();
    await db.insert(branches).values({ organizationId: orgA.id, name: "Closed", isActive: false });
    const [theirs] = await db.insert(branches).values({ organizationId: orgB.id, name: "Other" }).returning();

    expect((await repo.findBranch(orgA.id, mine!.id))?.id).toBe(mine!.id);
    expect(await repo.findBranch(orgA.id, theirs!.id)).toBeNull();
    const shops = await repo.listShopBranches(orgA.id);
    expect(shops.map((b) => b.id)).toEqual([def!.id, mine!.id]);
  });

  it("findClient refuses another agency's client; findClientAnyOrg returns the row with its agency", async () => {
    const client = await makeClient({ orgId: orgA.id });
    expect((await repo.findClient(orgA.id, client.id))?.id).toBe(client.id);
    expect(await repo.findClient(orgB.id, client.id)).toBeNull();
    expect((await repo.findClientAnyOrg(client.id))?.orgId).toBe(orgA.id);
  });

  it("hasPortalAgentMessageSince sees only agent rows after the time", async () => {
    const client = await makeClient({ orgId: orgA.id });
    const at = (iso: string) => new Date(iso);
    await db.insert(portalMessages).values({ clientId: client.id, sender: "client", text: "hi", createdAt: at("2026-06-10T22:00:00Z") });
    expect(await repo.hasPortalAgentMessageSince(client.id, at("2026-06-10T16:30:00Z"))).toBe(false);
    await db.insert(portalMessages).values({ clientId: client.id, sender: "agent", agentName: "Ann", text: "hello", createdAt: at("2026-06-10T15:00:00Z") });
    expect(await repo.hasPortalAgentMessageSince(client.id, at("2026-06-10T16:30:00Z"))).toBe(false);
    await db.insert(portalMessages).values({ clientId: client.id, sender: "agent", agentName: "Ann", text: "hello", createdAt: at("2026-06-10T18:00:00Z") });
    expect(await repo.hasPortalAgentMessageSince(client.id, at("2026-06-10T16:30:00Z"))).toBe(true);
  });
});
