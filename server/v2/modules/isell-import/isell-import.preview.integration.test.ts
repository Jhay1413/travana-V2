import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { db } from "../../config/database";
import { accomodation_list, airport, board_basis, booking, bookingPayments, clientTable, country, cruise_line, cruise_ship, destination, isellBookingImports, lodges, package_type, park, resorts, room_type, tour_operator, transaction } from "@shared/schema";
import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import type { IsellOverview } from "@shared/isell-import/isell-overview.contract";
import type { Scope } from "../../utils/scope";
import { ensurePackageType, makeBoardBasis, makeBranch, makeBranchMember, makeClient, makeOrg, makeUser, truncateAll } from "../../test/factories";
import { fixture } from "../isell-reader/isell-reader.fixtures";
import { parseOverview } from "../isell-reader/isell-reader.overview-parser";

// DB-backed (needs the disposable test database; run with `npm run test:integration`). "Fill from iSell" is READ ONLY: the reader,
// the settings gate and the AI are faked (no test talks to iSell or an AI provider); the catalogue lookups, the duplicate check and
// the read lease are real. Every test checks that nothing was written.

const fakes = vi.hoisted(() => ({ read: vi.fn(), requestState: vi.fn(), ai: vi.fn() }));
vi.mock("../isell-reader/isell-reader.service", () => ({ isellReaderService: { readBookingForImport: (...a: unknown[]) => fakes.read(...a) } }));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: { requestState: (...a: unknown[]) => fakes.requestState(...a) } }));
vi.mock("./isell-import.ai", () => ({ openAiElementReader: { readElement: (...a: unknown[]) => fakes.ai(...a) } }));

import { orgTourOperatorRepository } from "../tour-operator/org-tour-operator.repository";
import { resetPreviewLimit } from "./isell-import.preview-limit";
import { resetReaderGuard } from "./isell-import.reader-guard";
import { isellImportService } from "./isell-import.service";

const NOW = new Date("2026-12-21T12:00:00Z");
const HAY = "HAY-1000001";

const READ: IsellBookingRead = {
  haysRef: HAY,
  isellBookingId: "10000001",
  bookedOn: "2026-03-05",
  departureDate: "2027-09-11",
  bookingStatus: "Confirmed",
  dueDate: "2027-07-12",
  balanceDuePence: 120000,
  tradingName: "Test Travel Deals",
  receipts: [{ id: "20000001", date: "2026-03-05", method: "Visa Debit", totalPence: 150000, cardFeePence: 0, unapportionedPence: 150000 }],
  refunds: [],
};

let orgId: string;
let shopA: string;
let shopB: string;
let agentA: Scope;
let agentB: Scope;
let operatorId: string;

const scopeFor = (userId: string, branchId: string, role: Scope["orgRole"]): Scope => ({ orgId, branchId, orgRole: role, orgRoles: [role], userId, branchType: "shop", ownsHomeworkerBranch: false });
const giveOverview = (overview: IsellOverview = parseOverview(fixture("overview-package.html")), read: IsellBookingRead = READ): void => fakes.read.mockResolvedValue({ overview, read });

const tableCounts = async () => {
  const n = async (table: PgTable): Promise<number> => Number((await db.select({ n: sql<number>`count(*)` }).from(table))[0].n);
  return {
    clients: await n(clientTable),
    deals: await n(transaction),
    bookings: await n(booking),
    payments: await n(bookingPayments),
    imports: await n(isellBookingImports),
    operators: await n(tour_operator),
    airports: await n(airport),
    hotels: await n(accomodation_list),
    boards: await n(board_basis),
    types: await n(package_type),
  };
};

