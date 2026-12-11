// Needs a live Postgres with the new tables: run with `npm run test:integration` against the throwaway test database.
// Written, not run by `npm test`.
import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "../../../config/database";
import { quoteViewsTable, type clientTable } from "@shared/schema";
import { scheduledMessagesRepository as repo } from "./scheduled-messages.repository";
import { makeBooking, makeBranch, makeClient, makeOrg, makeQuote, makeTransaction, makeUser, truncateAll } from "../../../test/factories";
import { quoteLinkExpiry, userOrgRoles } from "@shared/schema";

let orgA: { id: string };
let orgB: { id: string };
let user: { id: string };
const NOW = new Date("2026-03-30T08:00:00Z");

beforeEach(async () => {
  await truncateAll();
  await db.execute(sql`truncate table auto_message_rules, auto_message_sends, org_message_settings cascade`);
  orgA = await makeOrg();
  orgB = await makeOrg();
  user = await makeUser();
});

type ClientOverrides = Partial<typeof clientTable.$inferInsert>;

async function quoteFor(orgId: string, over: { client?: ClientOverrides; txn?: Record<string, unknown>; quote?: Record<string, unknown>; sentAt?: Date } = {}) {
  const c = await makeClient({ orgId, phoneNumber: "07700900123", ...over.client });
  const t = await makeTransaction({ user_id: user.id, client_id: c.id, org_id: orgId, status: "on_quote", ...over.txn });
  const q = await makeQuote({ transaction_id: t.id, quote_token: `tok-${t.id.slice(0, 8)}`, quote_sent_at: over.sentAt ?? new Date("2026-03-28T10:00:00Z"), ...over.quote });
  return { client: c, txn: t, quote: q };
}

const quoteQuery = (orgId: string, fromDay = "2026-03-28", toDay = "2026-03-28") => repo.findQuoteFollowUpCandidates({ orgId, fromDay, toDay, now: NOW });

describe("A1 quote follow-up selector", () => {
  it("finds a quote sent on the UK day, for its own agency only", async () => {
    const a = await quoteFor(orgA.id);
    await quoteFor(orgB.id);
    const found = await quoteQuery(orgA.id);
    expect(found.map((r) => r.quoteId)).toEqual([a.quote.id]);
    expect(await quoteQuery(orgB.id)).toHaveLength(1);
  });

  it("uses the UK day, not the UTC day, and handles the 23-hour clock-change day", async () => {
    const late = await quoteFor(orgA.id, { sentAt: new Date("2026-03-29T22:30:00Z") }); // 23:30 BST on the 29th
    expect((await quoteQuery(orgA.id, "2026-03-29", "2026-03-29")).map((r) => r.quoteId)).toEqual([late.quote.id]);
    expect(await quoteQuery(orgA.id, "2026-03-30", "2026-03-30")).toHaveLength(0);
  });

  it("leaves out a quote that has been opened since it was sent", async () => {
    const q = await quoteFor(orgA.id);
    await db.insert(quoteViewsTable).values({ quoteId: q.quote.id, viewedAt: new Date("2026-03-28T12:00:00Z") });
    expect(await quoteQuery(orgA.id)).toHaveLength(0);
  });

  it("a view from BEFORE the send does not count", async () => {
    const q = await quoteFor(orgA.id);
    await db.insert(quoteViewsTable).values({ quoteId: q.quote.id, viewedAt: new Date("2026-03-20T12:00:00Z") });
    expect(await quoteQuery(orgA.id)).toHaveLength(1);
  });

  it("leaves out booked, lost, deleted, test, accepted and superseded quotes", async () => {
    await quoteFor(orgA.id, { txn: { status: "on_booking" } });
    await quoteFor(orgA.id, { txn: { is_active: false } });
    await quoteFor(orgA.id, { txn: { is_test: true } });
    await quoteFor(orgA.id, { quote: { quote_status: "lost" } });
    await quoteFor(orgA.id, { quote: { is_active: false } });
    await quoteFor(orgA.id, { quote: { deleted_at: new Date() } });
    await quoteFor(orgA.id, { quote: { accepted_at: new Date() } });
    const old = await quoteFor(orgA.id);
    await makeQuote({ transaction_id: old.txn.id, quote_token: "newer", quote_sent_at: new Date("2026-03-29T10:00:00Z") });
    expect(await quoteQuery(orgA.id)).toHaveLength(0);
  });

  it("leaves out clients who are deleted, merged, opted out, without a phone, or handled by a homeworker", async () => {
    await quoteFor(orgA.id, { client: { deletedAt: new Date() } });
    await quoteFor(orgA.id, { client: { status: "merged" } });
    await quoteFor(orgA.id, { client: { smsOptIn: false } });
    await quoteFor(orgA.id, { client: { phoneNumber: "" } });
    const hwBranch = await makeBranch(orgA.id, { branchType: "homeworker" });
    await quoteFor(orgA.id, { client: { branchId: hwBranch.id } });
    const hwUser = await makeUser();
    await db.insert(userOrgRoles).values({ userId: hwUser.id, orgId: orgA.id, role: "homeworker" });
    await quoteFor(orgA.id, { client: { createdBy: hwUser.id } });
    expect(await quoteQuery(orgA.id)).toHaveLength(0);
  });

  it("leaves out a quote whose link has ended, and one already in the ledger", async () => {
    const ended = await quoteFor(orgA.id);
    await db.insert(quoteLinkExpiry).values({ quoteId: ended.quote.id, orgId: orgA.id, validUntil: new Date("2026-03-29T00:00:00Z") });
    const done = await quoteFor(orgA.id);
    await repo.insertLedgerRow({ orgId: orgA.id, purpose: "quote_follow_up", subjectType: "quote", subjectId: done.quote.id, periodKey: "once" });
    expect(await quoteQuery(orgA.id)).toHaveLength(0);
  });
});

