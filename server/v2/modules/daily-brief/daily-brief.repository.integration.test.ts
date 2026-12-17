import { randomUUID } from "crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { activityLog, booking, bookingDepartureChecks, enquiry_table, quote, tasks, tickets } from "@shared/schema";
import { departuresRepository } from "../departures/departures.repository";
import { organizationOverviewRepository } from "../organization-overview/organization-overview.repository";
import { db } from "../../config/database";
import { enquiryTableRepository } from "../enquiry/enquiry.repository";
import { newQuoteRepository } from "../quote/quote.repository";
import { bookingRepository } from "../booking/booking.repository";
import { transactionRepository } from "../transaction/transaction.repository";
import { makeBooking, makeBranch, makeClient, makeOrg, makePackageType, makeQuote, makeTransaction, makeUser, truncateAll } from "../../test/factories";
import { dailyBriefRepository as repo } from "./daily-brief.repository";

// Written, not run: needs the test database.
const DAY = { from: new Date("2026-12-14T00:00:00Z"), to: new Date("2026-12-15T00:00:00Z") };
const NOON = new Date("2026-12-14T12:00:00Z");
const NOW = new Date("2026-12-14T15:30:00Z");

let orgId: string;
let otherOrgId: string;
let agentId: string;
let clientId: string;

async function deal(over: { orgId?: string; userId?: string; branchId?: string } = {}) {
  const client = over.orgId && over.orgId !== orgId ? await makeClient({ orgId: over.orgId }) : { id: clientId };
  return makeTransaction({ user_id: over.userId ?? agentId, org_id: over.orgId ?? orgId, client_id: client.id, branch_id: over.branchId });
}

async function enquiryOn(transactionId: string) {
  const holidayType = await makePackageType();
  const [row] = await db.insert(enquiry_table).values({ transaction_id: transactionId, holiday_type_id: holidayType.id }).returning();
  return row;
}

beforeEach(async () => {
  await truncateAll();
  orgId = (await makeOrg()).id;
  otherOrgId = (await makeOrg()).id;
  agentId = (await makeUser()).id;
  clientId = (await makeClient({ orgId })).id;
});

describe("lost_at stamping", () => {
  it("stamps a quote when it moves to lost, keeps the time on a re-save and clears it on restore", async () => {
    const tx = await deal();
    const q = await makeQuote({ transaction_id: tx.id, quote_status: "quoted" });
    const lost = await newQuoteRepository.update(q.id, { quote_status: "lost" });
    expect(lost?.lost_at).toBeInstanceOf(Date);
    await new Promise((r) => setTimeout(r, 15));
    const again = await newQuoteRepository.update(q.id, { quote_status: "lost", title: "edited" });
    expect(again?.lost_at?.getTime()).toBe(lost?.lost_at?.getTime());
    const restored = await newQuoteRepository.update(q.id, { quote_status: "quoted" });
    expect(restored?.lost_at).toBeNull();
    const untouched = await newQuoteRepository.update(q.id, { title: "no status change" });
    expect(untouched?.lost_at).toBeNull();
  });

  it("stamps an enquiry and a booking the same way", async () => {
    const tx = await deal();
    const e = await enquiryOn(tx.id);
    expect((await enquiryTableRepository.update(e.id, { status: "LOST" }))?.lost_at).toBeInstanceOf(Date);
    expect((await enquiryTableRepository.update(e.id, { status: "ACTIVE" }))?.lost_at).toBeNull();

    const tx2 = await deal();
    const b = await makeBooking({ transaction_id: tx2.id, booking_status: "BOOKED" });
    expect((await bookingRepository.update(b.id, { booking_status: "LOST" }))?.lost_at).toBeInstanceOf(Date);
    expect((await bookingRepository.update(b.id, { booking_status: "BOOKED" }))?.lost_at).toBeNull();
  });

  it("stamps through the pipeline's mark-lost write, and leaves a legacy lost row without a stamp", async () => {
    const tx = await deal();
    await makeQuote({ transaction_id: tx.id, quote_status: "quoted", isQuoteCopy: false });
    expect(await transactionRepository.applyLost(tx.id, "on_quote", true)).toBe(1);
    const [row] = await db.select().from(quote).where(eq(quote.transaction_id, tx.id));
    expect(row?.lost_at).toBeInstanceOf(Date);
    expect(await transactionRepository.isLost(tx.id, "on_quote")).toBe(true);
    await transactionRepository.applyLost(tx.id, "on_quote", false);
    expect(await transactionRepository.isLost(tx.id, "on_quote")).toBe(false);
    expect(await transactionRepository.isLost(tx.id, "on_enquiry")).toBe(false);

    const legacyTx = await deal();
    const legacy = await makeQuote({ transaction_id: legacyTx.id, quote_status: "lost" });
    await newQuoteRepository.update(legacy.id, { quote_status: "lost" });
    const [after] = await db.select().from(quote).where(eq(quote.id, legacy.id));
    expect(after?.lost_at).toBeNull();
  });
});

