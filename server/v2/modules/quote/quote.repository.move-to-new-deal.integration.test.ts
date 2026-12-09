import { describe, it, expect, beforeEach } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "../../config/database";
import { auditLog, booking, quote, transaction } from "@shared/schema";
import { newQuoteRepository } from "./quote.repository";
import { makeBooking, makeClient, makeOrg, makeQuote, makeTransaction, makeUser, truncateAll, makeBranch } from "../../test/factories";

// A booked deal holds a main quote (the one that was converted) and a copy. Converting the COPY on its own
// deal must move it to a new deal: same client / agent / branch / org, the copy becomes the new deal's main,
// and the original deal, its booking and its other quote do not change.
let ids: { orgId: string; userId: string; branchId: string; clientId: string; oldTx: string; mainQuote: string; copyQuote: string; bookingId: string };

beforeEach(async () => {
  await truncateAll();
  const org = await makeOrg();
  const branch = await makeBranch(org.id);
  const agent = await makeUser();
  const client = await makeClient({ orgId: org.id });
  const oldTx = await makeTransaction({
    user_id: agent.id, org_id: org.id, branch_id: branch.id, client_id: client.id, status: "on_booking", lead_source: "FACEBOOK", priority: "high",
  });
  const main = await makeQuote({ transaction_id: oldTx.id, isQuoteCopy: false });
  const copy = await makeQuote({ transaction_id: oldTx.id, isQuoteCopy: true, title: "Copy" });
  const b = await makeBooking({ transaction_id: oldTx.id, quote_id: main.id, booking_status: "BOOKED" });
  ids = { orgId: org.id, userId: agent.id, branchId: branch.id, clientId: client.id, oldTx: oldTx.id, mainQuote: main.id, copyQuote: copy.id, bookingId: b.id };
});

// Unwraps the result: the move reports a failed re-check as { ok: false, code } instead of throwing.
async function move(quoteId: string, fromTransactionId = ids.oldTx) {
  const r = await newQuoteRepository.moveQuoteToNewDeal(quoteId, { fromTransactionId, userId: ids.userId, name: "Agent" });
  if (!r.ok) throw new Error(r.code);
  return r;
}

describe("newQuoteRepository.moveQuoteToNewDeal", () => {
  it("creates a new deal for the same client / agent / branch / org and makes the moved copy its main quote", async () => {
    const moved = await move(ids.copyQuote);

    const [newTx] = await db.select().from(transaction).where(eq(transaction.id, moved.transactionId));
    expect(moved.transactionId).not.toBe(ids.oldTx);
    expect(moved.fromTransactionId).toBe(ids.oldTx);
    expect(newTx).toMatchObject({
      client_id: ids.clientId, user_id: ids.userId, org_id: ids.orgId, branch_id: ids.branchId,
      status: "on_quote", is_active: true, lead_source: "FACEBOOK", priority: "high",
    });

    const [movedQuote] = await db.select().from(quote).where(eq(quote.id, ids.copyQuote));
    expect(movedQuote.transaction_id).toBe(moved.transactionId);
    expect(movedQuote.isQuoteCopy).toBe(false); // valid main on the new deal
  });

  it("leaves the original deal, its booking and its other quote exactly as they were", async () => {
    await move(ids.copyQuote);

    const [oldTx] = await db.select().from(transaction).where(eq(transaction.id, ids.oldTx));
    expect(oldTx).toMatchObject({ status: "on_booking", is_active: true });
    const [oldBooking] = await db.select().from(booking).where(eq(booking.id, ids.bookingId));
    expect(oldBooking).toMatchObject({ transaction_id: ids.oldTx, booking_status: "BOOKED" });
    const [main] = await db.select().from(quote).where(eq(quote.id, ids.mainQuote));
    expect(main).toMatchObject({ transaction_id: ids.oldTx, isQuoteCopy: false });
  });

  it("writes one audit row naming both deals", async () => {
    const moved = await move(ids.copyQuote);
    const rows = await db.select().from(auditLog).where(and(eq(auditLog.action, "quote.move_to_new_deal"), eq(auditLog.entityId, ids.copyQuote)));
    expect(rows).toHaveLength(1);
    expect(rows[0].entityData).toMatchObject({ fromTransactionId: ids.oldTx, toTransactionId: moved.transactionId });
  });

  it("re-checks under the quote lock: a quote that is no longer on the deal we looked at is not moved (QUOTE_MOVED)", async () => {
    const other = await makeTransaction({ user_id: ids.userId, org_id: ids.orgId, client_id: ids.clientId, status: "on_quote" });
    const before = await db.select().from(transaction);
    const r = await newQuoteRepository.moveQuoteToNewDeal(ids.copyQuote, { fromTransactionId: other.id, userId: null, name: null });
    expect(r).toEqual({ ok: false, code: "QUOTE_MOVED" });
    expect(await db.select().from(transaction)).toHaveLength(before.length);
  });

  it("re-checks that the deal still has a booking (DEAL_BOOKING_CHANGED) and that it is not this quote's own (QUOTE_ALREADY_CONVERTED)", async () => {
    await db.update(booking).set({ quote_id: ids.copyQuote }).where(eq(booking.id, ids.bookingId));
    expect(await newQuoteRepository.moveQuoteToNewDeal(ids.copyQuote, { fromTransactionId: ids.oldTx, userId: null, name: null })).toMatchObject({
      ok: false, code: "QUOTE_ALREADY_CONVERTED", existingBooking: { id: ids.bookingId },
    });
    await db.delete(booking).where(eq(booking.id, ids.bookingId));
    expect(await newQuoteRepository.moveQuoteToNewDeal(ids.copyQuote, { fromTransactionId: ids.oldTx, userId: null, name: null })).toEqual({ ok: false, code: "DEAL_BOOKING_CHANGED" });
    const [q] = await db.select().from(quote).where(eq(quote.id, ids.copyQuote));
    expect(q.transaction_id).toBe(ids.oldTx); // never moved
  });

  it("is all or nothing: an unknown quote creates no deal", async () => {
    const before = await db.select().from(transaction);
    expect(await newQuoteRepository.moveQuoteToNewDeal("00000000-0000-0000-0000-000000000000", { fromTransactionId: ids.oldTx, userId: null, name: null })).toEqual({ ok: false, code: "QUOTE_MOVED" });
    expect(await db.select().from(transaction)).toHaveLength(before.length);
  });
});
