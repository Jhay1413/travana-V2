import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { referral, wallet_transaction } from "@shared/schema";
import { referralRepository } from "./referral.repository";
import { makeClient, makeOrg, makeTransaction, makeUser, truncateAll } from "../../test/factories";

// The "voided because the booking was lost" marker is an audit_log row (the referral model has no notes column).
let referralId: string;
let referrerId: string;

beforeEach(async () => {
  await truncateAll();
  const org = await makeOrg();
  const agent = await makeUser();
  const referrer = await makeClient({ orgId: org.id });
  const referred = await makeClient({ orgId: org.id });
  referrerId = referrer.id;
  const tx = await makeTransaction({ user_id: agent.id, org_id: org.id, client_id: referred.id, status: "on_booking" });
  const [r] = await db.insert(referral).values({ referrerClientId: referrer.id, referredClientId: referred.id, transactionId: tx.id, referredName: "A B", referralStatus: "PENDING" }).returning();
  referralId = r.id;
});

describe("referral reward voided because the booking was lost", () => {
  it("void leaves the marker, and only a marked reward can be restored", async () => {
    await referralRepository.voidForLostBooking(referralId, "t");
    expect((await db.select().from(referral).where(eq(referral.id, referralId)))[0].referralStatus).toBe("VOIDED");
    expect(await referralRepository.wasVoidedBecauseBookingLost(referralId)).toBe(true);

    await referralRepository.restoreAfterBookingLive(referralId, { payoutAmount: "10.00" });
    expect((await db.select().from(referral).where(eq(referral.id, referralId)))[0].referralStatus).toBe("PENDING");
    expect(await referralRepository.wasVoidedBecauseBookingLost(referralId)).toBe(false); // latest marker is now the restore
  });

  it("an admin's manual void has no marker and is never restorable", async () => {
    await referralRepository.updateStatus(referralId, "VOIDED");
    expect(await referralRepository.wasVoidedBecauseBookingLost(referralId)).toBe(false);
  });

  it("a reward with a wallet transaction is never restorable", async () => {
    await referralRepository.voidForLostBooking(referralId, "t");
    await db.insert(wallet_transaction).values({ client_id: referrerId, type: "credit", amount: "5", source: "referral_commission", referral_id: referralId });
    expect(await referralRepository.wasVoidedBecauseBookingLost(referralId)).toBe(false);
  });

  it("a second lost-void on a reward that is no longer PENDING writes nothing", async () => {
    await referralRepository.updateStatus(referralId, "IN_WALLET");
    await referralRepository.voidForLostBooking(referralId, "t");
    expect((await db.select().from(referral).where(eq(referral.id, referralId)))[0].referralStatus).toBe("IN_WALLET");
    expect(await referralRepository.wasVoidedBecauseBookingLost(referralId)).toBe(false);
  });
});