describe("getLostCounts", () => {
  it("counts a deal once per owner when its quote and booking were both lost, inside the window only", async () => {
    const tx = await deal();
    await makeQuote({ transaction_id: tx.id, quote_status: "lost", lost_at: NOON });
    await makeBooking({ transaction_id: tx.id, booking_status: "LOST", lost_at: NOON });
    const other = await deal();
    await makeQuote({ transaction_id: other.id, quote_status: "lost", lost_at: new Date("2026-12-10T12:00:00Z") });
    const foreign = await deal({ orgId: otherOrgId });
    await makeQuote({ transaction_id: foreign.id, quote_status: "lost", lost_at: NOON });

    expect(await repo.getLostCounts(orgId, DAY)).toEqual([{ agentId, count: 1 }]);
  });

  it("ignores free quotes, copies and test deals", async () => {
    const free = await deal();
    await makeQuote({ transaction_id: free.id, quote_status: "lost", lost_at: NOON, isFreeQuote: true });
    const copy = await deal();
    await makeQuote({ transaction_id: copy.id, quote_status: "lost", lost_at: NOON, isQuoteCopy: true });
    const test = await makeTransaction({ user_id: agentId, org_id: orgId, client_id: clientId, is_test: true });
    await makeQuote({ transaction_id: test.id, quote_status: "lost", lost_at: NOON });
    expect(await repo.getLostCounts(orgId, DAY)).toEqual([]);
  });
});

describe("tasks and tickets", () => {
  it("counts open and overdue per person from the tasks table, never completed ones or other orgs", async () => {
    const rows = [
      { completed: false, dueDate: new Date("2026-12-10T09:00:00Z"), orgId },
      { completed: false, dueDate: new Date("2026-12-20T09:00:00Z"), orgId },
      { completed: true, dueDate: new Date("2026-12-01T09:00:00Z"), orgId },
      { completed: false, dueDate: new Date("2026-12-01T09:00:00Z"), orgId: otherOrgId },
    ];
    for (const r of rows) await db.insert(tasks).values({ id: randomUUID(), userId: agentId, title: "t", ...r });
    expect(await repo.getTaskLoad(orgId, [agentId], NOW)).toEqual([{ userId: agentId, open: 2, overdue: 1 }]);
    const overdue = await repo.getOverdueRecords(orgId, [agentId], NOW, 50);
    expect(overdue).toHaveLength(1);
    expect(overdue[0]).toMatchObject({ kind: "Task", userId: agentId });
  });

  it("counts a ticket as open until it is Closed and overdue past its due date, by assignee", async () => {
    const make = (status: string, dueDate: string | null) =>
      db.insert(tickets).values({ userId: agentId, assignedTo: agentId, orgId, type: "Query", status, subject: `s-${status}`, dueDate });
    await make("Open", "2026-12-10 09:00:00");
    await make("Open", "2026-12-30 09:00:00");
    await make("Closed", "2026-12-01 09:00:00");
    expect(await repo.getTicketLoad(orgId, [agentId], NOW)).toEqual([{ userId: agentId, open: 2, overdue: 1 }]);
    const overdue = await repo.getOverdueRecords(orgId, [agentId], NOW, 50);
    expect(overdue.map((o) => o.kind)).toEqual(["Ticket"]);
    expect(overdue[0]?.dueDate.toISOString()).toBe("2026-12-10T09:00:00.000Z");
  });
});

