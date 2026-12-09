import { randomUUID } from "crypto";
import { db } from "../../config/database";
import { tasks } from "@shared/schema";
import { describe, it, expect, beforeEach } from "vitest";
import { organizationOverviewRepository } from "./organization-overview.repository";
import {
  truncateAll, makeOrg, makeBranch, makeUser, makeClient,
  makeTransaction, makeBooking, makeBookingUpsell, makeQuote,
} from "../../test/factories";

// Written, not run: needs the test database.
const IN_JAN = new Date("2026-01-15T12:00:00Z");
const WINDOW = { from: new Date("2026-01-01T00:00:00Z"), to: new Date("2026-02-01T00:00:00Z") };

let orgId: string;
let branchId: string;
let agentId: string;

beforeEach(async () => {
  await truncateAll();
  const org = await makeOrg();
  const otherOrg = await makeOrg();
  orgId = org.id;
  branchId = (await makeBranch(org.id, { name: "Shop" })).id;
  agentId = (await makeUser()).id;
  const client = await makeClient({ orgId });
  const tx = await makeTransaction({ user_id: agentId, org_id: orgId, branch_id: branchId, client_id: client.id });
  const booking = await makeBooking({ transaction_id: tx.id, travel_date: "2026-06-01", package_commission: "1000", sales_price: "5000", date_created: IN_JAN });
  await makeBookingUpsell({ booking_id: booking.id, commission: "50", sales_price: "200", added_at: IN_JAN });
  const tx2 = await makeTransaction({ user_id: agentId, org_id: orgId, branch_id: branchId, client_id: client.id });
  await makeQuote({ transaction_id: tx2.id, date_created: IN_JAN, quote_sent_at: IN_JAN });

  // Another org's booking must never leak in.
  const otherClient = await makeClient({ orgId: otherOrg.id });
  const otherTx = await makeTransaction({ user_id: agentId, org_id: otherOrg.id, client_id: otherClient.id });
  await makeBooking({ transaction_id: otherTx.id, travel_date: "2026-06-01", package_commission: "9999", date_created: IN_JAN });
});

describe("getAgentPeriodTotals", () => {
  it("per-owner profit includes upsells and equals the headline figure for the same window", async () => {
    const month = WINDOW;
    const rows = await organizationOverviewRepository.getAgentPeriodTotals(orgId, { today: month, week: month, month });
    const mine = rows.find((r) => r.agentId === agentId);
    expect(mine?.month).toEqual({ profit: 1050, sales: 5200, bookings: 1 });
    const total = rows.reduce((s, r) => s + r.month.profit, 0);
    expect(total).toBe(1050);
  });

  it("narrows to a branch", async () => {
    const month = WINDOW;
    const other = await makeBranch(orgId, { name: "Other" });
    const rows = await organizationOverviewRepository.getAgentPeriodTotals(orgId, { today: month, week: month, month }, other.id);
    expect(rows).toEqual([]);
  });
});

describe("getMonthlyProfit", () => {
  it("returns booking commission plus upsell commission by London month", async () => {
    const rows = await organizationOverviewRepository.getMonthlyProfit(orgId, { from: new Date("2025-08-01T00:00:00Z"), to: new Date("2026-02-01T00:00:00Z") });
    expect(rows).toEqual([{ month: "2026-01", commission: 1050, bookings: 1 }]);
  });
});

describe("getActivityCounts", () => {
  it("counts quotes sent per owner within the window and never counts another org", async () => {
    const rows = await organizationOverviewRepository.getActivityCounts(orgId, WINDOW);
    expect(rows.find((r) => r.agentId === agentId)).toMatchObject({ quotesSent: 1 });
  });
});

describe("getActivityCounts follow-ups in a branch view", () => {
  async function task(over: { userId: string; branchId: string | null }) {
    await db.insert(tasks).values({
      id: randomUUID(), userId: over.userId, orgId, branchId: over.branchId,
      completed: true, completedAt: IN_JAN, title: "t",
    });
  }

  it("counts a null-branch task of a roster user, but not another branch", async () => {
    const other = await makeBranch(orgId, { name: "Other" });
    await task({ userId: agentId, branchId });
    await task({ userId: agentId, branchId: null });
    await task({ userId: agentId, branchId: other.id });
    const rows = await organizationOverviewRepository.getActivityCounts(orgId, WINDOW, branchId, [agentId]);
    expect(rows.find((r) => r.agentId === agentId)?.followUpsDone).toBe(2);
    const orgWide = await organizationOverviewRepository.getActivityCounts(orgId, WINDOW);
    expect(orgWide.find((r) => r.agentId === agentId)?.followUpsDone).toBe(3);
  });
});
