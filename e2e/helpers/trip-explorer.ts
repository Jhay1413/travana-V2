/**
 * Helpers for the Trip Explorer specs (e2e/trip-explorer). Setup goes through the app's own deal endpoints (a signed-in agent
 * creates their own deals) plus two small direct writes the app has no screen for (an old created date, a past travel date).
 * Every assertion about the feature goes through the real screen or the real /api/v2/trip-explorer endpoints.
 *
 * The seeded deals are described once, in WORLD_PLAN, with their prices and dates. The specs work their expected counts and
 * totals out of that plan with small independent predicates (see the "expect" helpers at the bottom), so no figure is read
 * back from the screen under test, and a run on any day of the year still has the right answers.
 */
import type { LeadSource } from "../../shared/lead-source";
import type { Page } from "@playwright/test";
import { apiCreateClient, dataOf, quotePayload, signIn, type QuoteInput } from "./deals";
import { expect } from "./fixtures";
import { markLost } from "./pipeline";
import { makeSecondBranch, queryRows, seedDealsAgency, seedHomeworker, seedMember, unique, type DealsAgency } from "./seed";
import { addDays, londonToday } from "./team";

export const TE_API = "/api/v2/trip-explorer";

export type TripPerson = "ann" | "bea" | "sam" | "hana";
export type TripKindName = "enquiry" | "quote" | "booking";

/** One deal of the plan. `travelIn` is days from today (null = no travel date) except `travel`, which is a fixed yyyy-mm-dd. */
export interface DealPlan {
  key: string;
  kind: TripKindName;
  who: TripPerson;
  /** Stored status the row must carry, "<kind>:<value>". */
  status: string;
  /** Pounds. Quote/booking price, or the enquiry budget. */
  price: number;
  /** Pounds. null for an enquiry. */
  profit: number | null;
  adults: number;
  children: number;
  /** Days from today; the travel date is then today + this. */
  travelIn?: number;
  /** Fixed travel date, used when a day offset would be ambiguous. */
  travel?: string;
  destination: "Majorca" | "Tenerife" | null;
  source: LeadSource;
  /** Written straight into the created date: this many days ago. */
  createdDaysAgo?: number;
  /** Stored as a past travel date (enquiries only). */
  pastTravel?: boolean;
}

/** The whole world. Shop 1 = Ann + Bea (+ the owner and a manager). Shop 2 = Sam. Hana is a homeworker (her own branch). */
export const WORLD_PLAN: DealPlan[] = [
  { key: "ann-enq", kind: "enquiry", who: "ann", status: "enquiry:ACTIVE", price: 3000, profit: null, adults: 2, children: 0, travel: "NEXT_YEAR_JUN", destination: "Majorca", source: "PHONE_ENQUIRY" },
  { key: "ann-quote", kind: "quote", who: "ann", status: "quote:quoted", price: 4000, profit: 400, adults: 2, children: 1, travelIn: 60, destination: "Majorca", source: "FACEBOOK" },
  { key: "ann-inplay", kind: "quote", who: "ann", status: "quote:in_play", price: 6000, profit: 600, adults: 2, children: 0, travelIn: 200, destination: "Majorca", source: "SHOP" },
  { key: "ann-book", kind: "booking", who: "ann", status: "booking:BOOKED", price: 8000, profit: 800, adults: 2, children: 2, travelIn: 10, destination: "Majorca", source: "WHATSAPP" },
  { key: "ann-lost", kind: "quote", who: "ann", status: "quote:lost", price: 1000, profit: 100, adults: 1, children: 0, travelIn: 90, destination: "Majorca", source: "INSTAGRAM", createdDaysAgo: 40 },
  { key: "bea-quote", kind: "quote", who: "bea", status: "quote:quoted", price: 2000, profit: 200, adults: 2, children: 0, travelIn: 20, destination: "Majorca", source: "WHATSAPP", createdDaysAgo: 200 },
  { key: "bea-book", kind: "booking", who: "bea", status: "booking:BOOKED", price: 5500, profit: 550, adults: 4, children: 0, travelIn: 120, destination: "Majorca", source: "SHOP" },
  { key: "bea-enq", kind: "enquiry", who: "bea", status: "enquiry:ACTIVE", price: 1500, profit: null, adults: 6, children: 0, travelIn: 45, destination: "Tenerife", source: "SHOP", createdDaysAgo: 3 },
  { key: "bea-past", kind: "enquiry", who: "bea", status: "enquiry:ACTIVE", price: 900, profit: null, adults: 2, children: 0, destination: null, source: "SHOP", pastTravel: true },
  { key: "sam-quote", kind: "quote", who: "sam", status: "quote:quoted", price: 7000, profit: 700, adults: 2, children: 0, travelIn: 70, destination: "Majorca", source: "SHOP" },
  { key: "hana-quote", kind: "quote", who: "hana", status: "quote:quoted", price: 3500, profit: 350, adults: 2, children: 0, travelIn: 55, destination: "Majorca", source: "SHOP" },
];

