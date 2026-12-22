import { beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { accomodation_list, booking, booking_accomodation, country, destination, resorts, room_type } from "@shared/schema";
import type { Scope } from "../../utils/scope";
import { ensurePackageType, makeBranch, makeBranchMember, makeClient, makeOrg, makeUser, truncateAll } from "../../test/factories";
import { transactionService } from "../transaction/transaction.service";
import { bookingService } from "../booking/booking.service";

// DB-backed (needs the disposable test database; run with `npm run test:integration`). The hotel, resort and room type that Fill from
// iSell proposed are added in the SAME transaction as the booking create / update: once, reused when already there, and nothing is
// kept when the booking fails. Countries and destinations are never created.

let orgId: string;
let agent: Scope;
let clientId: string;
let packageTypeId: string;
let countryId: string;
let destinationId: string;

const NAMES = { resort: "Test Bay Integration", hotel: "Hotel Test Integration Sol", room: "Test Integration Double" };
const pending = () => [
  { token: "r1", kind: "resort", name: NAMES.resort, destinationId, countryId },
  { token: "h1", kind: "hotel", name: NAMES.hotel, destinationId, countryId, resortToken: "r1" },
  { token: "t1", kind: "roomType", name: NAMES.room },
];
const bookingPayload = (over: object = {}) => ({
  holiday_type_id: packageTypeId,
  hays_ref: "HAY-5550001",
  supplier_ref: "S1",
  travel_date: "2027-09-11",
  primaryAccommodation: { accomodation_id: "new:h1", room_type: "new:t1", no_of_nights: 7 },
  pendingCatalogue: pending(),
  ...over,
});
const counts = async () => ({
  resorts: (await db.select().from(resorts).where(eq(resorts.name, NAMES.resort))).length,
  hotels: (await db.select().from(accomodation_list).where(eq(accomodation_list.name, NAMES.hotel))).length,
  rooms: (await db.select().from(room_type).where(eq(room_type.name, NAMES.room))).length,
  countries: Number((await db.select({ n: sql<number>`count(*)` }).from(country))[0].n),
  destinations: Number((await db.select({ n: sql<number>`count(*)` }).from(destination))[0].n),
});

beforeEach(async () => {
  await truncateAll();
  for (const [table, col, name] of [[accomodation_list, accomodation_list.name, NAMES.hotel], [resorts, resorts.name, NAMES.resort], [room_type, room_type.name, NAMES.room]] as const) await db.delete(table).where(eq(col, name));
  orgId = (await makeOrg()).id;
  const branchId = (await makeBranch(orgId, { name: "Shop A" })).id;
  const user = await makeUser({});
  await makeBranchMember({ orgId, branchId, userId: user.id, orgRole: "agent" });
  agent = { orgId, branchId, orgRole: "agent", orgRoles: ["agent"], userId: user.id, branchType: "shop", ownsHomeworkerBranch: false };
  clientId = (await makeClient({ orgId, branchId })).id;
  packageTypeId = (await ensurePackageType("Package Holiday")).id;
  const [c] = await db.insert(country).values({ country_name: "Testland Integration Catalogue" }).returning();
  const [d] = await db.insert(destination).values({ name: "Test Region Integration Catalogue", country_id: c.id }).returning();
  countryId = c.id;
  destinationId = d.id;
});

describe("create: the booking and the new catalogue rows are one transaction", () => {
  it("adds the resort, hotel and room type once, points the booking at them, and creates no country or destination", async () => {
    const before = await counts();
    const out = await transactionService.createTransactionWithBooking({ client_id: clientId } as never, bookingPayload() as never, agent);
    const after = await counts();
    expect(after).toMatchObject({ resorts: 1, hotels: 1, rooms: 1, countries: before.countries, destinations: before.destinations });
    const [hotel] = await db.select().from(accomodation_list).where(eq(accomodation_list.name, NAMES.hotel));
    const [resort] = await db.select().from(resorts).where(eq(resorts.name, NAMES.resort));
    const [room] = await db.select().from(room_type).where(eq(room_type.name, NAMES.room));
    expect(hotel.resorts_id).toBe(resort.id);
    expect(resort.destination_id).toBe(destinationId);
    const [row] = await db.select().from(booking_accomodation).where(eq(booking_accomodation.booking_id, out.booking.id));
    expect(row).toMatchObject({ accomodation_id: hotel.id, room_type: room.id });
  });

  it("a second save with the same proposal reuses the rows (no duplicates)", async () => {
    await transactionService.createTransactionWithBooking({ client_id: clientId } as never, bookingPayload() as never, agent);
    await transactionService.createTransactionWithBooking({ client_id: clientId } as never, bookingPayload({ hays_ref: "HAY-5550002" }) as never, agent);
    expect(await counts()).toMatchObject({ resorts: 1, hotels: 1, rooms: 1 });
  });

  it("two saves at once add each name once", async () => {
    await Promise.allSettled([
      transactionService.createTransactionWithBooking({ client_id: clientId } as never, bookingPayload() as never, agent),
      transactionService.createTransactionWithBooking({ client_id: clientId } as never, bookingPayload({ hays_ref: "HAY-5550003" }) as never, agent),
    ]);
    expect(await counts()).toMatchObject({ resorts: 1, hotels: 1, rooms: 1 });
  });

  it("when the booking fails, nothing is added to the catalogue", async () => {
    // A later row of the same save fails (a bad extra row): the whole save rolls back, the new hotel with it.
    await expect(
      transactionService.createTransactionWithBooking({ client_id: clientId } as never, bookingPayload({ extraAccommodations: [{ accomodation_id: "new:h1", tour_operator_id: "not-a-uuid" }] }) as never, agent),
    ).rejects.toBeDefined();
    expect(await counts()).toMatchObject({ resorts: 0, hotels: 0, rooms: 0 });
    expect(await db.select().from(booking).where(eq(booking.hays_ref, "HAY-5550001"))).toHaveLength(0);
  });

  it("a destination that is not in the named country is refused and nothing is kept", async () => {
    const [other] = await db.insert(country).values({ country_name: "Otherland Integration Catalogue" }).returning();
    const bad = pending().map((e) => (e.kind === "roomType" ? e : { ...e, countryId: other.id }));
    await expect(transactionService.createTransactionWithBooking({ client_id: clientId } as never, bookingPayload({ pendingCatalogue: bad }) as never, agent)).rejects.toMatchObject({ statusCode: 400 });
    expect(await counts()).toMatchObject({ resorts: 0, hotels: 0, rooms: 0 });
  });

  it("a homeworker cannot add to the catalogue", async () => {
    const homeworker: Scope = { ...agent, orgRole: "homeworker", orgRoles: ["homeworker"] };
    await expect(transactionService.createTransactionWithBooking({ client_id: clientId } as never, bookingPayload() as never, homeworker)).rejects.toThrow(); // refused (before or at the catalogue step)
    expect(await counts()).toMatchObject({ resorts: 0, hotels: 0 });
  });
});

describe("update: the same on the edit save", () => {
  it("adds the hotel and room type on an extra accommodation row and the primary row of an existing booking", async () => {
    const created = await transactionService.createTransactionWithBooking({ client_id: clientId } as never, bookingPayload({ primaryAccommodation: undefined, pendingCatalogue: undefined }) as never, agent);
    await bookingService.updateBooking(created.booking.id, { extraAccommodations: [{ accomodation_id: "new:h1", room_type: "new:t1", booking_ref: "5550011" }], pendingCatalogue: pending() } as never, agent);
    expect(await counts()).toMatchObject({ resorts: 1, hotels: 1, rooms: 1 });
    const rows = await db.select().from(booking_accomodation).where(and(eq(booking_accomodation.booking_id, created.booking.id), eq(booking_accomodation.is_primary, false)));
    expect(rows).toHaveLength(1);
    expect(rows[0].accomodation_id).not.toMatch(/^new:/);
  });
});
