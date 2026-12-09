import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { booking, quote, transaction } from "@shared/schema";
import { bookingRepository } from "./booking.repository";
import { newQuoteRepository } from "../quote/quote.repository";
import { makeBooking, makeClient, makeOrg, makeQuote, makeTransaction, makeUser, truncateAll } from "../../test/factories";

// The confirm path (move + booking write) is one database transaction: a failure after the move leaves the
// quote on its original deal and creates no deal and no booking.
let ids: { userId: string; oldTx: string; quoteId: string };

beforeEach(async () => {
  await truncateAll();
  const org = await makeOrg();
  const agent = await makeUser();
  const client = await makeClient({ orgId: org.id });
  const oldTx = await makeTransaction({ user_id: agent.id, org_id: org.id, client_id: client.id, status: "on_booking" });
  const main = await makeQuote({ transaction_id: oldTx.id, isQuoteCopy: false });
  await makeBooking({ transaction_id: oldTx.id, quote_id: main.id, booking_status: "BOOKED" });
  const copy = await makeQuote({ transaction_id: oldTx.id, isQuoteCopy: true });
  ids = { userId: agent.id, oldTx: oldTx.id, quoteId: copy.id };
});

describe("bookingRepository.runInTransaction", () => {
  it("rolls the move back when anything after it fails", async () => {
    const dealsBefore = await db.select().from(transaction);
    await expect(
      bookingRepository.runInTransaction(async () => {
        const moved = await newQuoteRepository.moveQuoteToNewDeal(ids.quoteId, { fromTransactionId: ids.oldTx, userId: ids.userId, name: null });
        expect(moved.ok).toBe(true);
        throw new Error("booking insert failed");
      }),
    ).rejects.toThrow("booking insert failed");

    const [q] = await db.select().from(quote).where(eq(quote.id, ids.quoteId));
    expect(q.transaction_id).toBe(ids.oldTx);
    expect(q.isQuoteCopy).toBe(true);
    expect(await db.select().from(transaction)).toHaveLength(dealsBefore.length);
    expect(await db.select().from(booking)).toHaveLength(1);
  });

  it("commits the move and the booking together when nothing fails", async () => {
    const result = await bookingRepository.runInTransaction(async () => {
      const moved = await newQuoteRepository.moveQuoteToNewDeal(ids.quoteId, { fromTransactionId: ids.oldTx, userId: ids.userId, name: null });
      if (!moved.ok) throw new Error(moved.code);
      return makeBooking({ transaction_id: moved.transactionId, quote_id: ids.quoteId, booking_status: "BOOKED" });
    });
    expect(result.transaction_id).not.toBe(ids.oldTx);
    expect(await db.select().from(booking)).toHaveLength(2);
  });
});