async function bookingFor(orgId: string, over: { client?: ClientOverrides; txn?: Record<string, unknown>; booking?: Record<string, unknown> } = {}) {
  const c = await makeClient({ orgId, phoneNumber: "07700900123", ...over.client });
  const t = await makeTransaction({ user_id: user.id, client_id: c.id, org_id: orgId, ...over.txn });
  const b = await makeBooking({ transaction_id: t.id, travel_date: "2026-03-23", num_of_nights: 7, title: "Tenerife", ...over.booking });
  return { client: c, txn: t, booking: b };
}

const bookingQuery = (orgId: string, fromDay = "2026-03-30", toDay = "2026-03-30") => repo.findWelcomeHomeCandidates({ orgId, fromDay, toDay, now: NOW });

describe("A2 welcome home selector", () => {
  it("matches travel date + nights on the return day, own agency only", async () => {
    const a = await bookingFor(orgA.id); // 23 Mar + 7 nights = 30 Mar
    await bookingFor(orgB.id);
    expect((await bookingQuery(orgA.id)).map((r) => r.bookingId)).toEqual([a.booking.id]);
    expect(await bookingQuery(orgA.id, "2026-03-29", "2026-03-29")).toHaveLength(0);
  });

  it("skips 0-night bookings, lost, inactive, test deals, opted-out and deleted clients", async () => {
    await bookingFor(orgA.id, { booking: { travel_date: "2026-03-30", num_of_nights: 0 } });
    await bookingFor(orgA.id, { booking: { booking_status: "LOST" } });
    await bookingFor(orgA.id, { booking: { is_active: false } });
    await bookingFor(orgA.id, { txn: { is_test: true } });
    await bookingFor(orgA.id, { client: { smsOptIn: false } });
    await bookingFor(orgA.id, { client: { deletedAt: new Date() } });
    expect(await bookingQuery(orgA.id)).toHaveLength(0);
  });

  it("does not mind a clock change inside the trip (24 Oct + 2 nights returns 26 Oct)", async () => {
    const b = await bookingFor(orgA.id, { booking: { travel_date: "2026-10-24", num_of_nights: 2 } });
    expect((await bookingQuery(orgA.id, "2026-10-26", "2026-10-26")).map((r) => r.bookingId)).toEqual([b.booking.id]);
  });

  it("skips a booking already welcomed home (ledger)", async () => {
    const b = await bookingFor(orgA.id);
    await repo.insertLedgerRow({ orgId: orgA.id, purpose: "welcome_home", subjectType: "booking", subjectId: b.booking.id, periodKey: "once" });
    expect(await bookingQuery(orgA.id)).toHaveLength(0);
  });
});

