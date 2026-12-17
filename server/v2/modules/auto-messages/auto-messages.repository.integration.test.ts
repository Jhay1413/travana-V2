// Needs a live Postgres with the new tables: run with `npm run test:integration` against the throwaway test database.
// Written, not run by `npm test`.
import { describe, it, expect, beforeEach } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "../../config/database";
import { clientTable, userOrgRoles } from "@shared/schema";
import { autoMessagesRepository as repo } from "./auto-messages.repository";
import { makeBooking, makeBranch, makeClient, makeOrg, makeTransaction, makeUser, truncateAll } from "../../test/factories";

let orgA: { id: string };
let orgB: { id: string };
let user: { id: string };

beforeEach(async () => {
  await truncateAll();
  await db.execute(sql`truncate table auto_message_rules, auto_message_sends, org_message_settings cascade`);
  orgA = await makeOrg();
  orgB = await makeOrg();
  user = await makeUser();
});

async function bookingFor(orgId: string, client: Partial<typeof clientTable.$inferInsert> = {}, travelDate = "2026-12-24", txn: { branch_id?: string } = {}) {
  const c = await makeClient({ orgId, phoneNumber: "07700900123", ...client });
  const t = await makeTransaction({ user_id: user.id, client_id: c.id, org_id: orgId, ...txn });
  const b = await makeBooking({ transaction_id: t.id, travel_date: travelDate, title: "Tenerife" });
  return { client: c, booking: b };
}

const window = (orgId: string, purpose: "departure_reminder" = "departure_reminder") =>
  repo.listUpcomingReminderBookings({ orgId, purpose, fromDate: "2026-12-20", toDate: "2026-12-31", limit: 20 });

describe("rules", () => {
  it("one rule per agency and purpose; saving again updates it; agencies are separate", async () => {
    await repo.upsertRule(orgA.id, "balance_reminder", { enabled: true }, { enabled: false, daysOffset: 14 }, user.id);
    await repo.upsertRule(orgA.id, "balance_reminder", { daysOffset: 7 }, { enabled: false, daysOffset: 14 }, user.id);
    await repo.upsertRule(orgB.id, "balance_reminder", { enabled: false }, { enabled: false, daysOffset: 3 }, user.id);
    const a = await repo.listRules(orgA.id);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ enabled: true, daysOffset: 7 });
    expect(await repo.findRulesForPurpose(orgB.id, "balance_reminder")).toHaveLength(1);
  });

  it("sweep days come from enabled, timed rules of active agencies only", async () => {
    await repo.upsertRule(orgA.id, "departure_reminder", { enabled: true }, { enabled: false, daysOffset: 14 }, user.id);
    await repo.upsertRule(orgB.id, "departure_reminder", { enabled: false }, { enabled: false, daysOffset: 3 }, user.id);
    // A leftover enabled rule of the removed balance reminder no longer drives the sweep.
    await repo.upsertRule(orgB.id, "balance_reminder", { enabled: true }, { enabled: false, daysOffset: 9 }, user.id);
    expect(await repo.listEnabledReminderDays()).toEqual([14]);
    await db.execute(sql`update organization set is_active = false where id = ${orgA.id}`);
    expect(await repo.listEnabledReminderDays()).toEqual([]);
  });
});

describe("quiet hours", () => {
  it("stores the switch per agency", async () => {
    await repo.setQuietHours(orgA.id, true, user.id);
    expect(await repo.getQuietHours(orgA.id)).toBe(true);
    expect(await repo.getQuietHours(orgB.id)).toBe(false);
    await repo.setQuietHours(orgA.id, false, user.id);
    expect(await repo.getQuietHours(orgA.id)).toBe(false);
  });
});

describe("ledger", () => {
  it("is per agency, purpose and booking", async () => {
    const { booking } = await bookingFor(orgA.id);
    await db.execute(sql`insert into auto_message_sends (org_id, purpose, subject_type, subject_id, period_key) values (${orgA.id}, 'departure_reminder', 'booking', ${booking.id}, 'once')`);
    const q = { subjectType: "booking" as const, subjectId: booking.id, periodKey: "once" };
    expect(await repo.hasLedgerRow({ orgId: orgA.id, purpose: "departure_reminder", ...q })).toBe(true);
    expect(await repo.hasLedgerRow({ orgId: orgB.id, purpose: "departure_reminder", ...q })).toBe(false);
    expect(await repo.hasLedgerRow({ orgId: orgA.id, purpose: "balance_reminder", ...q })).toBe(false);
  });
});