describe("booking agents and the day's bookings", () => {
  it("returns who owns a booking and its branch, only inside the agency", async () => {
    const branch = await makeBranch(orgId, { name: "Leeds" });
    const tx = await deal({ branchId: branch.id });
    const b = await makeBooking({ transaction_id: tx.id });
    const foreignTx = await deal({ orgId: otherOrgId });
    const foreign = await makeBooking({ transaction_id: foreignTx.id });
    const rows = await repo.getBookingAgents(orgId, [b.id, foreign.id]);
    expect(rows).toEqual([{ bookingId: b.id, agentId, agentName: "Test User", branchId: branch.id }]);
  });

  it("lists the day's live bookings with their profit, best first", async () => {
    const small = await makeBooking({ transaction_id: (await deal()).id, package_commission: "100", date_created: NOON });
    const big = await makeBooking({ transaction_id: (await deal()).id, package_commission: "900", date_created: NOON });
    await makeBooking({ transaction_id: (await deal()).id, package_commission: "5", date_created: new Date("2026-12-01T12:00:00Z") });
    await db.update(booking).set({ booking_status: "LOST" }).where(eq(booking.id, small.id));
    const rows = await repo.getDayBookings(orgId, DAY, 10);
    expect(rows.map((r) => [r.bookingId, r.profit])).toEqual([[big.id, 900]]);
  });

  it("filters by the deal's branch BEFORE the cap, so a big booking elsewhere cannot crowd the shop's out", async () => {
    const shop = await makeBranch(orgId, { name: "Leeds" });
    const elsewhere = await makeBranch(orgId, { name: "York" });
    const mine = await makeBooking({ transaction_id: (await deal({ branchId: shop.id })).id, package_commission: "10", date_created: NOON });
    await makeBooking({ transaction_id: (await deal({ branchId: elsewhere.id })).id, package_commission: "900", date_created: NOON });
    await makeBooking({ transaction_id: (await deal({ branchId: elsewhere.id })).id, package_commission: "800", date_created: NOON });
    expect((await repo.getDayBookings(orgId, DAY, 1, [shop.id])).map((r) => r.bookingId)).toEqual([mine.id]);
    expect((await repo.getDayBookings(orgId, DAY, 5, [shop.id, elsewhere.id]))).toHaveLength(3);
  });

  it("people of the agency by id, and the lost counts narrow by the deal's branch", async () => {
    const member = await makeUser({ orgId });
    expect(await repo.getPeople(orgId, [member.id])).toEqual([{ id: member.id, name: "Test User", avatarUrl: null }]);
    expect(await repo.getPeople(otherOrgId, [member.id])).toEqual([]);
    const shop = await makeBranch(orgId, { name: "Leeds" });
    const other = await makeBranch(orgId, { name: "York" });
    await makeQuote({ transaction_id: (await deal({ branchId: shop.id })).id, quote_status: "lost", lost_at: NOON });
    await makeQuote({ transaction_id: (await deal({ branchId: other.id })).id, quote_status: "lost", lost_at: NOON });
    expect(await repo.getLostCounts(orgId, DAY, [shop.id])).toEqual([{ agentId, count: 1 }]);
    expect(await repo.getLostCounts(orgId, DAY, [shop.id, other.id])).toEqual([{ agentId, count: 2 }]);
    expect(await repo.getLostCounts(orgId, DAY)).toEqual([{ agentId, count: 2 }]);
  });
});

