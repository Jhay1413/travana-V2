import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { accomodation_list, airport, board_basis, isellOperatorAliases, org_tour_operator, tour_operator } from "@shared/schema";
import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import type { Scope } from "../../utils/scope";
import { ensurePackageType, makeBoardBasis, makeBranch, makeBranchMember, makeOrg, makeUser, truncateAll } from "../../test/factories";
import { fixture } from "../isell-reader/isell-reader.fixtures";
import { parseOverview } from "../isell-reader/isell-reader.overview-parser";

// DB-backed (needs the disposable test database; run with `npm run test:integration`). The iSell reader and the settings gate are
// faked (no test talks to iSell). Remembered iSell operators: one per agency and supplier name, never visible across agencies.

const fakes = vi.hoisted(() => ({ read: vi.fn(), requestState: vi.fn(), ai: vi.fn() }));
vi.mock("../isell-reader/isell-reader.service", () => ({ isellReaderService: { readBookingForImport: (...a: unknown[]) => fakes.read(...a) } }));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: { requestState: (...a: unknown[]) => fakes.requestState(...a) } }));
vi.mock("./isell-import.ai", () => ({ openAiElementReader: { readElement: (...a: unknown[]) => fakes.ai(...a) } }));

import { orgTourOperatorRepository } from "../tour-operator/org-tour-operator.repository";
import { resetPreviewLimit } from "./isell-import.preview-limit";
import { resetReaderGuard } from "./isell-import.reader-guard";
import { isellImportService } from "./isell-import.service";
import { isellOperatorAliasService } from "./isell-operator-alias.service";

const NOW = new Date("2026-12-21T12:00:00Z");
const HAY = "HAY-1000001";
const READ: IsellBookingRead = { haysRef: HAY, isellBookingId: "10000001", bookedOn: "2026-03-05", departureDate: "2027-09-11", bookingStatus: "Confirmed", dueDate: "2027-07-12", balanceDuePence: 120000, tradingName: "Test Travel Deals", receipts: [], refunds: [] };

let orgA: string;
let orgB: string;
let agentA: Scope;
let adminA: Scope;
let adminB: Scope;
let opLinked: string;
let opOther: string;

const scopeFor = (orgId: string, userId: string, role: Scope["orgRole"], branchId: string): Scope => ({ orgId, branchId, orgRole: role, orgRoles: [role], userId, branchType: "shop", ownsHomeworkerBranch: false });

beforeEach(async () => {
  await truncateAll();
  resetPreviewLimit();
  resetReaderGuard();
  fakes.read.mockReset().mockResolvedValue({ overview: parseOverview(fixture("overview-package.html")), read: READ });
  fakes.ai.mockReset().mockResolvedValue(null);
  fakes.requestState.mockReset().mockResolvedValue({ mode: "reader", block: null });
  orgA = (await makeOrg()).id;
  orgB = (await makeOrg({ name: "Other Agency" })).id;
  const shopA = (await makeBranch(orgA, { name: "Shop A" })).id;
  const shopB = (await makeBranch(orgB, { name: "Shop B" })).id;
  const a = await makeUser({});
  const boss = await makeUser({});
  const bossB = await makeUser({});
  await makeBranchMember({ orgId: orgA, branchId: shopA, userId: a.id, orgRole: "agent" });
  await makeBranchMember({ orgId: orgA, branchId: shopA, userId: boss.id, orgRole: "org_admin" });
  await makeBranchMember({ orgId: orgB, branchId: shopB, userId: bossB.id, orgRole: "org_admin" });
  agentA = scopeFor(orgA, a.id, "agent", shopA);
  adminA = scopeFor(orgA, boss.id, "org_admin", shopA);
  adminB = scopeFor(orgB, bossB.id, "org_admin", shopB);

  await ensurePackageType("Package Holiday");
  // The fixture's supplier does NOT equal this operator's name: only a remembered pick can match it.
  const [linked] = await db.insert(tour_operator).values({ name: "Agency Own Name Test Operator" }).returning();
  const [other] = await db.insert(tour_operator).values({ name: "Unlinked Test Operator" }).returning();
  opLinked = linked.id;
  opOther = other.id;
  await orgTourOperatorRepository.ensureLink(orgA, opLinked, null, null);
  await db.delete(airport).where(sql`${airport.airport_code} IN ('LGW', 'PMI')`);
  await db.delete(accomodation_list).where(eq(accomodation_list.name, "Hotel Test Sol"));
  await db.delete(board_basis).where(eq(board_basis.type, "All Inclusive"));
  await db.insert(airport).values([{ airport_code: "LGW", airport_name: "Test Gatwick" }, { airport_code: "PMI", airport_name: "Test Palma" }]);
  await db.insert(accomodation_list).values({ name: "Hotel Test Sol" });
  await makeBoardBasis({ type: "All Inclusive" });
});