beforeEach(async () => {
  await truncateAll();
  resetPreviewLimit();
  resetReaderGuard();
  fakes.read.mockReset();
  fakes.ai.mockReset().mockResolvedValue(null);
  fakes.requestState.mockReset().mockResolvedValue({ mode: "reader", block: null });
  orgId = (await makeOrg()).id;
  shopA = (await makeBranch(orgId, { name: "Shop A" })).id;
  shopB = (await makeBranch(orgId, { name: "Shop B" })).id;
  const a = await makeUser({});
  const b = await makeUser({});
  await makeBranchMember({ orgId, branchId: shopA, userId: a.id, orgRole: "agent" });
  await makeBranchMember({ orgId, branchId: shopB, userId: b.id, orgRole: "agent" });
  agentA = scopeFor(a.id, shopA, "agent");
  agentB = scopeFor(b.id, shopB, "agent");

  await ensurePackageType("Package Holiday");
  await ensurePackageType("Hotel Only");
  await ensurePackageType("Flight Only");
  const [op] = await db.insert(tour_operator).values({ name: "Test Operator Holidays" }).returning();
  operatorId = op.id;
  await orgTourOperatorRepository.ensureLink(orgId, op.id, null, null);
  // The shared catalogues are not emptied by truncateAll: start with exactly one row for each name the fixture page uses.
  await db.delete(airport).where(sql`${airport.airport_code} IN ('LGW', 'PMI')`);
  await db.delete(accomodation_list).where(eq(accomodation_list.name, "Hotel Test Sol"));
  await db.delete(board_basis).where(eq(board_basis.type, "All Inclusive"));
  await db.insert(airport).values([
    { airport_code: "LGW", airport_name: "Test Gatwick" },
    { airport_code: "PMI", airport_name: "Test Palma" },
  ]);
  await db.insert(accomodation_list).values({ name: "Hotel Test Sol" });
  await makeBoardBasis({ type: "All Inclusive" });
  // The fixture's room type, so the clean preview matches it to a real id (the shared catalogue is not truncated).
  await db.delete(room_type).where(eq(room_type.name, "TST01 - Test Double Room"));
  await db.insert(room_type).values({ name: "TST01 - Test Double Room" });
  giveOverview();
});

describe("preview against the real catalogues", () => {
  it("matches the operator, hotel, board basis, airports and holiday type to real ids and writes nothing at all", async () => {
    const before = await tableCounts();
    const out = await isellImportService.preview(agentA, HAY, NOW);
    expect(out.unresolved).toEqual([]);
    expect(out.form.tourOperatorId).toBe(operatorId);
    expect(out.form.accommodationId).toMatch(/[0-9a-f-]{36}/);
    expect(out.form.boardBasisId).toMatch(/[0-9a-f-]{36}/);
    expect(out.form.packageType).toMatch(/[0-9a-f-]{36}/);
    expect(out.form.outboundDepartAirportId).toMatch(/[0-9a-f-]{36}/);
    expect(out.form).toMatchObject({ price: 2400, commission: 300, discount: 0, serviceCharge: 0, nights: 7 });
    expect(await tableCounts()).toEqual(before);
  });

  it("an unknown operator or hotel is listed for the staff to pick, never created", async () => {
    await db.delete(accomodation_list).where(eq(accomodation_list.name, "Hotel Test Sol"));
    await db.delete(airport).where(eq(airport.airport_code, "PMI"));
    const before = await tableCounts();
    const out = await isellImportService.preview(agentA, HAY, NOW);
    expect(out.unresolved.map((u) => u.problemCode)).toEqual(expect.arrayContaining(["ACCOMMODATION_UNKNOWN", "AIRPORT_UNKNOWN"]));
    expect(await tableCounts()).toEqual(before);
  });

  it("two previews of one HAY at once both answer (no import row, no lock left behind)", async () => {
    const results = await Promise.allSettled([isellImportService.preview(agentA, HAY, NOW), isellImportService.preview(agentA, HAY, NOW)]);
    // One may be told the agency is busy (the per-agency read lease); never anything else.
    for (const r of results) if (r.status === "rejected") expect((r.reason as { code?: string }).code).toBe("ISELL_IMPORT_BUSY");
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    expect((await tableCounts()).imports).toBe(0);
  });
});