describe("feed, sign-ins and meeting ticks", () => {
  it("returns the feed actions of the window for the agency, newest first, optionally by actor", async () => {
    const other = (await makeUser()).id;
    const log = (action: string, actor: string, at: Date, org = orgId, metadata: Record<string, unknown> | null = null) =>
      db.insert(activityLog).values({ orgId: org, actorUserId: actor, actorName: "A B", action, createdAt: at, metadata });
    await log("enquiry.create", agentId, new Date("2026-12-14T09:00:00Z"));
    await log("booking.create", other, new Date("2026-12-14T10:00:00Z"));
    await log("client.update", agentId, new Date("2026-12-14T11:00:00Z"));
    await log("enquiry.create", agentId, new Date("2026-12-13T09:00:00Z"));
    await log("enquiry.create", agentId, new Date("2026-12-14T09:30:00Z"), otherOrgId);
    await log("message.quote_link", agentId, new Date("2026-12-14T08:00:00Z"), orgId, { outcome: "not_sent" });

    const all = await repo.findFeed(orgId, DAY, null, 8);
    expect(all.map((r) => r.action)).toEqual(["booking.create", "enquiry.create"]);
    // No branch matches and the actor is on the roster: entries naming no deal fall back to the roster.
    const mine = await repo.findFeed(orgId, DAY, { branchIds: [randomUUID()], actorIds: [agentId] }, 8);
    expect(mine.map((r) => r.action)).toEqual(["enquiry.create"]);
    expect(await repo.findFeed(orgId, DAY, { branchIds: [randomUUID()], actorIds: [] }, 8)).toEqual([]);
    expect(await repo.findFeed(orgId, DAY, null, 1)).toHaveLength(1);
  });

  it("follows the deal's branch for entries that name a deal, whoever did them", async () => {
    const shop = await makeBranch(orgId, { name: "Leeds" });
    const elsewhere = await makeBranch(orgId, { name: "York" });
    const here = await makeBooking({ transaction_id: (await deal({ branchId: shop.id })).id });
    const there = await makeBooking({ transaction_id: (await deal({ branchId: elsewhere.id })).id });
    const lostHere = await deal({ branchId: shop.id });
    const log = (action: string, entityType: string, entityId: string, at: string) =>
      db.insert(activityLog).values({ orgId, actorUserId: agentId, action, entityType, entityId, createdAt: new Date(at) });
    await log("booking.create", "booking", here.id, "2026-12-14T09:00:00Z");
    await log("booking.create", "booking", there.id, "2026-12-14T10:00:00Z");
    await log("deal.lost", "deal", lostHere.id, "2026-12-14T11:00:00Z");
    // The actor is on the roster, but their entry about York's booking is York's, not the shop's.
    const rows = await repo.findFeed(orgId, DAY, { branchIds: [shop.id], actorIds: [agentId] }, 8);
    expect(rows.map((r) => r.action).sort()).toEqual(["booking.create", "deal.lost"]);
    expect(rows.every((r) => r.entityLabel === null)).toBe(true);
  });

  it("lists who signed in during the window", async () => {
    await db.insert(activityLog).values({ orgId, actorUserId: agentId, action: "auth.sign_in", createdAt: NOON });
    await db.insert(activityLog).values({ orgId, actorUserId: (await makeUser()).id, action: "auth.sign_in", createdAt: new Date("2026-12-13T12:00:00Z") });
    expect(await repo.getSignedInUserIds(orgId, DAY)).toEqual([agentId]);
  });

  it("ticks once per agency, day and key, names who ticked, and unticking deletes the row", async () => {
    await repo.addTick(orgId, "2026-12-14", "target", agentId);
    await repo.addTick(orgId, "2026-12-14", "target", agentId);
    await repo.addTick(otherOrgId, "2026-12-14", "target", agentId);
    await repo.addTick(orgId, "2026-12-13", "target", null);
    expect(await repo.listTicks(orgId, "2026-12-14")).toEqual([{ pointKey: "target", tickedByName: "Test User" }]);
    await repo.removeTick(orgId, "2026-12-14", "target");
    expect(await repo.listTicks(orgId, "2026-12-14")).toEqual([]);
    expect(await repo.listTicks(otherOrgId, "2026-12-14")).toHaveLength(1);
    expect(await repo.listTicks(orgId, "2026-12-13")).toEqual([{ pointKey: "target", tickedByName: null }]);
  });

  it("lists the active branches of the agency only", async () => {
    await makeBranch(orgId, { name: "Leeds" });
    await makeBranch(orgId, { name: "Closed", isActive: false });
    await makeBranch(otherOrgId, { name: "Elsewhere" });
    await makeBranch(orgId, { name: "Pat", branchType: "homeworker" });
    expect((await repo.listBranches(orgId)).map((b) => [b.name, b.branchType])).toEqual([["Leeds", "shop"], ["Pat", "homeworker"]]);
  });
});