describe("remembering and using a pick", () => {
  it("an unknown supplier is unresolved; after a pick the next preview fills the operator", async () => {
    const first = await isellImportService.preview(agentA, HAY, NOW);
    expect(first.unresolved.map((u) => u.field)).toContain("tourOperatorId");
    expect(first.isellSupplier).toEqual(expect.any(String));
    await isellOperatorAliasService.remember(agentA, { supplierText: first.isellSupplier as string, tourOperatorId: opLinked }, NOW);
    const second = await isellImportService.preview(agentA, HAY, NOW);
    expect(second.form.tourOperatorId).toBe(opLinked);
    expect(second.unresolved.map((u) => u.field)).not.toContain("tourOperatorId");
  });

  it("is unique per agency and supplier name: picking again replaces the operator, however the name is typed", async () => {
    await isellOperatorAliasService.remember(agentA, { supplierText: "Easyjet Holidays Limited", tourOperatorId: opLinked }, NOW);
    await isellOperatorAliasService.remember(agentA, { supplierText: "EASYJET  holidays ltd", tourOperatorId: opLinked }, NOW);
    expect(await db.select().from(isellOperatorAliases).where(eq(isellOperatorAliases.orgId, orgA))).toHaveLength(1);
  });

  it("refuses an operator the agency has not linked, and creates no link", async () => {
    await expect(isellOperatorAliasService.remember(agentA, { supplierText: "Jet2", tourOperatorId: opOther }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    expect(await db.select().from(isellOperatorAliases)).toHaveLength(0);
    expect(await db.select().from(org_tour_operator).where(eq(org_tour_operator.tour_operator_id, opOther))).toHaveLength(0);
  });

  it("a remembered operator that is later unlinked is ignored (the staff pick again)", async () => {
    const first = await isellImportService.preview(agentA, HAY, NOW);
    await isellOperatorAliasService.remember(agentA, { supplierText: first.isellSupplier as string, tourOperatorId: opLinked }, NOW);
    await db.delete(org_tour_operator).where(eq(org_tour_operator.tour_operator_id, opLinked));
    const again = await isellImportService.preview(agentA, HAY, NOW);
    expect(again.form.tourOperatorId).toBeUndefined();
    expect(again.unresolved.map((u) => u.field)).toContain("tourOperatorId");
  });
});

describe("agencies never see each other's memory", () => {
  it("another agency's alias is not used, listed or removable", async () => {
    await isellOperatorAliasService.remember(agentA, { supplierText: "Easyjet Holidays Limited", tourOperatorId: opLinked }, NOW);
    expect(await isellOperatorAliasService.list(adminB)).toEqual([]);
    expect(await isellOperatorAliasService.resolve(orgB, "Easyjet Holidays Limited")).toBeNull();
    const [row] = await db.select().from(isellOperatorAliases);
    await expect(isellOperatorAliasService.remove(adminB, row.id)).rejects.toMatchObject({ statusCode: 404 });
    expect(await db.select().from(isellOperatorAliases)).toHaveLength(1);
  });

  it("the owner lists and removes their own", async () => {
    await isellOperatorAliasService.remember(agentA, { supplierText: "Easyjet Holidays Limited", tourOperatorId: opLinked }, NOW);
    const listed = await isellOperatorAliasService.list(adminA);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ supplierText: "Easyjet Holidays Limited", operatorId: opLinked, operatorName: "Agency Own Name Test Operator" });
    await isellOperatorAliasService.remove(adminA, listed[0].id);
    expect(await isellOperatorAliasService.list(adminA)).toEqual([]);
  });
});