export interface SeededDeal extends DealPlan {
  transactionId: string;
  /** enquiry id, quote id or booking id. */
  entityId: string;
  /** TripRow.id: "<kind>:<entityId>". */
  rowId: string;
  clientId: string;
  /** Full client name as the screen shows it, "Cora Alder<tag>". */
  clientName: string;
  /** The title the deal carries; unique to the run. */
  title: string;
  /** The travel date actually stored (yyyy-mm-dd), null when none. */
  travelDate: string | null;
  /** The booking reference (HAY-...) of a booking, else null. */
  reference: string | null;
}

export interface TripWorld {
  agency: DealsAgency;
  tag: string;
  people: Record<TripPerson, { id: string; email: string; name: string }>;
  managerEmail: string;
  managerId: string;
  /** A branch manager of the second shop. */
  manager2Email: string;
  smmEmail: string;
  smmId: string;
  referralEmail: string;
  referralId: string;
  today: string;
  deals: SeededDeal[];
  /** A different agency with one deal: nobody here may ever see it. */
  foreign: { adminEmail: string; clientName: string };
}

const REPLACE = { NEXT_YEAR_JUN: (year: number) => `${year + 1}-06-14` } as const;

function planTravel(plan: DealPlan, today: string): string | null {
  if (plan.travel === "NEXT_YEAR_JUN") return REPLACE.NEXT_YEAR_JUN(Number(today.slice(0, 4)));
  if (plan.travel) return plan.travel;
  // Always before the first of the current month (the calendar starts there), whatever day it is today.
  if (plan.pastTravel) return addDays(`${today.slice(0, 8)}01`, -10);
  if (plan.travelIn !== undefined) return addDays(today, plan.travelIn);
  return null;
}

let counter = 0;
const nextRef = () => `HAY-${String(7_000_000 + ((Date.now() + counter++) % 2_999_999)).padStart(7, "0")}`;

async function destinationId(name: string): Promise<string> {
  const [row] = await queryRows<{ id: string }>(`select id from destination_table where name = $1`, [name]);
  if (!row) throw new Error(`destination ${name} missing from the reference data`);
  return row.id;
}