describe("the hotel's location from the catalogue", () => {
  const seedChain = async (opts: { withDestination?: boolean } = {}) => {
    // Shared catalogues survive truncateAll: clear the names this test uses first.
    await db.delete(accomodation_list).where(eq(accomodation_list.name, "Hotel Test Sol"));
    await db.delete(resorts).where(eq(resorts.name, "Test Resort Ixtapa"));
    await db.delete(destination).where(eq(destination.name, "Test Region Ixtapa"));
    await db.delete(country).where(eq(country.country_name, "Testland Ixtapa"));
    const [c] = await db.insert(country).values({ country_name: "Testland Ixtapa" }).returning();
    const [d] = await db.insert(destination).values({ name: "Test Region Ixtapa", country_id: c.id }).returning();
    const [r] = await db.insert(resorts).values({ name: "Test Resort Ixtapa", destination_id: opts.withDestination === false ? null : d.id }).returning();
    const [a] = await db.insert(accomodation_list).values({ name: "Hotel Test Sol", resorts_id: r.id }).returning();
    return { c, d, r, a };
  };

  it("returns the country, destination and resort of the matched hotel, and writes nothing", async () => {
    const { c, d, r, a } = await seedChain();
    const before = await tableCounts();
    const out = await isellImportService.preview(agentA, HAY, NOW);
    expect(out.form).toMatchObject({ accommodationId: a.id, resort: r.id, destination: d.id, country: c.id });
    expect(await tableCounts()).toEqual(before);
  });

  it("a hotel whose resort has no destination fills only the resort", async () => {
    const { r } = await seedChain({ withDestination: false });
    const out = await isellImportService.preview(agentA, HAY, NOW);
    expect(out.form.resort).toBe(r.id);
    expect(out.form.destination).toBeUndefined();
    expect(out.form.country).toBeUndefined();
    expect(out.unresolved.map((u) => u.problemCode)).not.toContain("ACCOMMODATION_UNKNOWN");
  });

  it("an unmatched hotel uses the one resort named exactly like iSell's (any case)", async () => {
    const { c, d, r } = await seedChain();
    await db.delete(accomodation_list).where(eq(accomodation_list.name, "Hotel Test Sol"));
    const overview = parseOverview(fixture("overview-package.html"));
    giveOverview({ ...overview, elements: overview.elements.map((e) => (e.kind !== "unknown" && e.hotelName ? { ...e, resort: "test resort IXTAPA" } : e)) });
    const out = await isellImportService.preview(agentA, HAY, NOW);
    expect(out.form).toMatchObject({ resort: r.id, destination: d.id, country: c.id });
    // Not in the catalogue: proposed as a new hotel under that resort, added only when the booking is saved.
    expect(out.form.accommodationId).toMatch(/^new:/);
    expect(out.unresolved.map((u) => u.problemCode)).toContain("ACCOMMODATION_WILL_BE_ADDED");
  });

  it("two resorts with the same name leave the location empty", async () => {
    const { d } = await seedChain();
    await db.insert(resorts).values({ name: "Test Resort Ixtapa", destination_id: d.id });
    await db.delete(accomodation_list).where(eq(accomodation_list.name, "Hotel Test Sol"));
    const overview = parseOverview(fixture("overview-package.html"));
    giveOverview({ ...overview, elements: overview.elements.map((e) => (e.kind !== "unknown" && e.hotelName ? { ...e, resort: "Test Resort Ixtapa" } : e)) });
    const out = await isellImportService.preview(agentA, HAY, NOW);
    expect(out.form.resort).toBeUndefined();
    expect(out.form.country).toBeUndefined();
  });
});

describe("a HAY already in Travana", () => {
  const seedBooking = async (branchId: string, userId: string, status = "on_booking"): Promise<string> => {
    const client = await makeClient({ orgId, branchId });
    const [deal] = await db.insert(transaction).values({ client_id: client.id, user_id: userId, org_id: orgId, branch_id: branchId, status }).returning();
    const [b] = await db.insert(booking).values({ transaction_id: deal.id, hays_ref: HAY, supplier_ref: "X", travel_date: "2027-09-11", holiday_type_id: (await ensurePackageType("Package Holiday")).id }).returning();
    return b.id;
  };

  it("is reported with a link to a booking the caller can open (another shop's too), and the form still fills", async () => {
    const id = await seedBooking(shopB, agentB.userId as string);
    const out = await isellImportService.preview(agentA, HAY, NOW);
    expect(out.alreadyInTravana).toEqual({ bookingId: id });
    expect(out.form.price).toBe(2400);
  });

  it("is reported with only the shop name when the caller cannot open it (a homeworker's booking)", async () => {
    const homeBranch = await makeBranch(orgId, { name: "Home Worker Branch", branchType: "homeworker" });
    await seedBooking(homeBranch.id, agentB.userId as string);
    const out = await isellImportService.preview(agentA, HAY, NOW);
    expect(out.alreadyInTravana).toEqual({ shopName: "Home Worker Branch" });
  });

  it("another agency's booking with the same HAY is not reported", async () => {
    const other = await makeOrg({ name: "Other Agency" });
    const otherClient = await makeClient({ orgId: other.id });
    const otherUser = await makeUser({});
    const [deal] = await db.insert(transaction).values({ client_id: otherClient.id, user_id: otherUser.id, org_id: other.id, status: "on_booking" }).returning();
    await db.insert(booking).values({ transaction_id: deal.id, hays_ref: HAY, supplier_ref: "X", travel_date: "2027-01-01", holiday_type_id: (await ensurePackageType("Package Holiday")).id });
    expect((await isellImportService.preview(agentA, HAY, NOW)).alreadyInTravana).toBeNull();
  });
});

