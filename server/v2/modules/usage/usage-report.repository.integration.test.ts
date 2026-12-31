// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, beforeEach } from "vitest";
import type { InsertUsageEvent } from "@shared/schema";
import { makeOrg, makeUser, truncateAll } from "../../test/factories";
import { usageEventRepository as repo } from "./usage-event.repository";
import { usageAlertSettingsRepository as settings } from "./usage-alert-settings.repository";

let orgA: { id: string };
let orgB: { id: string };

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
});

const add = (orgId: string, at: string, over: Partial<InsertUsageEvent> = {}) =>
  repo.insert({ orgId, metric: "whatsapp", type: "quote_link", occurredAt: new Date(at), ...over });

// London August 2026 (BST).
const AUGUST = { from: new Date("2026-07-31T23:00:00Z"), to: new Date("2026-08-31T23:00:00Z") };

describe("usage aggregates", () => {
  it("counts only the caller's org, in London days and months", async () => {
    const u = await makeUser({ name: "Tina Hay" });
    await add(orgA.id, "2026-07-31T23:30:00Z", { userId: u.id, count: 2 });
    await add(orgA.id, "2026-08-31T22:30:00Z");
    await add(orgA.id, "2026-08-31T23:30:00Z");
    await add(orgB.id, "2026-08-10T12:00:00Z", { count: 50 });

    expect((await repo.dailyTotals(orgA.id, AUGUST)).sort((a, b) => a.date.localeCompare(b.date))).toEqual([
      { date: "2026-08-01", metric: "whatsapp", count: 2 },
      { date: "2026-08-31", metric: "whatsapp", count: 1 },
    ]);
    expect(await repo.monthlyTotals(orgA.id, AUGUST)).toEqual([{ month: "2026-08", metric: "whatsapp", count: 3 }]);
    expect(await repo.typeTotals(orgA.id, AUGUST)).toEqual([{ metric: "whatsapp", type: "quote_link", count: 3 }]);
    expect((await repo.agentTotals(orgA.id, AUGUST)).find((r) => r.userId === u.id)).toMatchObject({ userName: "Tina Hay", count: 2 });
    expect(await repo.firstEventAt(orgA.id)).toEqual(new Date("2026-07-31T23:30:00Z"));
  });

  it("returns nothing without an org", async () => {
    await add(orgA.id, "2026-08-10T12:00:00Z");
    expect(await repo.dailyTotals("", AUGUST)).toEqual([]);
    expect(await repo.monthlyTotals("", AUGUST)).toEqual([]);
    expect(await repo.typeTotals("", AUGUST)).toEqual([]);
    expect(await repo.agentTotals("", AUGUST)).toEqual([]);
    expect(await repo.firstEventAt("")).toBeNull();
  });
});

describe("usageAlertSettingsRepository", () => {
  it("upserts one row per org without touching another's", async () => {
    const u = await makeUser();
    expect(await settings.find(orgA.id)).toBeNull();
    await settings.upsert(orgA.id, { emailAt80: false, emailWhenOver: true }, u.id);
    await settings.upsert(orgA.id, { emailAt80: false, emailWhenOver: false }, u.id);
    expect(await settings.find(orgA.id)).toMatchObject({ emailAt80: false, emailWhenOver: false, updatedBy: u.id });
    expect(await settings.find(orgB.id)).toBeNull();
    expect(await settings.find("")).toBeNull();
  });
});
