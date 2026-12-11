// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import {
  accomodation_list, booking_accomodation, destination, enquiry_destination, enquiry_table, package_type, quote_accomodation,
  quote_transfers, resorts, transaction,
} from "@shared/schema";
import { EMPTY_TRIP_FILTERS, TRIP_LIMITS, type TripFilters } from "@shared/trip-explorer/trip-explorer.contract";
import type { Scope, OrgRole } from "../../utils/scope";
import {
  truncateAll, makeOrg, makeBranch, makeUser, makeClient, makeTransaction, makeQuote, makeBooking, makeBranchMember,
} from "../../test/factories";
import { tripExplorerRepository as repo } from "./trip-explorer.repository";
import { tripExplorerService as svc } from "./trip-explorer.service";
import type { TripDateBounds, TripQuery, TripRowRaw } from "./trip-explorer.types";

type Over = Record<string, unknown>;
const CREATED = new Date("2026-11-01T10:00:00Z");
const NO_BOUNDS: TripDateBounds = { travelFrom: null, travelTo: null, createdFrom: null, createdTo: null };

const Q = (filters: Partial<TripFilters> = {}, bounds: Partial<TripDateBounds> = {}): TripQuery => ({
  filters: { ...EMPTY_TRIP_FILTERS, ...filters },
  bounds: { ...NO_BOUNDS, ...bounds },
});
const scopeOf = (role: OrgRole, userId: string | null, orgId: string, branchId: string | null, over: Partial<Scope> = {}): Scope => ({
  orgId, branchId, orgRole: role, orgRoles: [role], userId, branchType: "shop", ownsHomeworkerBranch: false, ...over,
});
const BY_CREATED = { sort: "created", dir: "desc", groupBy: "none" } as const;
const PAGE = { offset: 0, limit: 200 };
const titles = (rows: TripRowRaw[]) => rows.map((r) => r.title).sort();

let orgA: { id: string };
let orgB: { id: string };
let a1: { id: string };
let a2: { id: string };
let hwBranch: { id: string };
let bBranch: { id: string };
let admin: { id: string };
let mgr: { id: string };
let ann: { id: string };
let bob: { id: string };
let cara: { id: string };
let hw: { id: string };
let adminB: { id: string };
let holidayType: { id: string };
let spain: { id: string };
let spainAccommodation: { id: string };
const ids: Record<string, { transactionId: string; entityId: string }> = {};

const adminScope = () => scopeOf("org_admin", admin.id, orgA.id, null);
const annScope = () => scopeOf("agent", ann.id, orgA.id, a1.id);
const bobScope = () => scopeOf("agent", bob.id, orgA.id, a2.id);
const mgrScope = () => scopeOf("branch_manager", mgr.id, orgA.id, a1.id);
const hwScope = () => scopeOf("homeworker", hw.id, orgA.id, hwBranch.id, { branchType: "homeworker", ownsHomeworkerBranch: true });
const list = (scope: Scope, query: TripQuery = Q(), order: Parameters<typeof repo.findRows>[2] = BY_CREATED, page = PAGE) =>
  repo.findRows(scope, query, order, page);

async function deal(handle: string, o: { user: { id: string }; org?: { id: string }; branch: { id: string } | null; status: "on_enquiry" | "on_quote" | "on_booking"; client?: { first: string; last: string }; source?: string; test?: boolean }) {
  const orgId = (o.org ?? orgA).id;
  const client = await makeClient({ orgId, firstName: o.client?.first ?? "Client", surename: o.client?.last ?? handle });
  const t = await makeTransaction({
    user_id: o.user.id, org_id: orgId, branch_id: o.branch?.id ?? null, client_id: client.id, status: o.status,
    lead_source: (o.source ?? "SHOP") as never, is_test: o.test ?? false,
  });
  ids[handle] = { transactionId: t.id, entityId: "" };
  return t;
}

async function enquiry(handle: string, txnId: string, over: Over = {}) {
  const [row] = await db.insert(enquiry_table).values({
    transaction_id: txnId, holiday_type_id: holidayType.id, title: handle, status: "NEW_LEAD", date_created: CREATED, ...over,
  } as never).returning();
  ids[handle] = { transactionId: txnId, entityId: row!.id };
  return row!;
}

async function quote(handle: string, txnId: string, over: Over = {}) {
  const q = await makeQuote({
    transaction_id: txnId, title: handle, quote_status: "quoted", travel_date: "2027-09-01", adult: 1, sales_price: "700.00",
    date_created: CREATED, ...over,
  } as never);
  ids[handle] = { transactionId: txnId, entityId: q.id };
  return q;
}