describe("gates", () => {
  it("a cancelled iSell booking is refused with nothing written", async () => {
    giveOverview(parseOverview(fixture("overview-cancelled.html")), { ...READ, bookingStatus: "Cancelled" });
    const before = await tableCounts();
    await expect(isellImportService.preview(agentA, HAY, NOW)).rejects.toMatchObject({ statusCode: 409, code: "ISELL_BOOKING_CANCELLED" });
    expect(await tableCounts()).toEqual(before);
  });

  it("a reader that is not ready refuses with its message before iSell is touched", async () => {
    fakes.requestState.mockResolvedValue({ mode: "reader", block: { code: "ISELL_PLATFORM_PAUSED", message: "iSell checks are paused" } });
    await expect(isellImportService.preview(agentA, HAY, NOW)).rejects.toMatchObject({ statusCode: 409, message: "iSell checks are paused" });
    expect(fakes.read).not.toHaveBeenCalled();
  });

  it("at most 20 reads per agency in 10 minutes", async () => {
    for (let i = 0; i < 20; i += 1) await isellImportService.preview(agentA, HAY, NOW);
    await expect(isellImportService.preview(agentA, HAY, NOW)).rejects.toMatchObject({ statusCode: 429, code: "ISELL_IMPORT_RATE_LIMITED" });
  });
});

