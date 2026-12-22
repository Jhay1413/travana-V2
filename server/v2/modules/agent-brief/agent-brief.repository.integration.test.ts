import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { activityLog, enquiry_table, quote, quoteViewsTable } from "@shared/schema";
import { makeBooking, makeClient, makeOrg, makeQuote, makeTransaction, makeUser, makePackageType, truncateAll } from "../../test/factories";
import { agentProfileRepository } from "../agent-profile/agent-profile.repository";
import { agentBriefService } from "./agent-brief.service";
import { agentBriefRepository as repo } from "./agent-brief.repository";

// Written, not run: needs the test database (Docker, localhost:55432).
const DAY = { from: new Date("2026-12-14T00:00:00Z"), to: new Date("2026-12-15T00:00:00Z") };
const NOON = new Date("2026-12-14T12:00:00Z");
const NOW = new Date("2026-12-14T15:30:00Z");

let orgId: string;
let otherOrgId: string;
let agentId: string;
let otherAgentId: string;
let clientId: string;

async function deal(over: { userId?: string } = {}) {
  return makeTransaction({ user_id: over.userId ?? agentId, org_id: orgId, client_id: clientId });
}

beforeEach(async () => {
  await truncateAll();
  orgId = (await makeOrg()).id;
  otherOrgId = (await makeOrg()).id;
  agentId = (await makeUser({ orgId })).id;
  otherAgentId = (await makeUser({ orgId })).id;
  clientId = (await makeClient({ orgId })).id;
});

describe("another agency's person", () => {
  it("is a 404 for the service and has no membership row to read", async () => {
    const foreignUser = await makeUser({ orgId: otherOrgId });
    expect(await agentProfileRepository.listMemberships(foreignUser.id, orgId)).toEqual([]);
    const admin = { orgRole: "org_admin", orgId, branchId: null, userId: agentId } as never;
    await expect(agentBriefService.getBrief(admin, foreignUser.id, "today", NOW)).rejects.toMatchObject({ statusCode: 404 });
    await expect(agentBriefService.saveNote(admin, foreignUser.id, "hello")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("never lists another agency's deals for the same person id", async () => {
    const foreignClient = await makeClient({ orgId: otherOrgId });
    const tx = await makeTransaction({ user_id: agentId, org_id: otherOrgId, client_id: foreignClient.id });
    const holidayType = await makePackageType();
    await db.insert(enquiry_table).values({ transaction_id: tx.id, holiday_type_id: holidayType.id, date_created: NOON });
    expect(await repo.listEnquiries(orgId, agentId, DAY, NOW, 50)).toEqual([]);
  });
});

describe("the day lists", () => {
  it("lists the person's enquiries of the day only, with the derived status", async () => {
    const holidayType = await makePackageType();
    const mine = await deal();
    const theirs = await deal({ userId: otherAgentId });
    const outside = await deal();
    await db.insert(enquiry_table).values([
      { transaction_id: mine.id, holiday_type_id: holidayType.id, date_created: NOON, title: "Maldives" },
      { transaction_id: theirs.id, holiday_type_id: holidayType.id, date_created: NOON },
      { transaction_id: outside.id, holiday_type_id: holidayType.id, date_created: new Date("2026-12-13T12:00:00Z") },
    ]);
    const rows = await repo.listEnquiries(orgId, agentId, DAY, NOW, 50);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: "Maldives", lost: false, hasBooking: false, hasQuote: false, callBackDue: false });
  });

  it("lists quotes sent in the window with their viewed and accepted state", async () => {
    const tx = await deal();
    const q = await makeQuote({ transaction_id: tx.id, quote_status: "quoted", quote_sent_at: NOON, sales_price: "2380.00" });
    await db.insert(quoteViewsTable).values({ quoteId: q.id });
    const other = await deal({ userId: otherAgentId });
    await makeQuote({ transaction_id: other.id, quote_status: "quoted", quote_sent_at: NOON });
    const rows = await repo.listQuotes(orgId, agentId, DAY, 50);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: q.id, price: 2380, viewed: true, accepted: false });
    await db.update(quote).set({ accepted_at: NOON }).where(eq(quote.id, q.id));
    expect((await repo.listQuotes(orgId, agentId, DAY, 50))[0].accepted).toBe(true);
  });

  it("lists the person's bookings of the day with the money", async () => {
    const tx = await deal();
    const b = await makeBooking({ transaction_id: tx.id, booking_status: "BOOKED", date_created: NOON, sales_price: "1000.00" });
    const other = await deal({ userId: otherAgentId });
    await makeBooking({ transaction_id: other.id, booking_status: "BOOKED", date_created: NOON });
    const rows = await repo.listBookings(orgId, agentId, DAY, 50);
    expect(rows.map((r) => r.id)).toEqual([b.id]);
    expect(rows[0]).toMatchObject({ totalPence: 100000, paidPence: 0, legacyTick: false });
  });

  it("counts messages in SQL: emails, inbox replies, sent texts and sent SMS quote links; not fallbacks or WhatsApp quote links", async () => {
    const at = NOON;
    const row = (action: string, metadata: Record<string, unknown>, actorUserId = agentId) => ({ orgId, actorUserId, action, metadata, createdAt: at });
    await db.insert(activityLog).values([
      row("message.send", { channel: "email" }),
      row("message.send", { channel: "inbox" }),
      row("message.send", { channel: "sms", sent: 4 }),
      row("message.quote_link", { channel: "sms", outcome: "sent" }),
      row("message.quote_link", { channel: "sms", outcome: "fallback" }),
      row("message.quote_link", { channel: "whatsapp", outcome: "sent" }),
      row("message.send", { channel: "email" }, otherAgentId),
    ]);
    expect(await repo.countMessagesSent(orgId, agentId, DAY)).toBe(7);
    expect(await repo.countMessagesSent(otherOrgId, agentId, DAY)).toBe(0);
  });

  it("keeps a note per person per agency: the second save replaces the first", async () => {
    await repo.upsertNote(orgId, agentId, "first", agentId);
    await repo.upsertNote(orgId, agentId, "second", otherAgentId);
    const note = await repo.getNote(orgId, agentId);
    expect(note?.body).toBe("second");
    expect(await repo.getNote(otherOrgId, agentId)).toBeNull();
    expect(await repo.getNote(orgId, otherAgentId)).toBeNull();
  });
});
