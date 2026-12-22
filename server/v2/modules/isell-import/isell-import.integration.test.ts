import { beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { accomodation_list, activityLog, airport, board_basis, booking, bookingPayments, clientTable, isellBookingImports, orgIsellSettings, package_type, tour_operator, transaction } from "@shared/schema";
import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import type { IsellOverview } from "@shared/isell-import/isell-overview.contract";
import type { Scope } from "../../utils/scope";
import { ensurePackageType, makeBoardBasis, makeBranch, makeBranchMember, makeClient, makeOrg, makeUser, truncateAll } from "../../test/factories";
import { fixture } from "../isell-reader/isell-reader.fixtures";
import { parseOverview } from "../isell-reader/isell-reader.overview-parser";

// DB-backed (needs the disposable test database; run with `npm run test:integration`). The iSell reader, the settings gate and the
// AI are faked: no test here talks to iSell or to an AI provider. Everything else (the transaction, the lock, the repositories, the
// receipts reconciliation) is real.

const fakes = vi.hoisted(() => ({ read: vi.fn(), requestState: vi.fn(), ai: vi.fn() }));
vi.mock("../isell-reader/isell-reader.service", () => ({ isellReaderService: { readBookingForImport: (...a: unknown[]) => fakes.read(...a) } }));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: { requestState: (...a: unknown[]) => fakes.requestState(...a) } }));
vi.mock("./isell-import.ai", () => ({ openAiElementReader: { readElement: (...a: unknown[]) => fakes.ai(...a) } }));

import { balancesRepository } from "../balances/balances.repository";
import { isellCheckService } from "../isell-check/isell-check.service";
import { orgTourOperatorRepository } from "../tour-operator/org-tour-operator.repository";
import { isellSettingsRepository } from "../isell-settings/isell-settings.repository";
import { isellImportRepository } from "./isell-import.repository";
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
let agentA2: Scope;
let agentB: Scope;
let admin: Scope;
let managerA: Scope;

async function scopeFor(userId: string, branchId: string | null, role: Scope["orgRole"]): Promise<Scope> {
  return { orgId, branchId, orgRole: role, orgRoles: [role], userId, branchType: "shop", ownsHomeworkerBranch: false };
}

async function seedCatalogue(): Promise<void> {
  await ensurePackageType("Package Holiday");
  await ensurePackageType("Hotel Only");
  await ensurePackageType("Flight Only");
  const [op] = await db.insert(tour_operator).values({ name: "Test Operator Holidays" }).returning();
  await orgTourOperatorRepository.ensureLink(orgId, op.id, null, null);
  // The shared catalogues are not emptied by truncateAll, and the import treats a name that matches more than one row as
  // unknown (it never guesses). So start each test with exactly one row for each name the fixture page uses.
  await db.delete(airport).where(sql`${airport.airport_code} IN ('LGW', 'PMI')`);
  await db.delete(accomodation_list).where(eq(accomodation_list.name, "Hotel Test Sol"));
  await db.delete(board_basis).where(eq(board_basis.type, "All Inclusive"));
  await db.insert(airport).values([
    { airport_code: "LGW", airport_name: "Test Gatwick" },
    { airport_code: "PMI", airport_name: "Test Palma" },
  ]);
  await db.insert(accomodation_list).values({ name: "Hotel Test Sol" });
  await makeBoardBasis({ type: "All Inclusive" });
}

const counts = async () => ({
  clients: Number((await db.select({ n: sql<number>`count(*)` }).from(clientTable))[0].n),
  deals: Number((await db.select({ n: sql<number>`count(*)` }).from(transaction))[0].n),
  bookings: Number((await db.select({ n: sql<number>`count(*)` }).from(booking))[0].n),
  payments: Number((await db.select({ n: sql<number>`count(*)` }).from(bookingPayments))[0].n),
});
const catalogueCounts = async () => ({
  operators: Number((await db.select({ n: sql<number>`count(*)` }).from(tour_operator))[0].n),
  airports: Number((await db.select({ n: sql<number>`count(*)` }).from(airport))[0].n),
  hotels: Number((await db.select({ n: sql<number>`count(*)` }).from(accomodation_list))[0].n),
  boards: Number((await db.select({ n: sql<number>`count(*)` }).from(board_basis))[0].n),
  types: Number((await db.select({ n: sql<number>`count(*)` }).from(package_type))[0].n),
});

