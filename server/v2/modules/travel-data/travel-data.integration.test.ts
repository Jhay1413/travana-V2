// Needs a live Postgres with the travel-data migration applied: run with `npm run test:integration` against the
// throwaway test database. Written, not run by `npm test`.
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../config/database";
import { accomodation_list, board_basis, country, destination, resorts, room_type } from "@shared/schema";
import { makeBookingAccommodation, makeBooking, makeBoardBasis, makeClient, makeOrg, makeQuote, makeTransaction, makeUser, truncateAll } from "../../test/factories";
import { travelUsageRepository } from "./travel-usage.repository";
import { travelDeleteGuardService } from "./travel-delete-guard.service";
import { travelDataService } from "./travel-data.service";
import { lookupRepository } from "../../lookup/lookup.repository";
import { quote_accomodation } from "@shared/schema";

let orgA: { id: string };
let orgB: { id: string };
let user: { id: string };

async function chain() {
  const [c] = await db.insert(country).values({ country_name: "Spain" }).returning();
  const [d] = await db.insert(destination).values({ name: "Costa", country_id: c.id }).returning();
  const [r] = await db.insert(resorts).values({ name: "Calpe", destination_id: d.id }).returning();
  const [h] = await db.insert(accomodation_list).values({ name: "Hotel Sol", resorts_id: r.id }).returning();
  return { c, d, r, h };
}

async function quoteAt(orgId: string, hotelId: string, extra: { room_type?: string; board_basis_id?: string } = {}) {
  const client = await makeClient({ orgId });
  const txn = await makeTransaction({ user_id: user.id, client_id: client.id, org_id: orgId });
  const q = await makeQuote({ transaction_id: txn.id });
  await db.insert(quote_accomodation).values({ quote_id: q.id, accomodation_id: hotelId, ...extra });
  return q;
}

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
  user = await makeUser();
});

describe("usage scoping", () => {
  it("an agency counts its own quotes only; platform totals count everyone", async () => {
    const { h, c } = await chain();
    await quoteAt(orgA.id, h.id);
    await quoteAt(orgB.id, h.id);
    await quoteAt(orgB.id, h.id);
    expect((await travelUsageRepository.placeUsage("hotel", [h.id], orgA.id)).get(h.id)?.quotes).toBe(1);
    expect((await travelUsageRepository.placeUsage("country", [c.id], orgB.id)).get(c.id)?.quotes).toBe(2);
    expect((await travelUsageRepository.placeUsage("hotel", [h.id], null)).get(h.id)?.quotes).toBe(3);
    const overview = await travelDataService.overview({ orgId: orgA.id, isPlatform: false });
    // truncateAll leaves the shared catalogue tables alone, so other rows may be listed: pick this test's country.
    expect(overview.countries.find((row) => row.id === c.id)?.usage.quotes).toBe(1);
  });

  it("counts bookings too", async () => {
    const { h } = await chain();
    const client = await makeClient({ orgId: orgA.id });
    const txn = await makeTransaction({ user_id: user.id, client_id: client.id, org_id: orgA.id });
    const b = await makeBooking({ transaction_id: txn.id });
    await makeBookingAccommodation({ booking_id: b.id, accomodation_id: h.id });
    expect((await travelUsageRepository.placeUsage("hotel", [h.id], orgA.id)).get(h.id)?.bookings).toBe(1);
  });
});

describe("delete guard", () => {
  it("blocks a country with destinations, then allows an empty one", async () => {
    const { c } = await chain();
    await expect(travelDeleteGuardService.assertCanDelete("country", c.id)).rejects.toMatchObject({ statusCode: 409 });
    const [empty] = await db.insert(country).values({ country_name: "Nowhere" }).returning();
    await expect(travelDeleteGuardService.assertCanDelete("country", empty.id)).resolves.toBeUndefined();
  });

  it("blocks a hotel used by a quote", async () => {
    const { h } = await chain();
    await quoteAt(orgA.id, h.id);
    await expect(travelDeleteGuardService.assertCanDelete("hotel", h.id)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("blocks a room type used on a quote by name, ignoring case, even when no hotel ticks it", async () => {
    const { h } = await chain();
    const [rt] = await db.insert(room_type).values({ name: "Double Room" }).returning();
    await quoteAt(orgA.id, h.id, { room_type: "  double room " });
    await expect(travelDeleteGuardService.assertCanDelete("room-types", rt.id)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("blocks a board basis used on a quote", async () => {
    const { h } = await chain();
    const bb = await makeBoardBasis({ type: "Half Board" });
    await quoteAt(orgA.id, h.id, { board_basis_id: bb.id });
    await expect(travelDeleteGuardService.assertCanDelete("board-basis", bb.id)).rejects.toMatchObject({ statusCode: 409 });
    const unused = await makeBoardBasis({ type: "Self Catering" });
    await expect(travelDeleteGuardService.assertCanDelete("board-basis", unused.id)).resolves.toBeUndefined();
    expect(board_basis).toBeDefined();
  });
});

describe("hidden filter in the pickers", () => {
  it("hiding a country hides its destinations, resorts and hotels, but ids still return them", async () => {
    const { c, d, r, h } = await chain();
    await db.update(country).set({ is_active: false });
    expect((await lookupRepository.getCountries()).map((x) => x.id)).not.toContain(c.id);
    expect(await lookupRepository.getDestinations({})).toHaveLength(0);
    expect(await lookupRepository.getResorts({})).toHaveLength(0);
    expect(await lookupRepository.getAccommodations({})).toHaveLength(0);
    expect((await lookupRepository.getDestinations({ ids: [d.id] })).map((x) => x.id)).toEqual([d.id]);
    expect((await lookupRepository.getResorts({ ids: [r.id] })).map((x) => x.id)).toEqual([r.id]);
    expect((await lookupRepository.getAccommodations({ ids: [h.id] })).map((x) => x.id)).toEqual([h.id]);
  });
});