const birthdayQuery = (orgId: string, days: string[], periodKey = "2026") => repo.findBirthdayCandidates({ orgId, days, periodKey });

describe("A3 birthday selector", () => {
  it("matches the month and day, whatever the year, own agency only", async () => {
    const a = await makeClient({ orgId: orgA.id, phoneNumber: "07700900123", DOB: "1980-03-30" });
    await makeClient({ orgId: orgA.id, phoneNumber: "07700900123", DOB: "1980-03-31" });
    await makeClient({ orgId: orgB.id, phoneNumber: "07700900123", DOB: "1980-03-30" });
    expect((await birthdayQuery(orgA.id, ["2026-03-30"])).map((r) => r.clientId)).toEqual([a.id]);
  });

  it("29 February is celebrated on 28 February in a non-leap year, and on the 29th in a leap year", async () => {
    const leap = await makeClient({ orgId: orgA.id, phoneNumber: "07700900123", DOB: "1992-02-29" });
    expect((await birthdayQuery(orgA.id, ["2026-02-28"])).map((r) => r.clientId)).toEqual([leap.id]);
    expect(await birthdayQuery(orgA.id, ["2026-03-01"])).toHaveLength(0);
    expect(await birthdayQuery(orgA.id, ["2028-02-28"], "2028")).toHaveLength(0);
    expect((await birthdayQuery(orgA.id, ["2028-02-29"], "2028")).map((r) => r.clientId)).toEqual([leap.id]);
  });

  it("skips deleted, merged, opted-out and no-phone clients, and anyone already wished this year", async () => {
    await makeClient({ orgId: orgA.id, phoneNumber: "07700900123", DOB: "1980-03-30", deletedAt: new Date() });
    await makeClient({ orgId: orgA.id, phoneNumber: "07700900123", DOB: "1980-03-30", status: "merged" });
    await makeClient({ orgId: orgA.id, phoneNumber: "07700900123", DOB: "1980-03-30", smsOptIn: false });
    await makeClient({ orgId: orgA.id, phoneNumber: "", DOB: "1980-03-30" });
    const wished = await makeClient({ orgId: orgA.id, phoneNumber: "07700900123", DOB: "1980-03-30" });
    await repo.insertLedgerRow({ orgId: orgA.id, purpose: "birthday", subjectType: "client", subjectId: wished.id, periodKey: "2026" });
    expect(await birthdayQuery(orgA.id, ["2026-03-30"])).toHaveLength(0);
    // next year the same client is wished again
    expect((await birthdayQuery(orgA.id, ["2027-03-30"], "2027")).map((r) => r.clientId)).toEqual([wished.id]);
  });

  it("ignores a date of birth in the future", async () => {
    await makeClient({ orgId: orgA.id, phoneNumber: "07700900123", DOB: "2030-03-30" });
    expect(await birthdayQuery(orgA.id, ["2026-03-30"])).toHaveLength(0);
  });
});

describe("ledger", () => {
  it("is strict and idempotent", async () => {
    const key = { orgId: orgA.id, purpose: "birthday" as const, subjectType: "client" as const, subjectId: "x", periodKey: "2026" };
    expect(await repo.hasLedgerRow(key)).toBe(false);
    await repo.insertLedgerRow(key);
    await repo.insertLedgerRow(key);
    expect(await repo.hasLedgerRow(key)).toBe(true);
    expect(await repo.hasLedgerRow({ ...key, orgId: orgB.id })).toBe(false);
    expect(await repo.hasLedgerRow({ ...key, periodKey: "2027" })).toBe(false);
  });
});

describe("rules", () => {
  it("lists only enabled rules of active agencies for the purpose", async () => {
    await db.execute(sql`insert into auto_message_rules (org_id, purpose, enabled) values (${orgA.id}, 'birthday', true), (${orgB.id}, 'birthday', false)`);
    await db.execute(sql`update organization set is_active = false where id = ${orgB.id}`);
    expect((await repo.listEnabledRules("birthday")).map((r) => r.orgId)).toEqual([orgA.id]);
    expect(await repo.listEnabledRules("welcome_home")).toEqual([]);
  });
});