function giveOverview(overview: IsellOverview = parseOverview(fixture("overview-package.html")), read: IsellBookingRead = READ): void {
  fakes.read.mockResolvedValue({ overview, read });
}

beforeEach(async () => {
  await truncateAll();
  fakes.read.mockReset();
  fakes.ai.mockReset().mockResolvedValue(null);
  fakes.requestState.mockReset().mockResolvedValue({ mode: "reader", block: null });
  const org = await makeOrg();
  orgId = org.id;
  shopA = (await makeBranch(orgId, { name: "Shop A" })).id;
  shopB = (await makeBranch(orgId, { name: "Shop B" })).id;
  const a1 = await makeUser({});
  const a2 = await makeUser({});
  const b1 = await makeUser({});
  const boss = await makeUser({});
  const mgr = await makeUser({});
  await makeBranchMember({ orgId, branchId: shopA, userId: mgr.id, orgRole: "branch_manager" });
  managerA = await scopeFor(mgr.id, shopA, "branch_manager");
  await makeBranchMember({ orgId, branchId: shopA, userId: a1.id, orgRole: "agent" });
  await makeBranchMember({ orgId, branchId: shopA, userId: a2.id, orgRole: "agent" });
  await makeBranchMember({ orgId, branchId: shopB, userId: b1.id, orgRole: "agent" });
  await makeBranchMember({ orgId, branchId: shopA, userId: boss.id, orgRole: "org_admin" });
  agentA = await scopeFor(a1.id, shopA, "agent");
  agentA2 = await scopeFor(a2.id, shopA, "agent");
  agentB = await scopeFor(b1.id, shopB, "agent");
  admin = await scopeFor(boss.id, shopA, "org_admin");
  await seedCatalogue();
  giveOverview();
});

describe("a clean booking", () => {
  it("creates one client, one deal and one BOOKED booking owned by the requester, with the receipts as payments, and writes nothing to the catalogues", async () => {
    const before = await catalogueCounts();
    const out = await isellImportService.start(agentA, HAY, NOW);
    expect(out.detail).toMatchObject({ status: "created", problems: [] });
    expect(await counts()).toEqual({ clients: 1, deals: 1, bookings: 1, payments: 1 });
    const [deal] = await db.select().from(transaction);
    expect(deal).toMatchObject({ user_id: agentA.userId, branch_id: shopA, org_id: orgId, status: "on_booking" });
    const [b] = await db.select().from(booking);
    expect(b).toMatchObject({ hays_ref: HAY, booking_status: "BOOKED", sales_price: "2400.00", package_commission: "300.00", isell_booking_id: "10000001" });
    expect(b.date_created?.toISOString()).toBe("2026-03-05T00:00:00.000Z");
    expect(await catalogueCounts()).toEqual(before);
  });

  it("running the receipts reconciliation again adds no payment (once per receipt)", async () => {
    await isellImportService.start(agentA, HAY, NOW);
    const [b] = await db.select().from(booking);
    const again = await isellCheckService.submitFromReader(orgId, null, READ, new Date(NOW.getTime() + 60_000));
    expect(again).toMatchObject({ kind: "stored", created: 0 });
    expect((await db.select().from(bookingPayments).where(eq(bookingPayments.bookingId, b.id))).length).toBe(1);
    expect((await balancesRepository.listPaymentsWithDeleted(orgId, b.id)).length).toBe(1);
  });

  it("a cancelled iSell booking writes nothing at all", async () => {
    giveOverview(parseOverview(fixture("overview-cancelled.html")), { ...READ, bookingStatus: "Cancelled" });
    const out = await isellImportService.start(agentA, HAY, NOW);
    expect(out.detail.status).toBe("failed");
    expect(await counts()).toEqual({ clients: 0, deals: 0, bookings: 0, payments: 0 });
  });
});