describe("upcoming reminders", () => {
  it("is scoped to the agency", async () => {
    await bookingFor(orgA.id);
    await bookingFor(orgB.id);
    expect(await window(orgA.id)).toHaveLength(1);
  });

  it("excludes opted-out, no-phone and deleted clients", async () => {
    await bookingFor(orgA.id, { smsOptIn: false });
    await bookingFor(orgA.id, { phoneNumber: "  " });
    await bookingFor(orgA.id, { deletedAt: new Date() });
    const ok = await bookingFor(orgA.id);
    expect((await window(orgA.id)).map((r) => r.bookingId)).toEqual([ok.booking.id]);
  });

  it("excludes homeworker-handled clients (homeworker branch, or a homeworker who created the client)", async () => {
    const hw = await makeBranch(orgA.id, { branchType: "homeworker" });
    await bookingFor(orgA.id, { branchId: hw.id });
    const hwUser = await makeUser();
    await db.insert(userOrgRoles).values({ userId: hwUser.id, orgId: orgA.id, role: "homeworker" });
    await bookingFor(orgA.id, { createdBy: hwUser.id });
    const ok = await bookingFor(orgA.id);
    expect((await window(orgA.id)).map((r) => r.bookingId)).toEqual([ok.booking.id]);
  });

  it("excludes bookings already reminded under a rule (ledger); the paid tick no longer matters (no balance reminder any more)", async () => {
    const reminded = await bookingFor(orgA.id);
    await db.execute(sql`insert into auto_message_sends (org_id, purpose, subject_type, subject_id, period_key) values (${orgA.id}, 'departure_reminder', 'booking', ${reminded.booking.id}, 'once')`);
    const paid = await bookingFor(orgA.id);
    await db.execute(sql`insert into booking_departure_checks (booking_id, org_id, fully_paid) values (${paid.booking.id}, ${orgA.id}, true)`);
    const open = await bookingFor(orgA.id);
    expect((await window(orgA.id, "departure_reminder")).map((r) => r.bookingId).sort()).toEqual([paid.booking.id, open.booking.id].sort());
  });

  it("excludes inactive bookings and dates outside the window, soonest first", async () => {
    const late = await bookingFor(orgA.id, {}, "2026-12-30");
    const soon = await bookingFor(orgA.id, {}, "2026-12-22");
    await bookingFor(orgA.id, {}, "2027-02-01");
    expect((await window(orgA.id)).map((r) => r.bookingId)).toEqual([soon.booking.id, late.booking.id]);
  });
});

describe("log-based recording", () => {
  it("writes a ledger row for a reminder the log shows as sent, only under an enabled timed rule, and is idempotent", async () => {
    const { client, booking } = await bookingFor(orgA.id);
    await repo.upsertRule(orgA.id, "departure_reminder", { enabled: true }, { enabled: false, daysOffset: 3 }, user.id);
    await db.execute(sql`insert into customer_message_log (org_id, client_id, purpose, channel, status, dedupe_key) values (${orgA.id}, ${client.id}, 'departure_reminder', 'whatsapp', 'sent', ${`departure_reminder:${booking.id}`})`);
    await db.execute(sql`insert into customer_message_log (org_id, client_id, purpose, channel, status, dedupe_key) values (${orgA.id}, ${client.id}, 'balance_reminder', 'whatsapp', 'sent', ${`balance_reminder:${booking.id}`})`);
    const since = new Date(Date.now() - 3_600_000);
    await repo.recordReminderSendsFromLog(booking.id, since);
    await repo.recordReminderSendsFromLog(booking.id, since);
    const key = { subjectType: "booking" as const, subjectId: booking.id, periodKey: "once" };
    expect(await repo.hasLedgerRow({ orgId: orgA.id, purpose: "departure_reminder", ...key })).toBe(true);
    expect(await repo.hasLedgerRow({ orgId: orgA.id, purpose: "balance_reminder", ...key })).toBe(false);
  });
});
