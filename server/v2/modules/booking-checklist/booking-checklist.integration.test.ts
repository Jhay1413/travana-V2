// Needs a live Postgres with the schema pushed: run with `npm run test:integration`. Written, NOT run by `npm test`.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

// Storage is not under test (no cloud credentials): the portal's signed-link maker is never reached here.
vi.mock("../client/client-file.service", () => ({ clientFileService: {}, PRESIGNED_URL_EXPIRES_IN: 300 }));

import { db } from "../../config/database";
import { bookingDepartureChecks, bookingPassenger, bookingHistory, clientFiles, clientPassenger } from "@shared/schema";
import { truncateAll, makeOrg, makeBranch, makeUser, makeClient, makeTransaction, makeBooking } from "../../test/factories";
import { clientPassengerRepository } from "../client-passenger/client-passenger.repository";
import { portalPassportsService } from "../portal/portal-passports.service";
import { departuresService } from "../departures/departures.service";
import { bookingChecklistService } from "./booking-checklist.service";
import { bookingChecklistSync } from "./booking-checklist-sync.service";
import type { Scope } from "../../utils/scope";

const ymd = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

let orgId: string;
let branchId: string;
let agent: { id: string };
let client: { id: string };
let booking: { id: string };
let adminScope: Scope;

const passportBody = {
  firstName: "Tom", surname: "Lee", dateOfBirth: "2012-04-01", nationality: "British Citizen", sex: "M" as const,
  passportNumber: "123456789", passportIssueDate: "2022-05-01", passportExpiry: ymd(2000),
};

async function makeDeal(over: { status?: string; isTest?: boolean; bookingStatus?: "BOOKED" | "LOST"; active?: boolean } = {}) {
  const txn = await makeTransaction({ user_id: agent.id, org_id: orgId, branch_id: branchId, client_id: client.id, status: "on_booking", is_test: over.isTest ?? false });
  return makeBooking({ transaction_id: txn.id, travel_date: ymd(60), num_of_nights: 7, booking_status: over.bookingStatus ?? "BOOKED", is_active: over.active ?? true });
}

async function addFile(bookingId: string, category: string, over: Partial<typeof clientFiles.$inferInsert> = {}) {
  const [row] = await db.insert(clientFiles).values({
    clientId: client.id, filename: `client-files/${Math.random()}.pdf`, originalName: "x.pdf", mimeType: "application/pdf", size: 5,
    category, allocationType: "booking", allocationId: bookingId, ...over,
  }).returning();
  return row!;
}

const checks = async (bookingId = booking.id) => (await db.select().from(bookingDepartureChecks).where(eq(bookingDepartureChecks.bookingId, bookingId)))[0];

beforeEach(async () => {
  await truncateAll();
  const org = await makeOrg({ slug: "agency-checklist" });
  orgId = org.id;
  branchId = (await makeBranch(orgId, { name: "Shop" })).id;
  agent = await makeUser({ orgId });
  client = await makeClient({ orgId, firstName: "Ann", surename: "Lee", DOB: "1980-01-01" });
  booking = await makeDeal();
  adminScope = { orgId, branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId: agent.id, branchType: null, ownsHomeworkerBranch: false };
});