async function booking(handle: string, txnId: string, over: Over = {}) {
  const b = await makeBooking({
    transaction_id: txnId, title: handle, booking_status: "BOOKED", travel_date: "2027-02-01", adult: 1, sales_price: "1000.00",
    hays_ref: `HAY-${handle}`, date_created: CREATED, ...over,
  } as never);
  ids[handle] = { transactionId: txnId, entityId: b.id };
  return b;
}

beforeEach(async () => {
  await truncateAll();
  for (const k of Object.keys(ids)) delete ids[k];
  orgA = await makeOrg();
  orgB = await makeOrg();
  a1 = await makeBranch(orgA.id, { name: "A1" });
  a2 = await makeBranch(orgA.id, { name: "A2" });
  bBranch = await makeBranch(orgB.id, { name: "B1" });
  const mk = (name: string, orgId: string) => makeUser({ orgId, name, firstName: name } as never);
  admin = await mk("Adam Admin", orgA.id);
  mgr = await mk("Mia Manager", orgA.id);
  ann = await mk("Ann Agent", orgA.id);
  bob = await mk("Bob Agent", orgA.id);
  cara = await mk("Cara Agent", orgA.id);
  hw = await mk("Hana Homeworker", orgA.id);
  adminB = await mk("Bea Other", orgB.id);
  hwBranch = await makeBranch(orgA.id, { name: "HW", branchType: "homeworker", ownerUserId: hw.id, profitSharePercent: "50" } as never);
  for (const [u, b, role] of [[mgr, a1, "branch_manager"], [ann, a1, "agent"], [cara, a1, "agent"], [bob, a2, "agent"], [hw, hwBranch, "homeworker"]] as const) {
    await makeBranchMember({ orgId: orgA.id, branchId: b.id, userId: u.id, orgRole: role });
  }
  [holidayType] = await db.insert(package_type).values({ name: "Package" }).returning();
  [spain] = await db.insert(destination).values({ name: "Spain" }).returning();
  const [resort] = await db.insert(resorts).values({ name: "Costa", destination_id: spain!.id }).returning();
  [spainAccommodation] = await db.insert(accomodation_list).values({ name: "Hotel Sol", resorts_id: resort!.id }).returning();

  // ---- enquiries (current stage of an on_enquiry deal) ----
  const e1 = await deal("E1 new", { user: ann, branch: a1, status: "on_enquiry", source: "FACEBOOK", client: { first: "Ann", last: "Smith" } });
  const e1row = await enquiry("E1 new", e1.id, { travel_date: "2027-03-05", adults: 2, children: 0, infants: 0, budget: "800", date_created: new Date("2026-12-10T12:00:00Z") });
  await db.insert(enquiry_destination).values({ enquiry_id: e1row.id, destination_id: spain!.id });
  const e2 = await deal("E2 lost", { user: ann, branch: a1, status: "on_enquiry" });
  await enquiry("E2 lost", e2.id, { status: "LOST" });
  const e3 = await deal("E3 converted", { user: ann, branch: a1, status: "on_enquiry" });
  await enquiry("E3 converted", e3.id, { status: "Converted" });
  const e4 = await deal("E4 deleted", { user: ann, branch: a1, status: "on_enquiry" });
  await enquiry("E4 deleted", e4.id, { deleted_at: new Date("2026-11-02T00:00:00Z") });

  // ---- quotes ----
  const q1 = await deal("Q1 spain", { user: ann, branch: a1, status: "on_quote", source: "WHATSAPP" });
  const q1q = await quote("Q1 spain", q1.id, { sales_price: "1000.00", discounts: "100.00", service_charge: "50.00", package_commission: "100.00", travel_date: "2027-06-10", adult: 2, child: 1, date_created: new Date("2026-11-20T10:00:00Z") });
  await db.insert(quote_accomodation).values({ quote_id: q1q.id, accomodation_id: spainAccommodation!.id, is_primary: true, is_included_in_package: true, commission: "30.00" });
  await db.insert(quote_transfers).values({ quote_id: q1q.id, is_included_in_package: false, cost: "40.00", commission: "5.00" });
  await quote("Q1 copy", q1.id, { isQuoteCopy: true });
  await quote("Q1 free", q1.id, { isFreeQuote: true });
  await enquiry("Q1 old enquiry", q1.id, { status: "Converted" });
  const q2 = await deal("Q2 lost", { user: ann, branch: a1, status: "on_quote" });
  await quote("Q2 lost", q2.id, { quote_status: "lost", sales_price: "500.00", travel_date: "2027-06-20", date_created: new Date("2026-11-21T10:00:00Z") });
  const q3 = await deal("Q3 bob", { user: bob, branch: a2, status: "on_quote" });
  await quote("Q3 bob", q3.id, { quote_status: "in_play", sales_price: "5000.00", package_commission: "400.00", travel_date: "2027-07-01", adult: 4, date_created: new Date("2026-11-22T10:00:00Z") });
  const q4 = await deal("Q4 bst", { user: ann, branch: a1, status: "on_quote" });
  await quote("Q4 bst", q4.id, { sales_price: "300.00", travel_date: "2027-06-30", date_created: new Date("2026-07-14T23:30:00Z") });
  const qt = await deal("QT test", { user: ann, branch: a1, status: "on_quote", test: true });
  await quote("QT test", qt.id);

  // ---- bookings ----
  const b1 = await deal("B1 booked", { user: ann, branch: a1, status: "on_booking" });
  const b1b = await booking("B1 booked", b1.id, { sales_price: "3000.00", package_commission: "200.00", travel_date: "2027-01-15", adult: 2, hays_ref: "HAY-1000001", date_created: new Date("2026-11-25T10:00:00Z") });
  await db.insert(booking_accomodation).values({ booking_id: b1b.id, accomodation_id: spainAccommodation!.id, is_primary: true, is_included_in_package: true, commission: "50.00" });
  await quote("B1 old quote", b1.id);
  const b2 = await deal("B2 lost", { user: ann, branch: a1, status: "on_booking" });
  await booking("B2 lost", b2.id, { booking_status: "LOST" });
  const b3 = await deal("B3 deleted", { user: ann, branch: a1, status: "on_booking" });
  await booking("B3 deleted", b3.id, { is_active: false });

  // ---- scope edge cases ----
  const l1 = await deal("L1 legacy ann", { user: ann, branch: null, status: "on_quote" });
  await quote("L1 legacy ann", l1.id);
  const l2 = await deal("L2 legacy bob", { user: bob, branch: null, status: "on_quote" });
  await quote("L2 legacy bob", l2.id, { adult: 5 });
  const h1 = await deal("H1 homeworker", { user: hw, branch: hwBranch, status: "on_quote" });
  await quote("H1 homeworker", h1.id, { travel_date: "2026-12-01" });
  const o1 = await deal("O1 other org", { user: adminB, org: orgB, branch: bBranch, status: "on_quote" });
  await quote("O1 other org", o1.id);
});