/** Creates one deal as the person the page is signed in as, and returns what the plan promises plus the ids. */
async function seedDeal(page: Page, agency: DealsAgency, plan: DealPlan, tag: string, userId: string, today: string): Promise<SeededDeal> {
  const request = page.request;
  const travelDate = planTravel(plan, today);
  const surname = `${plan.key.replace(/[^a-z]/g, "")}${tag}`.replace(/^./, (c) => c.toUpperCase());
  const client = await apiCreateClient(request, { firstName: "Cora", surename: surname });
  const title = `TE ${plan.key} ${tag}`;
  const r = agency.ref;
  const base = {
    title,
    travel_date: travelDate ?? undefined,
    adult: plan.adults,
    child: plan.children,
  };
  let transactionId: string;
  let entityId: string;
  let reference: string | null = null;
  if (plan.kind === "enquiry") {
    const dests = plan.destination ? [await destinationId(plan.destination)] : undefined;
    const res = await request.post("/api/v2/transactions", {
      data: {
        client_id: client.id,
        user_id: userId,
        lead_source: plan.source,
        enquiry: {
          title,
          holiday_type_id: r.packageType,
          // A past date is written straight to the table below (the form refuses it), so the enquiry starts in the future.
          travel_date: plan.pastTravel ? addDays(today, 30) : travelDate,
          adults: plan.adults,
          children: plan.children,
          infants: 0,
          no_of_nights: 7,
          budget: String(plan.price),
          budget_type: "total",
          status: "ACTIVE",
          destinations: dests,
        },
      },
    });
    const data = await dataOf<{ transaction: { id: string }; enquiry: { id: string } }>(res, 201);
    transactionId = data.transaction.id;
    entityId = data.enquiry.id;
  } else {
    const input: QuoteInput = {
      ...base,
      sales_price: String(plan.price),
      package_commission: String(plan.profit ?? 0),
      quote_status: plan.status === "quote:in_play" ? "in_play" : "quoted",
      extra: {
        primaryAccommodation: { accomodation_id: r.accommodation, board_basis_id: r.boardBasis, room_type: "TE-ROOM", no_of_nights: 7, check_in_date_time: `${travelDate}T15:00:00` },
      },
    };
    const res = await request.post("/api/v2/transactions", {
      data: { client_id: client.id, user_id: userId, lead_source: plan.source, quote: quotePayload(agency, input) },
    });
    const data = await dataOf<{ transaction: { id: string }; quote: { id: string } }>(res, 201);
    transactionId = data.transaction.id;
    entityId = data.quote.id;
    if (plan.kind === "booking") {
      reference = nextRef();
      const conv = await request.post(`/api/v2/bookings/convert/${entityId}`, { data: { haysRef: reference, supplierRef: "TE 1" } });
      expect(conv.status(), await conv.text()).toBe(201);
      const [b] = await queryRows<{ id: string }>(`select id from booking_table where transaction_id = $1`, [transactionId]);
      entityId = b.id;
    }
    if (plan.status === "quote:lost") await markLost(request, transactionId);
  }
  if (plan.pastTravel && travelDate) await queryRows(`update enquiry_table set travel_date = $2 where id = $1`, [entityId, travelDate]);
  if (plan.createdDaysAgo !== undefined) {
    const table = plan.kind === "enquiry" ? "enquiry_table" : plan.kind === "quote" ? "quote_table" : "booking_table";
    await queryRows(`update ${table} set date_created = now() - ($2 || ' days')::interval where id = $1`, [entityId, String(plan.createdDaysAgo)]);
  }
  return { ...plan, transactionId, entityId, rowId: `${plan.kind}:${entityId}`, clientId: client.id, clientName: `Cora ${surname}`, title, travelDate, reference };
}

/**
 * The whole world: one agency (owner, manager, agent Ann, agent Bea, social media manager, referral agent), a second shop with
 * agent Sam and its own manager, a homeworker Hana, one deal list from WORLD_PLAN, and a different agency with its own deal.
 * Leaves `page` signed in as the owner.
 */