describe("two imports of one HAY at once", () => {
  it("create exactly one booking and one client (the second gets the first one's import back, or the duplicate answer)", async () => {
    const results = await Promise.allSettled([isellImportService.start(agentA, HAY, NOW), isellImportService.start(agentA, HAY, NOW)]);
    const created = results.filter((r) => r.status === "fulfilled" && r.value.detail.status === "created");
    expect(created.length).toBeGreaterThanOrEqual(1);
    expect(await counts()).toEqual({ clients: 1, deals: 1, bookings: 1, payments: 1 });
    // every rejection is the clean "already in Travana" / "in progress" answer, never a 500
    for (const r of results) if (r.status === "rejected") expect([409]).toContain((r.reason as { statusCode: number }).statusCode);
  });

  it("two agents racing: still one booking", async () => {
    await Promise.allSettled([isellImportService.start(agentA, HAY, NOW), isellImportService.start(agentA2, HAY, NOW)]);
    expect((await counts()).bookings).toBe(1);
    expect((await counts()).clients).toBe(1);
  });

  it("a second import after the first is the duplicate answer", async () => {
    await isellImportService.start(agentA, HAY, NOW);
    await expect(isellImportService.start(agentA, HAY, NOW)).rejects.toMatchObject({ statusCode: 409, code: "HAY_ALREADY_IN_TRAVANA" });
    expect((await counts()).bookings).toBe(1);
  });
});

