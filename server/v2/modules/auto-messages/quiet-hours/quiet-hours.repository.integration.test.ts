import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../../config/database";
import { deferredCustomerMessages, orgMessageSettings } from "@shared/schema";
import { makeBooking, makeClient, makeOrg, makeTransaction, makeUser, truncateAll } from "../../../test/factories";
import { quietHoursRepository as repo } from "./quiet-hours.repository";
import type { HeldDispatchPayload } from "./quiet-hours.types";

// Needs a real Postgres (run with `npm run test:integration`; excluded from `npm test`). Covers the switch read, the held
// rows (duplicate guard, due ordering, the atomic held -> released/cancelled move) and the "still qualifies" re-check.

let orgA: { id: string };
let orgB: { id: string };
let client: { id: string };

const payload = (over: Partial<HeldDispatchPayload> = {}): HeldDispatchPayload => ({
  orgId: orgA.id,
  clientId: client.id,
  purpose: "booking_confirmation",
  triggerSource: "booking.created",
  context: {},
  ...over,
});

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
  client = await makeClient({ orgId: orgA.id });
});

describe("isEnabled", () => {
  it("is false with no row, and reflects the saved switch per agency", async () => {
    expect(await repo.isEnabled(orgA.id)).toBe(false);
    await db.insert(orgMessageSettings).values({ orgId: orgA.id, quietHoursEnabled: true });
    expect(await repo.isEnabled(orgA.id)).toBe(true);
    expect(await repo.isEnabled(orgB.id)).toBe(false);
  });
});

describe("held rows", () => {
  it("insertHeld stores the payload as held; findHeldDuplicate matches agency, client, purpose and booking only", async () => {
    const bookingId = "11111111-1111-4111-8111-111111111111";
    const release = new Date("2026-06-11T07:00:00Z");
    const { id } = await repo.insertHeld(payload({ context: { bookingId } }), release);
    const [stored] = await db.select().from(deferredCustomerMessages).where(eq(deferredCustomerMessages.id, id));
    expect(stored).toMatchObject({ orgId: orgA.id, clientId: client.id, purpose: "booking_confirmation", status: "held" });
    expect(stored?.releaseAt.toISOString()).toBe(release.toISOString());

    expect((await repo.findHeldDuplicate(payload({ context: { bookingId } })))?.id).toBe(id);
    expect(await repo.findHeldDuplicate(payload({ context: {} }))).toBeNull();
    expect(await repo.findHeldDuplicate(payload({ context: { bookingId: "22222222-2222-4222-8222-222222222222" } }))).toBeNull();
    expect(await repo.findHeldDuplicate(payload({ orgId: orgB.id, context: { bookingId } }))).toBeNull();
    expect(await repo.findHeldDuplicate(payload({ purpose: "portal_ready", context: { bookingId } }))).toBeNull();
  });

  it("a row that is no longer held is not a duplicate", async () => {
    const { id } = await repo.insertHeld(payload(), new Date("2026-06-11T07:00:00Z"));
    await repo.transition(id, "released");
    expect(await repo.findHeldDuplicate(payload())).toBeNull();
  });

  it("listDue returns only held rows that are due, oldest first", async () => {
    const a = await repo.insertHeld(payload({ purpose: "portal_ready" }), new Date("2026-06-11T07:00:00Z"));
    const b = await repo.insertHeld(payload(), new Date("2026-06-10T07:00:00Z"));
    await repo.insertHeld(payload({ purpose: "departure_reminder" }), new Date("2026-06-12T07:00:00Z")); // not due
    const c = await repo.insertHeld(payload({ purpose: "balance_reminder" }), new Date("2026-06-10T08:00:00Z"));
    await repo.transition(c.id, "cancelled"); // not held any more
    const due = await repo.listDue(new Date("2026-06-11T07:00:00Z"), 10);
    expect(due.map((r) => r.id)).toEqual([b.id, a.id]);
    expect(await repo.listDue(new Date("2026-06-11T07:00:00Z"), 1)).toHaveLength(1);
  });

  it("transition moves held -> released or cancelled exactly once, even when raced", async () => {
    const { id } = await repo.insertHeld(payload(), new Date("2026-06-11T07:00:00Z"));
    const results = await Promise.all([repo.transition(id, "released"), repo.transition(id, "released"), repo.transition(id, "cancelled"), repo.transition(id, "released")]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await repo.transition(id, "released")).toBe(false);
  });
});

describe("stillQualifies", () => {
  it("true for a live client of the agency; false for another agency's, a deleted one or a merged one", async () => {
    expect(await repo.stillQualifies({ orgId: orgA.id, clientId: client.id })).toBe(true);
    expect(await repo.stillQualifies({ orgId: orgB.id, clientId: client.id })).toBe(false);
    const gone = await makeClient({ orgId: orgA.id, deletedAt: new Date() });
    expect(await repo.stillQualifies({ orgId: orgA.id, clientId: gone.id })).toBe(false);
    const merged = await makeClient({ orgId: orgA.id, mergedIntoId: client.id });
    expect(await repo.stillQualifies({ orgId: orgA.id, clientId: merged.id })).toBe(false);
  });

  it("with a booking: live and the client's own, else false", async () => {
    const user = await makeUser();
    const txn = await makeTransaction({ user_id: user.id, client_id: client.id, org_id: orgA.id });
    const live = await makeBooking({ transaction_id: txn.id });
    expect(await repo.stillQualifies({ orgId: orgA.id, clientId: client.id, bookingId: live.id })).toBe(true);

    const other = await makeClient({ orgId: orgA.id });
    expect(await repo.stillQualifies({ orgId: orgA.id, clientId: other.id, bookingId: live.id })).toBe(false);

    const txn2 = await makeTransaction({ user_id: user.id, client_id: client.id, org_id: orgA.id });
    const cancelled = await makeBooking({ transaction_id: txn2.id, is_active: false });
    expect(await repo.stillQualifies({ orgId: orgA.id, clientId: client.id, bookingId: cancelled.id })).toBe(false);
  });

  it("uses the live-booking rule: LOST is out; NULL is_active and an inactive deal with a live booking stay in", async () => {
    const user = await makeUser();
    const lostTxn = await makeTransaction({ user_id: user.id, client_id: client.id, org_id: orgA.id });
    const lost = await makeBooking({ transaction_id: lostTxn.id, booking_status: "LOST" });
    expect(await repo.stillQualifies({ orgId: orgA.id, clientId: client.id, bookingId: lost.id })).toBe(false);

    const nullTxn = await makeTransaction({ user_id: user.id, client_id: client.id, org_id: orgA.id });
    const nullActive = await makeBooking({ transaction_id: nullTxn.id, is_active: null });
    expect(await repo.stillQualifies({ orgId: orgA.id, clientId: client.id, bookingId: nullActive.id })).toBe(true);

    const deadDeal = await makeTransaction({ user_id: user.id, client_id: client.id, org_id: orgA.id, is_active: false });
    const stillLive = await makeBooking({ transaction_id: deadDeal.id });
    expect(await repo.stillQualifies({ orgId: orgA.id, clientId: client.id, bookingId: stillLive.id })).toBe(true);
  });
});