export async function seedTripWorld(page: Page, only?: readonly string[]): Promise<TripWorld> {
  const plans = only ? WORLD_PLAN.filter((p) => only.includes(p.key)) : WORLD_PLAN;
  const tag = unique("").toLowerCase().replace(/[^a-z0-9]/g, "").slice(-8);
  const agency = await seedDealsAgency();
  const bea = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent", firstName: "Bea", lastName: `Beta${tag}` });
  const manager = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "branch_manager", firstName: "Mia", lastName: `Manager${tag}` });
  const smm = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "social_media_manager" });
  const referral = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "referral_agent", firstName: "Rita", lastName: "Referrer" });
  const shop2 = await makeSecondBranch(agency.orgId);
  const sam = await seedMember({ orgId: agency.orgId, branchId: shop2.id, orgRole: "agent", firstName: "Sam", lastName: `Second${tag}` });
  const manager2 = await seedMember({ orgId: agency.orgId, branchId: shop2.id, orgRole: "branch_manager", firstName: "Max", lastName: `Manager${tag}` });
  const hana = await seedHomeworker(agency.orgId);

  const [annRow] = await queryRows<{ name: string }>(`select name from "user" where id = $1`, [agency.agentId]);
  const people: TripWorld["people"] = {
    ann: { id: agency.agentId, email: agency.agentEmail, name: annRow.name },
    bea: { id: bea.id, email: bea.email, name: `Bea Beta${tag}` },
    sam: { id: sam.id, email: sam.email, name: `Sam Second${tag}` },
    hana: { id: hana.id, email: hana.email, name: "Hana Homeworker" },
  };

  const today = londonToday();
  const deals: SeededDeal[] = [];
  for (const who of ["ann", "bea", "sam", "hana"] as const) {
    await signIn(page, people[who].email);
    for (const plan of plans.filter((p) => p.who === who)) deals.push(await seedDeal(page, agency, plan, tag, people[who].id, today));
  }

  const foreignAgency = await seedDealsAgency();
  await signIn(page, foreignAgency.agentEmail);
  const foreignPlan: DealPlan = { key: "foreign", kind: "quote", who: "ann", status: "quote:quoted", price: 9999, profit: 999, adults: 2, children: 0, travelIn: 40, destination: "Majorca", source: "SHOP" };
  const foreign = await seedDeal(page, foreignAgency, foreignPlan, tag, foreignAgency.agentId, today);

  await signIn(page, agency.adminEmail);
  return {
    agency,
    tag,
    people,
    managerEmail: manager.email,
    managerId: manager.id,
    manager2Email: manager2.email,
    smmEmail: smm.email,
    smmId: smm.id,
    referralEmail: referral.email,
    referralId: referral.id,
    today,
    deals,
    foreign: { adminEmail: foreignAgency.adminEmail, clientName: foreign.clientName },
  };
}

/* ------------------------------ expectations ------------------------------ */

/** Deals the person at the keyboard may see, by the rules of the old Opportunities page. */
export function visibleTo(world: TripWorld, who: "owner" | "manager" | TripPerson): SeededDeal[] {
  switch (who) {
    case "owner":
      return world.deals;
    case "manager":
    case "ann":
    case "bea":
      return world.deals.filter((d) => d.who === "ann" || d.who === "bea");
    case "sam":
      return world.deals.filter((d) => d.who === "sam");
    case "hana":
      return world.deals.filter((d) => d.who === "hana");
  }
}

export interface Sum {
  count: number;
  price: number;
  profit: number;
  guests: number;
}

export function sumOf(deals: readonly SeededDeal[]): Sum {
  return deals.reduce<Sum>(
    (s, d) => ({ count: s.count + 1, price: s.price + d.price, profit: s.profit + (d.profit ?? 0), guests: s.guests + d.adults + d.children }),
    { count: 0, price: 0, profit: 0, guests: 0 },
  );
}

/** "£1,234" as the screen writes a whole-pound amount. */
export function pounds(n: number): string {
  return `${n < 0 ? "-" : ""}£${Math.abs(Math.round(n)).toLocaleString("en-GB")}`;
}

/** The deals whose travel date falls in [today + from, today + to] (inclusive, UK days). */
export function travelsWithin(deals: readonly SeededDeal[], today: string, from: number, to: number): SeededDeal[] {
  return deals.filter((d) => d.travelDate !== null && d.travelDate >= addDays(today, from) && d.travelDate <= addDays(today, to));
}

export function travelsInNextYear(deals: readonly SeededDeal[], today: string): SeededDeal[] {
  const year = Number(today.slice(0, 4)) + 1;
  return deals.filter((d) => d.travelDate !== null && d.travelDate.startsWith(String(year)));
}

export function travelsInPast(deals: readonly SeededDeal[], today: string): SeededDeal[] {
  return deals.filter((d) => d.travelDate !== null && d.travelDate < today);
}

export function createdWithin(deals: readonly SeededDeal[], days: number): SeededDeal[] {
  return deals.filter((d) => (d.createdDaysAgo ?? 0) <= days);
}

/** The deal with this plan key. */
export function dealOf(world: TripWorld, key: string): SeededDeal {
  const deal = world.deals.find((d) => d.key === key);
  if (!deal) throw new Error(`no seeded deal ${key}`);
  return deal;
}