describe("duplicates and tenancy", () => {
  it("shop staff can read every shop's bookings in the agency, so a booking in another shop blocks the import and gives them its id", async () => {
    await isellImportService.start(agentB, HAY, NOW);
    const err = await isellImportService.start(agentA, HAY, NOW).catch((e: unknown) => e as { statusCode: number; code?: string; details?: { bookingId?: string } });
    expect(err).toMatchObject({ statusCode: 409, code: "HAY_ALREADY_IN_TRAVANA" });
    expect(err.details?.bookingId).toBeTruthy();
  });

  it("a booking the caller cannot read (a homeworker's) blocks it too, and shows only the shop name", async () => {
    const homeBranch = await makeBranch(orgId, { name: "Home Worker Branch", branchType: "homeworker" });
    const client = await makeClient({ orgId, branchId: homeBranch.id });
    const [deal] = await db.insert(transaction).values({ client_id: client.id, user_id: agentB.userId as string, org_id: orgId, branch_id: homeBranch.id, status: "on_booking" }).returning();
    await db.insert(booking).values({ transaction_id: deal.id, hays_ref: HAY, supplier_ref: "X", travel_date: "2027-09-11", holiday_type_id: (await ensurePackageType("Package Holiday")).id });
    const err = await isellImportService.start(agentA, HAY, NOW).catch((e: unknown) => e as { statusCode: number; message: string; details?: Record<string, unknown> });
    expect(err).toMatchObject({ statusCode: 409, message: "Already in Travana (Home Worker Branch)" });
    expect(JSON.stringify(err.details)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
  });

  it("another agency's booking with the same HAY does not block this agency", async () => {
    const other = await makeOrg({ name: "Other Agency" });
    const otherClient = await makeClient({ orgId: other.id });
    const otherUser = await makeUser({});
    const [deal] = await db.insert(transaction).values({ client_id: otherClient.id, user_id: otherUser.id, org_id: other.id, status: "on_booking" }).returning();
    await db.insert(booking).values({ transaction_id: deal.id, hays_ref: HAY, supplier_ref: "X", travel_date: "2027-01-01", holiday_type_id: (await ensurePackageType("Package Holiday")).id });
    const out = await isellImportService.start(agentA, HAY, NOW);
    expect(out.detail.status).toBe("created");
  });

  it("a shop manager's scope is their own shop: a client of ANOTHER shop is never matched or changed, a new client is made", async () => {
    const other = await makeClient({ orgId, branchId: shopB, firstName: "Test", surename: "Customer", phoneNumber: "07700900001", email: "test.customer@example.test", createdBy: agentB.userId });
    const out = await isellImportService.start(managerA, HAY, NOW);
    expect(out.detail.status).toBe("created");
    expect(out.detail.clientId).not.toBe(other.id);
    const [untouched] = await db.select().from(clientTable).where(eq(clientTable.id, other.id));
    expect(untouched.phoneNumber).toBe("07700900001");
  });

  it("an existing client in the requester's scope is used and keeps its own phone and email", async () => {
    const mine = await makeClient({ orgId, branchId: shopA, firstName: "Test", surename: "Customer", phoneNumber: "07700911111", email: "test.customer@example.test", createdBy: agentA.userId });
    const out = await isellImportService.start(agentA, HAY, NOW);
    expect(out.detail.clientId).toBe(mine.id);
    const [after] = await db.select().from(clientTable).where(eq(clientTable.id, mine.id));
    expect(after.phoneNumber).toBe("07700911111");
    expect((await counts()).clients).toBe(1);
  });

  it("an import of another agency is invisible", async () => {
    const out = await isellImportService.start(agentA, HAY, NOW);
    const foreign: Scope = { ...admin, orgId: (await makeOrg({ name: "Other Agency" })).id };
    await expect(isellImportService.get(foreign, out.detail.id, NOW)).rejects.toMatchObject({ statusCode: 404 });
    await expect(isellImportService.get(agentA2, out.detail.id, NOW)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("all or nothing", () => {
  it("a failure after the client, deal and booking were written leaves NO orphan client, deal, booking or payment", async () => {
    const spy = vi.spyOn(balancesRepository, "setDueOverride").mockRejectedValueOnce(new Error("boom"));
    await expect(isellImportService.start(agentA, HAY, NOW)).rejects.toThrow("boom");
    spy.mockRestore();
    expect(await counts()).toEqual({ clients: 0, deals: 0, bookings: 0, payments: 0 });
    const [row] = await db.select().from(isellBookingImports);
    expect(row).toMatchObject({ status: "failed", problems: ["CREATE_FAILED"] });
    // and the HAY can be tried again
    const retry = await isellImportService.start(agentA, HAY, NOW);
    expect(retry.detail.status).toBe("created");
    expect(await counts()).toEqual({ clients: 1, deals: 1, bookings: 1, payments: 1 });
  });
});

describe("the check screen", () => {
  it("an operator that is not in the agency's list stops the import; nothing is written; the pick then creates it, still without touching the catalogues", async () => {
    await db.delete(tour_operator);
    const [op] = await db.insert(tour_operator).values({ name: "Another Operator" }).returning();
    await orgTourOperatorRepository.ensureLink(orgId, op.id, null, null);
    const before = await catalogueCounts();
    const first = await isellImportService.start(agentA, HAY, NOW);
    expect(first.detail.status).toBe("needs_review");
    expect(first.detail.problems.map((p) => p.code)).toEqual(["TOUR_OPERATOR_UNKNOWN"]);
    expect(await counts()).toEqual({ clients: 0, deals: 0, bookings: 0, payments: 0 });
    const [sealed] = await db.select().from(isellBookingImports);
    expect(sealed.reviewEnc).toBeTruthy();
    expect(sealed.reviewEnc).not.toContain("Customer");
    expect(sealed.reviewExpiresAt?.toISOString()).toBe(new Date(NOW.getTime() + 7 * 86_400_000).toISOString());

    // the same HAY while a check is open returns the open import
    const again = await isellImportService.start(agentA, HAY, NOW);
    expect(again.isNew).toBe(false);
    expect(again.detail.id).toBe(first.detail.id);

    const done = await isellImportService.resolve(agentA, first.detail.id, { tourOperatorId: op.id }, NOW);
    expect(done.status).toBe("created");
    expect(await counts()).toEqual({ clients: 1, deals: 1, bookings: 1, payments: 1 });
    expect(await catalogueCounts()).toEqual(before);
    const [row] = await db.select().from(isellBookingImports).where(eq(isellBookingImports.id, first.detail.id));
    expect(row.reviewEnc).toBeNull();
  });

  it("two resolves racing create once", async () => {
    await db.delete(tour_operator);
    const [op] = await db.insert(tour_operator).values({ name: "Another Operator" }).returning();
    await orgTourOperatorRepository.ensureLink(orgId, op.id, null, null);
    const first = await isellImportService.start(agentA, HAY, NOW);
    const results = await Promise.allSettled([isellImportService.resolve(agentA, first.detail.id, { tourOperatorId: op.id }, NOW), isellImportService.resolve(agentA, first.detail.id, { tourOperatorId: op.id }, NOW)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await counts()).bookings).toBe(1);
  });

  it("the daily purge clears an expired hold and the sealed data is gone", async () => {
    await db.delete(tour_operator);
    const first = await isellImportService.start(agentA, HAY, NOW);
    expect(first.detail.status).toBe("needs_review");
    const purged = await isellImportService.purgeExpired(new Date(NOW.getTime() + 8 * 86_400_000));
    expect(purged).toBe(1);
    const [row] = await db.select().from(isellBookingImports).where(and(eq(isellBookingImports.id, first.detail.id)));
    expect(row).toMatchObject({ status: "cancelled", reviewEnc: null, reviewExpiresAt: null });
  });
});

describe("only one open import per agency and HAY (the unique partial index)", () => {
  it("rejects a second open row but allows a new one after the first ended", async () => {
    const first = await db.insert(isellBookingImports).values({ orgId, haysRef: HAY, status: "needs_review" }).returning();
    await expect(db.insert(isellBookingImports).values({ orgId, haysRef: HAY, status: "reading" })).rejects.toThrow();
    await db.update(isellBookingImports).set({ status: "failed" }).where(eq(isellBookingImports.id, first[0].id));
    await db.insert(isellBookingImports).values({ orgId, haysRef: HAY, status: "reading" });
  });
});

describe("review-round rules", () => {
  it("the owner is the agent who typed the HAY, even when an admin presses create on the check screen", async () => {
    await db.delete(tour_operator);
    const [op] = await db.insert(tour_operator).values({ name: "Another Operator" }).returning();
    await orgTourOperatorRepository.ensureLink(orgId, op.id, null, null);
    const first = await isellImportService.start(agentA, HAY, NOW);
    expect(first.detail.status).toBe("needs_review");
    const done = await isellImportService.resolve(admin, first.detail.id, { tourOperatorId: op.id }, NOW);
    expect(done.status).toBe("created");
    const [deal] = await db.select().from(transaction);
    expect(deal.user_id).toBe(agentA.userId);
    expect(deal.branch_id).toBe(shopA);
    const [client] = await db.select().from(clientTable);
    expect(client.createdBy).toBe(agentA.userId);
  });

  it("a picked tour operator the agency has not linked is refused", async () => {
    await db.delete(tour_operator);
    const first = await isellImportService.start(agentA, HAY, NOW);
    const [stranger] = await db.insert(tour_operator).values({ name: "Not Linked" }).returning();
    await expect(isellImportService.resolve(agentA, first.detail.id, { tourOperatorId: stranger.id }, NOW)).rejects.toMatchObject({ statusCode: 400, message: "Tour operator not found" });
    expect((await counts()).bookings).toBe(0);
  });

  it("one existing client with the same email but another surname is suggested, not attached", async () => {
    const maybe = await makeClient({ orgId, branchId: shopA, firstName: "Pat", surename: "Smith", phoneNumber: "07700933333", email: "test.customer@example.test", createdBy: agentA.userId });
    const out = await isellImportService.start(agentA, HAY, NOW);
    expect(out.detail.status).toBe("needs_review");
    expect(out.detail.problems.map((p) => p.code)).toEqual(["CLIENT_MATCH_CHECK"]);
    expect(out.detail.review?.clientCandidates.map((c) => c.id)).toEqual([maybe.id]);
    expect((await counts()).bookings).toBe(0);
    const done = await isellImportService.resolve(agentA, out.detail.id, { clientId: maybe.id }, NOW);
    expect(done.clientId).toBe(maybe.id);
  });

  it("an email with % in it matches only itself (no wildcards)", async () => {
    await makeClient({ orgId, branchId: shopA, firstName: "Test", surename: "Customer", phoneNumber: "07700944444", email: "%@example.test", createdBy: agentA.userId });
    const out = await isellImportService.start(agentA, HAY, NOW);
    expect(out.detail.status).toBe("created");
    expect((await counts()).clients).toBe(2);
  });

  it("an expired check does not block the HAY", async () => {
    await db.insert(isellBookingImports).values({ orgId, haysRef: HAY, status: "needs_review", reviewEnc: "v1:x", reviewExpiresAt: new Date(NOW.getTime() - 1000) });
    const out = await isellImportService.start(agentA, HAY, NOW);
    expect(out.detail.status).toBe("created");
    const rows = await db.select().from(isellBookingImports);
    expect(rows.find((r) => r.reviewEnc === "v1:x")).toBeUndefined();
    expect(rows.some((r) => r.status === "cancelled")).toBe(true);
  });

  it("at most 20 imports per agency in 10 minutes", async () => {
    await db.insert(isellBookingImports).values(Array.from({ length: 20 }, (_, i) => ({ orgId, haysRef: `HAY-20000${String(i).padStart(2, "0")}`, status: "failed" as const, createdAt: new Date(NOW.getTime() - 60_000) })));
    await expect(isellImportService.start(agentA, HAY, NOW)).rejects.toMatchObject({ statusCode: 429, code: "ISELL_IMPORT_RATE_LIMITED" });
  });

  it("the HAY is matched however it was typed on the old booking (spaces and dashes ignored)", async () => {
    const client = await makeClient({ orgId, branchId: shopA });
    const [deal] = await db.insert(transaction).values({ client_id: client.id, user_id: agentA.userId as string, org_id: orgId, branch_id: shopA, status: "on_booking" }).returning();
    await db.insert(booking).values({ transaction_id: deal.id, hays_ref: "hay 1000001", supplier_ref: "X", travel_date: "2027-09-11", holiday_type_id: (await ensurePackageType("Package Holiday")).id });
    await expect(isellImportService.start(agentA, HAY, NOW)).rejects.toMatchObject({ statusCode: 409, code: "HAY_ALREADY_IN_TRAVANA" });
  });

  it("no activity row is written for an import that rolled back (activity is written after the commit)", async () => {
    const spy = vi.spyOn(balancesRepository, "setDueOverride").mockRejectedValueOnce(new Error("boom"));
    await expect(isellImportService.start(agentA, HAY, NOW)).rejects.toThrow("boom");
    spy.mockRestore();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const rows = await db.select().from(activityLog);
    expect(rows.filter((r) => r.action === "isell.import.created" || r.action === "isell.payment.recorded" || r.action === "client.create")).toEqual([]);
  });

  it("a committed import writes its activity after the commit, with no client name in the import's own label", async () => {
    await isellImportService.start(agentA, HAY, NOW);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const rows = await db.select().from(activityLog);
    const created = rows.find((r) => r.action === "isell.import.created");
    expect(created).toBeTruthy();
    expect(JSON.stringify(created)).not.toContain("Customer");
    expect(rows.some((r) => r.action === "isell.payment.recorded")).toBe(true);
  });
});

describe("re-import of a HAY whose earlier booking is no longer live", () => {
  async function earlierBooking(over: { status?: "LOST" | "BOOKED"; active?: boolean }) {
    const client = await makeClient({ orgId, branchId: shopA });
    const [deal] = await db.insert(transaction).values({ client_id: client.id, user_id: agentA.userId as string, org_id: orgId, branch_id: shopA, status: "on_booking" }).returning();
    const [old] = await db.insert(booking).values({ transaction_id: deal.id, hays_ref: HAY, supplier_ref: "X", travel_date: "2027-09-11", booking_status: over.status ?? "LOST", is_active: over.active ?? true, holiday_type_id: (await ensurePackageType("Package Holiday")).id }).returning();
    await db.insert(bookingPayments).values({ orgId, bookingId: old.id, amount: "1500.00", method: "card", paidAt: "2026-03-05", source: "isell", isellReceiptId: "20000001", createdByName: "iSell" });
    return old;
  }

  it("a LOST booking does not block, and its receipt payments move to the new booking (same row, no duplicate)", async () => {
    const old = await earlierBooking({ status: "LOST" });
    const [before] = await db.select().from(bookingPayments).where(eq(bookingPayments.bookingId, old.id));
    const out = await isellImportService.start(agentA, HAY, NOW);
    expect(out.detail.status).toBe("created");
    const all = await db.select().from(bookingPayments);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id: before.id, bookingId: out.detail.bookingId, amount: "1500.00", isellReceiptId: "20000001" });
  });

  it("a switched-off (deleted) booking is handled the same way", async () => {
    const old = await earlierBooking({ status: "BOOKED", active: false });
    const out = await isellImportService.start(agentA, HAY, NOW);
    expect(out.detail.status).toBe("created");
    const all = await db.select().from(bookingPayments);
    expect(all).toHaveLength(1);
    expect(all[0].bookingId).not.toBe(old.id);
  });

  it("a LIVE booking blocks the import and its payments are never moved", async () => {
    const old = await earlierBooking({ status: "BOOKED", active: true });
    await expect(isellImportService.start(agentA, HAY, NOW)).rejects.toMatchObject({ statusCode: 409 });
    const all = await db.select().from(bookingPayments);
    expect(all.map((p) => p.bookingId)).toEqual([old.id]);
  });
});

describe("the per-agency read lease (no advisory lock)", () => {
  async function seedSettings(): Promise<void> {
    await isellSettingsRepository.upsert(orgId, { mode: "reader" });
  }

  it("a second read waits, then gives up as busy while the first holds the lease; afterwards it can read", async () => {
    await seedSettings();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const first = isellImportRepository.withReadLock(orgId, async () => {
      await gate;
      return "first";
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const second = await isellImportRepository.withReadLock(orgId, async () => "second", 500);
    expect(second).toEqual({ acquired: false });
    release();
    expect(await first).toEqual({ acquired: true, result: "first" });
    expect(await isellImportRepository.withReadLock(orgId, async () => "third", 500)).toEqual({ acquired: true, result: "third" });
  });

  it("the lease is released when the work throws, and an expired lease can be taken over", async () => {
    await seedSettings();
    await expect(isellImportRepository.withReadLock(orgId, async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(await isellImportRepository.withReadLock(orgId, async () => "ok", 500)).toEqual({ acquired: true, result: "ok" });
    await db.update(orgIsellSettings).set({ importLeaseUntil: sql`now() - interval '1 second'` }).where(eq(orgIsellSettings.orgId, orgId));
    expect(await isellImportRepository.withReadLock(orgId, async () => "taken", 500)).toEqual({ acquired: true, result: "taken" });
  });

  it("leases are per agency", async () => {
    await seedSettings();
    const other = await makeOrg({ name: "Other" });
    await isellSettingsRepository.upsert(other.id, { mode: "reader" });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const first = isellImportRepository.withReadLock(orgId, async () => gate);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await isellImportRepository.withReadLock(other.id, async () => "other", 500)).toEqual({ acquired: true, result: "other" });
    release();
    await first;
  });
});