describe("bounded departures read and multi-branch totals", () => {
  it("reads departures inside the window plus unpaid balances due by the cut-off, and nothing else", async () => {
    const mk = async (travel: string, over: { paid?: boolean } = {}) => {
      // Priced: a booking with no price is never owing, so it would never be "due".
      const b = await makeBooking({ transaction_id: (await deal()).id, travel_date: travel, sales_price: "1000.00" });
      if (over.paid) await db.insert(bookingDepartureChecks).values({ bookingId: b.id, orgId, fullyPaid: true });
      return b.id;
    };
    // Balance date = travel date minus 14 weeks (98 days) with no operator link. Today 2026-12-14, window to 2026-12-22, cut-off 2026-12-20.
    const soon = await mk("2026-12-16");
    const overdue = await mk("2027-01-10");               // balance date 2026-10-04: overdue
    const dueThisWeek = await mk("2027-03-25");            // balance date 2026-12-17: due by Sunday
    await mk("2027-04-20");                                // balance date 2027-01-12: later than the cut-off
    await mk("2027-01-10", { paid: true });                // overdue but already paid
    await mk("2026-12-01");                                // already departed
    const rows = await departuresRepository.listBriefRows({ orgId, branchId: null, fromYmd: "2026-12-14", toExclYmd: "2026-12-22", balanceDueByYmd: "2026-12-20" });
    expect(rows.map((r) => r.bookingId).sort()).toEqual([soon, overdue, dueThisWeek].sort());
  });

  it("narrows to one shop, and sums several branches in one query", async () => {
    const a = await makeBranch(orgId, { name: "A" });
    const b = await makeBranch(orgId, { name: "B" });
    const c = await makeBranch(orgId, { name: "C" });
    const book = async (branchId: string, pkg: string) => makeBooking({ transaction_id: (await deal({ branchId })).id, package_commission: pkg, date_created: NOON });
    await book(a.id, "100");
    await book(b.id, "40");
    await book(c.id, "7");
    const day = DAY;
    const w = { day, dayPrev: DAY, last7: DAY, month: DAY };
    expect((await organizationOverviewRepository.getWindowTotals(orgId, w, [a.id, b.id])).day).toEqual({ profit: 140, bookings: 2 });
    expect((await organizationOverviewRepository.getWindowTotals(orgId, w, a.id)).day).toEqual({ profit: 100, bookings: 1 });
    expect((await organizationOverviewRepository.getWindowTotals(orgId, w)).day).toEqual({ profit: 147, bookings: 3 });
    expect((await organizationOverviewRepository.getWindowTotals(orgId, w, [])).day).toEqual({ profit: 0, bookings: 0 });
    const bookingsBy = await organizationOverviewRepository.getAgentBookingCounts(orgId, DAY, [a.id, c.id]);
    expect(bookingsBy).toEqual([{ agentId, bookings: 2 }]);
  });
});