/* -------------------------------- the screen ------------------------------- */

/** Opens /trip-explorer for whoever the page is signed in as and waits until the first rows and the tiles have answered. */
export async function openTripExplorer(page: Page, email: string): Promise<void> {
  await signIn(page, email);
  await gotoTripExplorer(page);
}

export async function gotoTripExplorer(page: Page): Promise<void> {
  const summary = page.waitForResponse((r) => r.url().includes(`${TE_API}/summary`) && r.request().method() === "GET");
  await page.goto("/trip-explorer");
  await expect(page.getByTestId("page-trip-explorer")).toBeVisible({ timeout: 90_000 });
  expect((await summary).status()).toBe(200);
  await expect(page.getByTestId("table-trip")).toBeVisible();
}

/** The people (as the owner would see them) in the order of the rows on screen. */
export async function visibleRowIds(page: Page): Promise<string[]> {
  const ids = await page.locator('[data-testid^="row-trip-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid") ?? ""));
  return ids.map((id) => id.replace(/^row-trip-/, ""));
}

/** Waits for the table (or the empty message) to settle after a change of filter, so a count is read after the answer. */
export async function settle(page: Page): Promise<void> {
  await page.waitForResponse((r) => r.url().includes(`${TE_API}/items`) && r.request().method() === "GET", { timeout: 15_000 }).catch(() => undefined);
}

/** Opens the Filters panel when it is closed. */
export async function openFilters(page: Page): Promise<void> {
  const button = page.getByTestId("button-trip-filters");
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  await expect(page.getByTestId("chip-trip-filter-travel-any")).toBeVisible();
}

/** The whole answer of an endpoint for whoever is signed in on `page`. */
export async function apiItems(page: Page, query = ""): Promise<{ items: { id: string; kind: string; status: string; price: number | null; profit: number | null; agentName: string | null }[]; total: number }> {
  return dataOf(await page.request.get(`${TE_API}/items?pageSize=100${query}`));
}

/* ----------------------------- formatting + paging ----------------------------- */

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "9 Feb 27" from yyyy-mm-dd, the way the table writes a day. */
export function fmtDay(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${d} ${MONTH_NAMES[m - 1]} ${String(y).slice(2)}`;
}

/** "Feb 2027" from yyyy-mm. */
export function fmtMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

export interface PagingWorld {
  agency: DealsAgency;
  /** Client names, oldest first (the newest is listed first by the default sort). */
  clientNames: string[];
  transactionIds: string[];
  travel: string;
}

/**
 * An agency with `count` enquiries for one agent, all travelling on the same day, budgets £100, £200, ... Leaves the page signed
 * in as the owner. Used for paging, the "+ n more" lines of the board and the calendar, and the "selection survives paging" check.
 */
export async function seedPagingWorld(page: Page, count = 17): Promise<PagingWorld> {
  const tag = unique("").toLowerCase().replace(/[^a-z0-9]/g, "").slice(-8);
  const agency = await seedDealsAgency();
  const today = londonToday();
  const travel = addDays(today, 10);
  const clientNames: string[] = [];
  const transactionIds: string[] = [];
  await signIn(page, agency.agentEmail);
  for (let i = 1; i <= count; i += 1) {
    const surname = `Pg${String(i).padStart(2, "0")}x${tag}`;
    const client = await apiCreateClient(page.request, { firstName: "Pia", surename: surname });
    const created = await dataOf<{ transaction: { id: string } }>(
      await page.request.post("/api/v2/transactions", {
        data: {
          client_id: client.id,
          user_id: agency.agentId,
          enquiry: { title: `Paging ${i} ${tag}`, holiday_type_id: agency.ref.packageType, travel_date: travel, adults: 2, children: 0, infants: 0, no_of_nights: 7, budget: String(i * 100), budget_type: "total", status: "ACTIVE" },
        },
      }),
      201,
    );
    clientNames.push(`Pia ${surname}`);
    transactionIds.push(created.transaction.id);
  }
  await signIn(page, agency.adminEmail);
  return { agency, clientNames, transactionIds, travel };
}
