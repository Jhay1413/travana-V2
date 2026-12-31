// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, beforeEach } from "vitest";
import { makeOrg, truncateAll } from "../../test/factories";
import { usageAlertRepository as repo } from "./usage-alert.repository";
import { usageAlertSettingsRepository as settings } from "./usage-alert-settings.repository";
import { usageEventRepository as events } from "./usage-event.repository";
import type { UsageAlertClaim } from "./usage.types";

let orgA: { id: string };
let orgB: { id: string };

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
});

const claim = (orgId: string, over: Partial<UsageAlertClaim> = {}): UsageAlertClaim => ({
  orgId,
  metric: "whatsapp",
  periodStart: "2026-12-01",
  kind: "warn80",
  ...over,
});

describe("usage alert claims", () => {
  it("lets only the first caller claim, also when they race", async () => {
    const results = await Promise.all([repo.claim(claim(orgA.id)), repo.claim(claim(orgA.id)), repo.claim(claim(orgA.id))]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("keeps orgs, metrics, months and kinds apart", async () => {
    expect(await repo.claim(claim(orgA.id))).toBe(true);
    expect(await repo.claim(claim(orgB.id))).toBe(true);
    expect(await repo.claim(claim(orgA.id, { kind: "over" }))).toBe(true);
    expect(await repo.claim(claim(orgA.id, { metric: "sms" }))).toBe(true);
    expect(await repo.claim(claim(orgA.id, { periodStart: "2027-01-01" }))).toBe(true);
  });

  it("releases only the one claim it names", async () => {
    await repo.claim(claim(orgA.id));
    await repo.claim(claim(orgB.id));
    await repo.release(claim(orgA.id));
    expect(await repo.claim(claim(orgA.id))).toBe(true);
    expect(await repo.claim(claim(orgB.id))).toBe(false);
  });
});

describe("the alert job's batch reads", () => {
  it("lists each org with usage in the range once", async () => {
    const add = (orgId: string, at: string) => events.insert({ orgId, metric: "whatsapp", type: "quote_link", occurredAt: new Date(at) });
    await add(orgA.id, "2026-12-02T10:00:00Z");
    await add(orgA.id, "2026-12-03T10:00:00Z");
    await add(orgB.id, "2026-11-30T10:00:00Z");
    await expect(events.listOrgIds({ from: new Date("2026-12-01T00:00:00Z"), to: new Date("2027-01-01T00:00:00Z") })).resolves.toEqual([orgA.id]);
  });

  it("returns saved settings for the asked orgs only", async () => {
    await settings.upsert(orgA.id, { emailAt80: false, emailWhenOver: true }, null);
    await settings.upsert(orgB.id, { emailAt80: true, emailWhenOver: false }, null);
    const rows = await settings.findByOrgIds([orgA.id]);
    expect(rows.map((r) => r.orgId)).toEqual([orgA.id]);
    await expect(settings.findByOrgIds([])).resolves.toEqual([]);
  });
});