describe("cruise and hot tub break against the real catalogue", () => {
  const hotTubOverview = () => parseOverview(fixture("overview-hot-tub.html"));
  const seedPark = async (name: string, over: Partial<typeof park.$inferInsert> = {}) => (await db.insert(park).values({ name, ...over }).returning())[0];
  const seedLodge = async (parkId: string, code: string | null, name = "Test Lodge Lumiere") => (await db.insert(lodges).values({ park_id: parkId, lodge_name: name, lodge_code: code, created_at: new Date("2025-01-01T00:00:00Z") }).returning())[0];

  beforeEach(async () => {
    // Shared catalogues survive truncateAll: clear the names this block uses first.
    await db.delete(lodges).where(eq(lodges.lodge_name, "Test Lodge Lumiere"));
    await db.delete(park).where(sql`${park.name} IN ('Testfield Luxury Lodges', 'Test Wold View Country Park')`);
    await ensurePackageType("Hot Tub Break");
    await ensurePackageType("Cruise Package");
    giveOverview(hotTubOverview(), { ...READ, departureDate: "2027-06-14" });
  });

  it("a lodge whose name equals the hotel and whose park mentions the resort is a Hot Tub Break with the lodge and park ids; writes nothing", async () => {
    const p = await seedPark("Testfield Luxury Lodges");
    const l = await seedLodge(p.id, "LP10001");
    const before = await tableCounts();
    const out = await isellImportService.preview(agentA, HAY, NOW);
    expect(out.form).toMatchObject({ lodgeId: l.id, parkId: p.id });
    expect(out.form.packageType).toMatch(/[0-9a-f-]{36}/);
    expect(await tableCounts()).toEqual(before);
  });

  it("the same lodge name at another park (Wold View) is ruled out by the resort", async () => {
    await seedLodge((await seedPark("Test Wold View Country Park")).id, "LP99999");
    const out = await isellImportService.preview(agentA, HAY, NOW);
    expect(out.form.lodgeId).toBeUndefined();
  });

  it("two rows of one lodge, one with a Ref: prefix, are one lodge (the unprefixed row is taken)", async () => {
    const p = await seedPark("Testfield Luxury Lodges");
    await seedLodge(p.id, "Ref: LP10001");
    const real = await seedLodge(p.id, "LP10001");
    expect((await isellImportService.preview(agentA, HAY, NOW)).form.lodgeId).toBe(real.id);
  });

  it("different lodge codes in the park are ambiguous: still a hot tub break, the lodge left for the staff", async () => {
    const p = await seedPark("Testfield Luxury Lodges");
    await seedLodge(p.id, "LP1");
    await seedLodge(p.id, "LP2");
    const out = await isellImportService.preview(agentA, HAY, NOW);
    expect(out.form.lodgeId).toBeUndefined();
    expect(out.unresolved.map((u) => u.problemCode)).toContain("LODGE_UNKNOWN");
  });

  describe("the operator-history suggestion", () => {
    let hotOp: string;
    const seedHistory = async (orgIdFor: string, branchId: string, total: number, hotTub: number): Promise<void> => {
      const hot = await ensurePackageType("Hot Tub Break");
      const other = await ensurePackageType("Package Holiday");
      for (let i = 0; i < total; i += 1) {
        const client = await makeClient({ orgId: orgIdFor, branchId });
        const [deal] = await db.insert(transaction).values({ client_id: client.id, user_id: agentA.userId as string, org_id: orgIdFor, branch_id: branchId, status: "on_booking" }).returning();
        await db.insert(booking).values({ transaction_id: deal.id, hays_ref: `HAY-30000${i}`, supplier_ref: "X", travel_date: "2027-01-01", holiday_type_id: i < hotTub ? hot.id : other.id, main_tour_operator_id: hotOp });
      }
    };
    beforeEach(async () => {
      const [op] = await db.insert(tour_operator).values({ name: "Test Lodge Holidays" }).returning();
      hotOp = op.id;
      await orgTourOperatorRepository.ensureLink(orgId, hotOp, null, null);
    });

    it("no lodge found but 4 of this agency's 5 bookings with the operator are hot tub breaks: suggested and flagged", async () => {
      await seedHistory(orgId, shopA, 5, 4);
      const out = await isellImportService.preview(agentA, HAY, NOW);
      expect(out.unresolved.map((u) => u.problemCode)).toEqual(expect.arrayContaining(["HOLIDAY_TYPE_SUGGESTED", "LODGE_UNKNOWN"]));
    });

    it("fewer than 3 bookings, or under 80%, is not a suggestion", async () => {
      await seedHistory(orgId, shopA, 2, 2);
      expect((await isellImportService.preview(agentA, HAY, NOW)).unresolved.map((u) => u.problemCode)).not.toContain("HOLIDAY_TYPE_SUGGESTED");
    });

    it("another agency's bookings with the same operator do not count", async () => {
      const other = await makeOrg({ name: "Other Agency" });
      const otherShop = (await makeBranch(other.id, { name: "Other Shop" })).id;
      await seedHistory(other.id, otherShop, 5, 5);
      expect((await isellImportService.preview(agentA, HAY, NOW)).unresolved.map((u) => u.problemCode)).not.toContain("HOLIDAY_TYPE_SUGGESTED");
    });
  });
});

describe("a cruise against the real catalogue", () => {
  it("the ship's catalogue row gives the cruise line and ship names as the form's pickers list them; nothing is created", async () => {
    await db.delete(cruise_ship).where(eq(cruise_ship.name, "Test Voyager of the Seas"));
    await db.delete(cruise_line).where(eq(cruise_line.name, "Test Integration Cruise Line"));
    await ensurePackageType("Cruise Package");
    const [line] = await db.insert(cruise_line).values({ name: "Test Integration Cruise Line" }).returning();
    await db.insert(cruise_ship).values({ name: "Test Voyager of the Seas", cruise_line_id: line.id });
    giveOverview(parseOverview(fixture("overview-cruise.html")), { ...READ, departureDate: "2027-05-09" });
    const before = await tableCounts();
    const out = await isellImportService.preview(agentA, HAY, NOW);
    expect(out.form).toMatchObject({ cruiseLine: "Test Integration Cruise Line", shipName: "Test Voyager of the Seas", cruiseDate: "2027-05-11", preCruiseStay: 2, postCruiseStay: 2 });
    expect(out.form.extraAccommodations).toHaveLength(2);
    expect(await tableCounts()).toEqual(before);
  });
});