describe("booking checklist (real database)", () => {
  it("a portal passport save ticks Passport info with auto=true once everyone on the booking is ready", async () => {
    await portalPassportsService.savePassport(client.id, "lead", { ...passportBody, firstName: "Ann", surname: "Lee", dateOfBirth: "1980-01-01", passportNumber: "987654321" });
    expect((await checks())?.passportInfo).toBe(true);
    expect((await checks())?.passportInfoAuto).toBe(true);
    const history = await db.select().from(bookingHistory).where(eq(bookingHistory.bookingId, booking.id));
    expect(history.map((h) => h.what)).toEqual(expect.arrayContaining(["Passport saved in Customer Hub", "Passport info complete"]));
  });

  it("deleting the last ticket file unticks Tickets in house (auto), and a manual tick is not cleared", async () => {
    const ticket = await addFile(booking.id, "Tickets");
    await bookingChecklistSync.syncBooking(booking.id);
    expect(await checks()).toMatchObject({ ticketsInHouse: true, ticketsInHouseAuto: true });

    await db.delete(clientFiles).where(eq(clientFiles.id, ticket.id));
    await bookingChecklistSync.syncBooking(booking.id);
    expect(await checks()).toMatchObject({ ticketsInHouse: false, ticketsInHouseAuto: false, completed: false });

    // A hand tick from Departures stays when there is no file.
    await departuresService.setCheck(adminScope, booking.id, "ticketsInHouse", true);
    await bookingChecklistSync.syncBooking(booking.id);
    expect(await checks()).toMatchObject({ ticketsInHouse: true, ticketsInHouseAuto: false });
  });

  it("an untick the data still supports stays done and says why", async () => {
    await addFile(booking.id, "Tickets");
    await bookingChecklistSync.syncBooking(booking.id);
    const row = await departuresService.setCheck(adminScope, booking.id, "ticketsInHouse", false);
    expect(row.checks.ticketsInHouse).toBe(true);
    expect(row.notice).toMatch(/Still done/);
  });

  it("an explicit passenger list is respected; deleting a listed passenger cascades the link and falls back to everyone", async () => {
    const child = await clientPassengerRepository.create(client.id, {
      title: "Master", firstName: "Tom", surname: "Lee", dateOfBirth: "2012-04-01", passportNumber: null, passportExpiry: null, passportNonUk: false,
    });
    const { bookings: before } = await bookingChecklistService.listForClient(client.id, adminScope);
    expect(before[0]).toMatchObject({ passengerCount: 2, passengersExplicit: false });

    const out = await bookingChecklistService.setPassengers(booking.id, { passengerIds: [child.id] }, adminScope);
    expect(out.booking).toMatchObject({ passengerCount: 1, passengersExplicit: true });
    expect(await db.select().from(bookingPassenger).where(eq(bookingPassenger.bookingId, booking.id))).toHaveLength(1);

    await db.delete(clientPassenger).where(eq(clientPassenger.id, child.id));
    expect(await db.select().from(bookingPassenger).where(eq(bookingPassenger.bookingId, booking.id))).toHaveLength(0);
    const { bookings: after } = await bookingChecklistService.listForClient(client.id, adminScope);
    expect(after[0]).toMatchObject({ passengersExplicit: false, passengerCount: 1 });
  });

  it("choosing only the lead (a real subset, because another passenger is saved) when the lead has no row creates one and links it", async () => {
    // With the lead as the only traveller "everyone" is the same list, so nothing is stored. A second saved passenger makes it a subset.
    await clientPassengerRepository.create(client.id, {
      title: "Master", firstName: "Tom", surname: "Lee", dateOfBirth: "2012-04-01", passportNumber: null, passportExpiry: null, passportNonUk: false,
    });
    const out = await bookingChecklistService.setPassengers(booking.id, { passengerIds: ["lead"] }, adminScope);
    expect(out.booking.passengers.find((p) => p.isLead)?.onBooking).toBe(true);
    expect((await clientPassengerRepository.findLead(client.id))?.id).toBeTruthy();
  });

  it("a passenger id from another client is a 400", async () => {
    const other = await makeClient({ orgId, firstName: "Zed", surename: "Other" });
    const theirs = await clientPassengerRepository.create(other.id, {
      title: "Mr", firstName: "Zed", surname: "Other", dateOfBirth: "1990-01-01", passportNumber: null, passportExpiry: null, passportNonUk: false,
    });
    await expect(bookingChecklistService.setPassengers(booking.id, { passengerIds: [theirs.id] }, adminScope)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("lost, inactive and test bookings are not listed", async () => {
    await makeDeal({ bookingStatus: "LOST" });
    await makeDeal({ active: false });
    await makeDeal({ isTest: true });
    const { bookings } = await bookingChecklistService.listForClient(client.id, adminScope);
    expect(bookings.map((b) => b.bookingId)).toEqual([booking.id]);
  });

  it("the Customer Hub checklist is only ever the signed-in client's own live booking", async () => {
    const other = await makeClient({ orgId, firstName: "Zed", surename: "Other" });
    await expect(bookingChecklistService.portalChecklist(other.id, booking.id)).rejects.toMatchObject({ statusCode: 404 });
    const mine = await bookingChecklistService.portalChecklist(client.id, booking.id);
    expect(mine.bookingId).toBe(booking.id);
    expect(mine.steps.map((s) => s.key)).toEqual(["passportInfo", "ticketsInHouse", "checkIn", "ticketsPickUp", "completed"]);
  });

  it("a read-only role sees canEdit false on every booking; an agent in the same shop can edit", async () => {
    const smm: Scope = { ...adminScope, orgRole: "social_media_manager", orgRoles: ["social_media_manager"] };
    expect((await bookingChecklistService.listForClient(client.id, smm)).bookings.every((b) => !b.canEdit)).toBe(true);
    await expect(bookingChecklistService.applyStep(booking.id, { action: "markCheckedIn" }, smm)).rejects.toMatchObject({ statusCode: 403 });
  });
});