const ALL_A = ["B1 booked", "B2 lost", "E1 new", "E2 lost", "H1 homeworker", "L1 legacy ann", "L2 legacy bob", "Q1 spain", "Q2 lost", "Q3 bob", "Q4 bst"];

describe("trip explorer repository (integration)", () => {
  describe("scope per role (the old Opportunities rule)", () => {
    it("an org admin sees the whole organisation and nothing of another one", async () => {
      expect(titles(await list(adminScope()))).toEqual(ALL_A);
      expect(titles(await list(scopeOf("org_admin", adminB.id, orgB.id, null)))).toEqual(["O1 other org"]);
    });

    it("an agent sees their own shop plus their own legacy deals only", async () => {
      expect(titles(await list(annScope()))).toEqual(["B1 booked", "B2 lost", "E1 new", "E2 lost", "L1 legacy ann", "Q1 spain", "Q2 lost", "Q4 bst"]);
      expect(titles(await list(bobScope()))).toEqual(["L2 legacy bob", "Q3 bob"]);
    });

    it("a shop manager sees their shop, and legacy deals only when they own them", async () => {
      expect(titles(await list(mgrScope()))).toEqual(["B1 booked", "B2 lost", "E1 new", "E2 lost", "Q1 spain", "Q2 lost", "Q4 bst"]);
    });

    it("a homeworker sees only their own deals, and shop staff never see homeworker deals", async () => {
      expect(titles(await list(hwScope()))).toEqual(["H1 homeworker"]);
      expect(titles(await list(annScope()))).not.toContain("H1 homeworker");
    });

    it("an agent with no shop sees nothing (fail closed)", async () => {
      expect(await list(scopeOf("agent", ann.id, orgA.id, null))).toEqual([]);
    });
  });

  describe("one row per deal at its current stage", () => {
    it("never returns two rows for the same deal, and each shows the stage the deal is at", async () => {
      const rows = await list(adminScope());
      const txns = rows.map((r) => r.transactionId);
      expect(new Set(txns).size).toBe(txns.length);
      const byTitle = (t: string) => rows.find((r) => r.title === t)!;
      expect(byTitle("B1 booked")).toMatchObject({ kind: "booking", status: "booking:BOOKED", reference: "HAY-1000001" });
      expect(byTitle("Q1 spain").kind).toBe("quote");
    });

    it("leaves out Converted and deleted enquiries, copies, free quotes, deleted bookings and test deals; keeps LOST ones", async () => {
      const all = titles(await list(adminScope()));
      for (const hidden of ["E3 converted", "E4 deleted", "Q1 copy", "Q1 free", "Q1 old enquiry", "B1 old quote", "B3 deleted", "QT test"]) expect(all).not.toContain(hidden);
      const rows = await list(adminScope());
      expect(rows.find((r) => r.title === "E2 lost")!.status).toBe("enquiry:LOST");
      expect(rows.find((r) => r.title === "Q2 lost")!.status).toBe("quote:lost");
      expect(rows.find((r) => r.title === "B2 lost")!.status).toBe("booking:LOST");
    });

    it("computes price and profit with the Pipeline formulas", async () => {
      const rows = await list(adminScope());
      // 1000 - 100 + 50 + 40 (extra not in the package) ; profit 100 + 30 (line item) + 5 (extra's commission)
      expect(rows.find((r) => r.title === "Q1 spain")).toMatchObject({ price: 990, profit: 135, guests: 3, destination: "Spain", source: "WHATSAPP", agentId: ann.id, agentName: "Ann Agent" });
      expect(rows.find((r) => r.title === "B1 booked")).toMatchObject({ price: 3000, profit: 250, destination: "Spain" });
      // enquiry: its budget, no profit
      expect(rows.find((r) => r.title === "E1 new")).toMatchObject({ price: 800, profit: null, guests: 2, source: "FACEBOOK", clientName: "Ann Smith", destination: "Spain" });
      expect(rows.find((r) => r.title === "E2 lost")).toMatchObject({ price: null, profit: null, travelDate: null });
    });
  });

  describe("filters", () => {
    const run = async (filters: Partial<TripFilters>, bounds: Partial<TripDateBounds> = {}) => titles(await list(adminScope(), Q(filters, bounds)));

    it("kind", async () => {
      expect(await run({ kind: "enquiry" })).toEqual(["E1 new", "E2 lost"]);
      expect(await run({ kind: "booking" })).toEqual(["B1 booked", "B2 lost"]);
      expect(await run({ kind: "quote" })).toEqual(["H1 homeworker", "L1 legacy ann", "L2 legacy bob", "Q1 spain", "Q2 lost", "Q3 bob", "Q4 bst"]);
    });

    it("statuses are kind-qualified, OR within the field", async () => {
      expect(await run({ statuses: ["enquiry:LOST"] })).toEqual(["E2 lost"]);
      expect(await run({ statuses: ["quote:lost", "booking:LOST"] })).toEqual(["B2 lost", "Q2 lost"]);
      expect(await run({ statuses: ["quote:in_play"] })).toEqual(["Q3 bob"]);
    });

    it("agentIds", async () => {
      expect(await run({ agentIds: [bob.id] })).toEqual(["L2 legacy bob", "Q3 bob"]);
      expect(await run({ agentIds: [bob.id, hw.id] })).toEqual(["H1 homeworker", "L2 legacy bob", "Q3 bob"]);
    });

    it("travel window by travel date (inclusive); trips with no date never match a window", async () => {
      expect(await run({}, { travelFrom: "2027-06-01", travelTo: "2027-06-30" })).toEqual(["Q1 spain", "Q2 lost", "Q4 bst"]);
      expect(await run({}, { travelFrom: "2027-06-10", travelTo: "2027-06-10" })).toEqual(["Q1 spain"]);
      expect(await run({}, { travelTo: "2026-12-10" })).toEqual(["H1 homeworker"]);
      expect(await run({}, { travelFrom: "2027-01-01" })).not.toContain("E2 lost");
    });

    it("created window is a London day", async () => {
      expect(await run({}, { createdFrom: "2026-12-10", createdTo: "2026-12-11" })).toEqual(["E1 new"]);
      // 2026-07-14 23:30Z is 00:30 on the 15th in London (BST)
      expect(await run({}, { createdFrom: "2026-07-15", createdTo: "2026-07-15" })).toEqual(["Q4 bst"]);
      expect(await run({}, { createdFrom: "2026-07-14", createdTo: "2026-07-14" })).toEqual([]);
    });

    it("guest bands on the total guests", async () => {
      expect(await run({ guests: "3-4" })).toEqual(["Q1 spain", "Q3 bob"]);
      expect(await run({ guests: "5+" })).toEqual(["L2 legacy bob"]);
      expect(await run({ guests: "1-2" })).toEqual(["B1 booked", "B2 lost", "E1 new", "H1 homeworker", "L1 legacy ann", "Q2 lost", "Q4 bst"]);
    });

    it("destinations and sources", async () => {
      expect(await run({ destinations: ["Spain"] })).toEqual(["B1 booked", "E1 new", "Q1 spain"]);
      expect(await run({ destinations: ["Nowhere"] })).toEqual([]);
      expect(await run({ sources: ["FACEBOOK"] })).toEqual(["E1 new"]);
      expect(await run({ sources: ["FACEBOOK", "WHATSAPP"] })).toEqual(["E1 new", "Q1 spain"]);
    });

    it("price bounds are inclusive whole pounds and leave out trips with no price", async () => {
      expect(await run({ priceMin: 1000 })).toEqual(["B1 booked", "B2 lost", "Q3 bob"]);
      expect(await run({ priceMax: 500 })).toEqual(["Q2 lost", "Q4 bst"]);
      expect(await run({ priceMin: 1000, priceMax: 1000 })).toEqual(["B2 lost"]);
    });

    it("search matches client name, title, booking reference and destination; wildcards are literal", async () => {
      expect(await run({ q: "ann smi" })).toEqual(["E1 new"]);
      expect(await run({ q: "lost" })).toEqual(["B2 lost", "E2 lost", "Q2 lost"]);
      expect(await run({ q: "HAY-1000001" })).toEqual(["B1 booked"]);
      expect(await run({ q: "spain" })).toEqual(["B1 booked", "E1 new", "Q1 spain"]);
      expect(await run({ q: "%" })).toEqual([]);
      expect(await run({ q: "_" })).toEqual([]);
    });

    it("all filters combine with AND", async () => {
      expect(await run({ kind: "quote", agentIds: [ann.id], priceMin: 900 })).toEqual(["Q1 spain"]);
    });

    it("filters never widen the caller's scope", async () => {
      expect(titles(await list(bobScope(), Q({ agentIds: [ann.id] })))).toEqual([]);
    });
  });

  describe("sorting", () => {
    const sorted = async (sort: "travel" | "price" | "profit" | "margin" | "client" | "kind", dir: "asc" | "desc") =>
      (await repo.findRows(adminScope(), Q(), { sort, dir, groupBy: "none" }, PAGE)).map((r) => r.title);

    it("puts missing values last in both directions", async () => {
      expect((await sorted("travel", "asc")).at(-1)).toBe("E2 lost");
      expect((await sorted("travel", "desc")).at(-1)).toBe("E2 lost");
      expect((await sorted("price", "asc")).at(-1)).toBe("E2 lost");
      expect((await sorted("price", "desc")).at(-1)).toBe("E2 lost");
      // enquiries have no profit, so no margin: they are last either way
      const margin = await sorted("margin", "desc");
      expect(margin.slice(-2).sort()).toEqual(["E1 new", "E2 lost"]);
    });

    it("sorts by the requested key", async () => {
      expect((await sorted("price", "desc"))[0]).toBe("Q3 bob");
      expect((await sorted("travel", "asc"))[0]).toBe("H1 homeworker");
      // "Ann Smith" sorts before every "Client ..." name
      expect((await sorted("client", "asc"))[0]).toBe("E1 new");
    });

    it("breaks ties by newest first, so the order is the same every time", async () => {
      const kinds = await sorted("kind", "asc");
      const quotes = kinds.filter((t) => ["Q1 spain", "Q2 lost", "Q3 bob"].includes(t));
      expect(quotes).toEqual(["Q3 bob", "Q2 lost", "Q1 spain"]);
      expect(await sorted("kind", "asc")).toEqual(kinds);
    });

    it("pages do not overlap or skip", async () => {
      const order = { sort: "kind", dir: "asc", groupBy: "none" } as const;
      const p1 = await repo.findRows(adminScope(), Q(), order, { offset: 0, limit: 5 });
      const p2 = await repo.findRows(adminScope(), Q(), order, { offset: 5, limit: 5 });
      const p3 = await repo.findRows(adminScope(), Q(), order, { offset: 10, limit: 5 });
      expect([...p1, ...p2, ...p3].map((r) => r.id)).toEqual((await repo.findRows(adminScope(), Q(), order, PAGE)).map((r) => r.id));
      expect((await repo.totals(adminScope(), Q())).count).toBe(ALL_A.length);
    });

    it("findPage returns the whole-set total with each page, and null when the page is empty", async () => {
      const order = { sort: "kind", dir: "asc", groupBy: "none" } as const;
      const first = await repo.findPage(adminScope(), Q(), order, { offset: 0, limit: 5 });
      expect(first.rows).toHaveLength(5);
      expect(first.total).toBe(ALL_A.length);
      expect(first.rows.map((r) => r.id)).toEqual((await repo.findRows(adminScope(), Q(), order, { offset: 0, limit: 5 })).map((r) => r.id));
      const past = await repo.findPage(adminScope(), Q(), order, { offset: 1000, limit: 5 });
      expect(past).toEqual({ rows: [], total: null });
    });
  });

  describe("summary", () => {
    it("totals are over the whole filtered set", async () => {
      const s = await repo.summary(adminScope(), Q({ kind: "booking" }), "none");
      expect(s.totals).toEqual({ count: 2, price: 4000, profit: 250, guests: 3, pricedCount: 2 });
    });

    it("sections ignore kind and statuses but apply every other filter", async () => {
      const s = await repo.summary(adminScope(), Q({ kind: "booking", statuses: ["booking:LOST"], agentIds: [ann.id] }), "none");
      expect(s.sections.enquiry.count).toBe(2);
      expect(s.sections.quote.count).toBe(4); // Q1, Q2, Q4, L1
      expect(s.sections.booking.count).toBe(2);
      expect(s.totals.count).toBe(1); // only the LOST booking
      expect(s.sections.quote).toMatchObject({ price: 990 + 500 + 300 + 700, profit: 135 });
    });

    it("sections follow the other filters (a price floor changes every tile)", async () => {
      const s = await repo.summary(adminScope(), Q({ priceMin: 1000 }), "none");
      expect([s.sections.enquiry.count, s.sections.quote.count, s.sections.booking.count]).toEqual([0, 1, 2]);
    });

    it("group order is the items order, for every grouping", async () => {
      const keyOf: Record<string, (r: TripRowRaw) => string> = {
        status: (r) => r.status,
        kind: (r) => r.kind,
        agent: (r) => r.agentId ?? "",
        month: (r) => r.travelDate?.slice(0, 7) ?? "",
        destination: (r) => r.destination ?? "",
      };
      for (const [group, key] of Object.entries(keyOf)) {
        const summary = await repo.summary(adminScope(), Q(), group as never);
        const rows = await repo.findRows(adminScope(), Q(), { sort: "client", dir: "asc", groupBy: group as never }, PAGE);
        const seen: string[] = [];
        for (const r of rows) if (seen[seen.length - 1] !== key(r)) seen.push(key(r));
        expect(seen, group).toEqual(summary.groups.map((g) => g.key));
        expect(summary.groups.reduce((n, g) => n + g.count, 0), group).toBe(ALL_A.length);
      }
    });

    it("status groups follow the stored-status display order", async () => {
      const s = await repo.summary(adminScope(), Q(), "status");
      expect(s.groups.map((g) => g.key)).toEqual(["enquiry:NEW_LEAD", "enquiry:LOST", "quote:quoted", "quote:in_play", "quote:lost", "booking:BOOKED", "booking:LOST"]);
    });

    it("month groups run oldest first with 'no date' last", async () => {
      const s = await repo.summary(adminScope(), Q(), "month");
      expect(s.groups.map((g) => g.key)).toEqual(["2026-12", "2027-01", "2027-02", "2027-03", "2027-06", "2027-07", "2027-09", ""]);
    });

    it("charts: status counts, profit by agent, value by month and by destination", async () => {
      const s = await repo.summary(adminScope(), Q(), "none");
      expect(s.countByStatus.find((b) => b.key === "quote:quoted")!.value).toBe(5);
      expect(s.profitByAgent[0]).toMatchObject({ key: bob.id, value: 400 });
      expect(s.priceByTravelMonth.map((b) => b.key)).toEqual([...s.priceByTravelMonth.map((b) => b.key)].sort());
      expect(s.priceByDestination[0]).toMatchObject({ key: "Spain", value: 800 + 990 + 3000 });
      expect(s.priceByDestination.length).toBeLessThanOrEqual(TRIP_LIMITS.destinationBars);
    });
  });

  describe("destinations option", () => {
    it("lists the destinations in scope, most used first", async () => {
      expect(await repo.destinations(adminScope())).toEqual(["Spain"]);
      expect(await repo.destinations(bobScope())).toEqual([]);
    });
  });

  describe("board and calendar limits", () => {
    beforeEach(async () => {
      for (let i = 1; i <= 8; i++) {
        const t = await deal(`BQ${i}`, { user: ann, branch: a1, status: "on_quote" });
        await quote(`BQ${i}`, t.id, { quote_status: "in_play", travel_date: `2027-08-${String(i).padStart(2, "0")}`, sales_price: "100.00", date_created: new Date(`2026-10-${String(i).padStart(2, "0")}T10:00:00Z`) });
      }
    });

    it("board columns carry full totals but at most 6 items, newest first", async () => {
      const columns = await repo.board(adminScope(), Q({ kind: "quote" }), false);
      const inPlay = columns.find((c) => c.key === "quote:in_play")!;
      expect(inPlay.count).toBe(9); // 8 + Q3
      expect(inPlay.price).toBe(800 + 5000);
      expect(inPlay.items).toHaveLength(TRIP_LIMITS.boardItemsPerColumn);
      expect(inPlay.items[0]!.title).toBe("Q3 bob");
      const byKind = await repo.board(adminScope(), Q(), true);
      expect(byKind.map((c) => c.key).sort()).toEqual(["booking", "enquiry", "quote"]);
    });

    it("calendar months carry full totals but at most 4 items, earliest travel first", async () => {
      const months = await repo.calendar(adminScope(), Q(), "2026-12", "2027-12");
      const aug = months.find((m) => m.month === "2027-08")!;
      expect(aug.count).toBe(8);
      expect(aug.items).toHaveLength(TRIP_LIMITS.calendarItemsPerMonth);
      expect(aug.items.map((i) => i.travelDate)).toEqual(["2027-08-01", "2027-08-02", "2027-08-03", "2027-08-04"]);
      expect(months.every((m) => m.month >= "2026-12" && m.month < "2027-12")).toBe(true);
    });

    it("calendar leaves out trips before the first month, with no date, and applies the other filters", async () => {
      const quotes = await repo.calendar(adminScope(), Q({ kind: "quote" }), "2027-01", "2028-01");
      const quoteTitles = quotes.flatMap((m) => m.items.map((i) => i.title));
      expect(quoteTitles).not.toContain("H1 homeworker"); // travels 2026-12-01, before the first month
      expect(quoteTitles).toContain("Q1 spain");
      expect(quoteTitles).not.toContain("E1 new"); // kind filter still applies
      const everything = await repo.calendar(adminScope(), Q(), "2026-12", "2027-12");
      expect(everything.flatMap((m) => m.items.map((i) => i.title))).not.toContain("E2 lost"); // no travel date
      expect(everything.flatMap((m) => m.items.map((i) => i.title))).toContain("E1 new");
    });
  });

  describe("export", () => {
    it("a selection limits the rows, and ids outside the caller's scope never match", async () => {
      const wanted = [`quote:${ids["Q1 spain"]!.entityId}`, `quote:${ids["Q3 bob"]!.entityId}`, `quote:${ids["O1 other org"]!.entityId}`];
      const res = await svc.exportCsv(annScope(), { filters: EMPTY_TRIP_FILTERS, sort: "created", dir: "desc", columns: ["client", "title"], ids: wanted });
      const lines = res.csv.slice(1).trimEnd().split("\r\n");
      expect(lines).toHaveLength(2); // header + Q1 (Q3 is bob's shop, O1 is another organisation)
      expect(lines[1]).toContain("Q1 spain");
      expect(res.filename).toMatch(/^trip-explorer-\d{4}-\d{2}-\d{2}\.csv$/);
    });

    it("without ids, exports the filtered set in the requested order and honours the cap as the row limit", async () => {
      const res = await svc.exportCsv(adminScope(), { filters: { ...EMPTY_TRIP_FILTERS, kind: "booking" }, sort: "price", dir: "desc", columns: ["title", "price"], ids: [] });
      expect(res.csv.slice(1).trimEnd().split("\r\n")).toEqual(["Trip,Price", "HAY-1000001 · B1 booked,3000.00", "HAY-B2 lost · B2 lost,1000.00"]);
      expect(TRIP_LIMITS.exportMaxRows).toBe(5000);
      const capped = await repo.findRows(adminScope(), Q(), BY_CREATED, { offset: 0, limit: 3 });
      expect(capped).toHaveLength(3);
    });
  });

  describe("saved views", () => {
    it("are private to the user, capped at 20, and only the owner can delete", async () => {
      const annS = annScope();
      for (let i = 1; i <= TRIP_LIMITS.savedViewsMax; i++) await svc.createView(annS, { name: `My view ${i}`, filters: { ...EMPTY_TRIP_FILTERS, kind: "quote" } });
      await expect(svc.createView(annS, { name: "One too many", filters: EMPTY_TRIP_FILTERS })).rejects.toMatchObject({ statusCode: 409, code: "trip_views_limit" });

      const mine = await svc.listViews(annS);
      expect(mine).toHaveLength(20);
      expect(mine[0]).toMatchObject({ name: "My view 1", filters: { kind: "quote" } });

      const caraS = scopeOf("agent", cara.id, orgA.id, a1.id);
      expect(await svc.listViews(caraS)).toEqual([]);
      await expect(svc.deleteView(caraS, mine[0]!.id)).rejects.toMatchObject({ statusCode: 404 });
      expect(await svc.listViews(annS)).toHaveLength(20);
      // the cap is per user: cara can still save
      await svc.createView(caraS, { name: "Cara's", filters: EMPTY_TRIP_FILTERS });

      await svc.deleteView(annS, mine[0]!.id);
      expect(await svc.listViews(annS)).toHaveLength(19);
      await svc.createView(annS, { name: "Room again", filters: EMPTY_TRIP_FILTERS });
    });

    it("another organisation cannot see or remove them", async () => {
      const v = await svc.createView(annScope(), { name: "Private", filters: EMPTY_TRIP_FILTERS });
      const other = scopeOf("org_admin", adminB.id, orgB.id, null);
      expect(await svc.listViews(other)).toEqual([]);
      await expect(svc.deleteView(other, v.id)).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe("bulk reassign", () => {
    const owner = async (handle: string) => (await db.select({ u: transaction.user_id }).from(transaction).where(eq(transaction.id, ids[handle]!.transactionId)))[0]!.u;

    it("agents and homeworkers cannot", async () => {
      await expect(svc.reassign(annScope(), { transactionIds: [ids["Q1 spain"]!.transactionId], agentId: cara.id })).rejects.toMatchObject({ statusCode: 403 });
      await expect(svc.reassign(hwScope(), { transactionIds: [ids["H1 homeworker"]!.transactionId], agentId: hw.id })).rejects.toMatchObject({ statusCode: 403 });
      expect(await owner("Q1 spain")).toBe(ann.id);
    });

    it("an admin moves what they can; a deal outside their scope and an unknown id are reported, never aborting the batch", async () => {
      const res = await svc.reassign(adminScope(), {
        transactionIds: [ids["Q1 spain"]!.transactionId, ids["O1 other org"]!.transactionId, "3f6b2a40-0b1c-4c52-9a53-7a1e5a1d2c11", ids["Q2 lost"]!.transactionId],
        agentId: cara.id,
      });
      expect(res.moved).toBe(2);
      expect(res.failed.map((f) => f.transactionId).sort()).toEqual([ids["O1 other org"]!.transactionId, "3f6b2a40-0b1c-4c52-9a53-7a1e5a1d2c11"].sort());
      expect(await owner("Q1 spain")).toBe(cara.id);
      expect(await owner("Q2 lost")).toBe(cara.id);
      expect(await owner("O1 other org")).toBe(adminB.id);
    });

    it("a shop manager can move a deal inside their shop, but only to an agent in their picker", async () => {
      await expect(svc.reassign(mgrScope(), { transactionIds: [ids["Q1 spain"]!.transactionId], agentId: bob.id })).rejects.toMatchObject({ statusCode: 400 });
      const res = await svc.reassign(mgrScope(), { transactionIds: [ids["Q1 spain"]!.transactionId, ids["Q3 bob"]!.transactionId], agentId: cara.id });
      expect(res.moved).toBe(1);
      expect(res.failed).toHaveLength(1); // Q3 is in another shop
      expect(res.failed[0]!.transactionId).toBe(ids["Q3 bob"]!.transactionId);
      expect(await owner("Q1 spain")).toBe(cara.id);
      expect(await owner("Q3 bob")).toBe(bob.id);
    });
  });
});
