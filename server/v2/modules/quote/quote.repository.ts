import { db } from "../../config/database";
import { notTestDealCond } from "../../utils/live-booking";
import {
  quote, quote_flights, quote_accomodation, quote_transfers, quote_car_hire,
  quote_attraction_ticket, quote_lounge_pass, quote_airport_parking,
  quote_cruise, quote_cruise_item_extra, quote_cruise_itinerary, cruise_extra_item,
  passengers, deal_images, quoteImages, quoteViewsTable, tags, quoteTags,
  accommodation_images, lodge_images,
  package_type, tour_operator, airport, accomodation_list, board_basis,
  transaction, booking, organization, resorts, destination, country, room_type,
  lodges,
  park,
  travel_deal,
  community_posts,
  clientTable,
  auditLog,
  user as userTable,
} from "@shared/schema";
import type { OnlySocialsTarget, QuoteCruise } from "@shared/schema";
import type {
  Quote, InsertQuote, QuoteFlight, InsertQuoteFlight, QuoteAccomodation, InsertQuoteAccomodation,
  InsertQuoteTransfer, InsertQuoteCarHire, InsertQuoteAttractionTicket,
  InsertQuoteLoungePass, InsertQuoteAirportParking, InsertPassenger,
} from "@shared/schema";
import { eq, asc, desc, sql, and, or, inArray, isNotNull, isNull, gte, lte, ilike, ne, exists, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { communitySourceWarningSql, type CommunitySourceWarning } from "../../utils/community-source-warning";
import { lostAtPatch } from "../../utils/lost-at";
import { buildTransactionScopeConds, buildTransactionRecordScopeConds, buildTransactionWriteScopeConds, type ScopeOrTrusted } from "../../utils/scope-conditions";
import type { QuoteEmbeddingDetails } from "./quote-embedding";
import { COMMUNITY_REGION_KEYS, type CommunityRegion } from "@shared/community/community-region";
import {
  boardDestinationExpr,
  boardDestinationKeyExpr,
  boardDestsCond,
  boardTypeCond,
  boardTypesCond,
  groupCountryIdsByRegion,
  type CountryIdsByRegion,
} from "./quote-board.sql";
import { portalDealActiveWhere } from "../portal/portal.repository";
import { fetchServiceCommissionMaps } from "../transaction/service-commission.repository";
import { fetchExtrasTotalMaps } from "../transaction/extras-total.repository";
import { PORTAL_ACTIVE_WINDOW_DAYS, type QuoteChildKind, type PortalStatus, type SocialStatus, type SocialStatusCounts, type FreeQuoteBoardCounts, type FreeQuoteBoardFilters, type FreeQuoteBoardQuery } from "./quote.types";

function toDateOrNull(value: unknown): Date | null {
  if (value == null) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function convertFlightDates(data: Record<string, unknown>): Record<string, unknown> {
  const result = { ...data };
  if ('departure_date_time' in result) result.departure_date_time = toDateOrNull(result.departure_date_time);
  if ('arrival_date_time' in result) result.arrival_date_time = toDateOrNull(result.arrival_date_time);
  return result;
}

function convertAccommodationDates(data: Record<string, unknown>): Record<string, unknown> {
  const result = { ...data };
  if ('check_in_date_time' in result) result.check_in_date_time = toDateOrNull(result.check_in_date_time);
  return result;
}



// Derived social status (never stored) - see SocialStatus in quote.types.ts.
// Shared by the list filter and the status counts so both always agree.
const dealExists = (extra?: SQL): SQL =>
  sql`EXISTS (SELECT 1 FROM ${travel_deal} WHERE ${travel_deal.quote_id} = ${quote.id}${extra ? sql` AND ${extra}` : sql``})`;

function buildSocialStatusCondition(status: SocialStatus): SQL {
  switch (status) {
    case "not_generated":
      return sql`NOT ${dealExists()}`;
    case "draft":
      return dealExists(sql`${travel_deal.onlySocialsId} IS NULL`);
    case "scheduled":
      return dealExists(sql`(${travel_deal.onlySocialsId} IS NOT NULL AND ${travel_deal.postSchedule} >= now())`);
    case "posted":
      return dealExists(sql`(${travel_deal.onlySocialsId} IS NOT NULL AND (${travel_deal.postSchedule} < now() OR ${travel_deal.postSchedule} IS NULL))`);
  }
}

function buildFreeQuoteSearchCondition(search: string): SQL | undefined {
  const searchPattern = search.trim() ? `%${search.trim().toLowerCase()}%` : null;
  return searchPattern
    ? or(
        sql`LOWER(${quote.title}) LIKE ${searchPattern}`,
        sql`EXISTS (SELECT 1 FROM ${tour_operator} WHERE ${tour_operator.id} = ${quote.main_tour_operator_id} AND LOWER(${tour_operator.name}) LIKE ${searchPattern})`,
        sql`EXISTS (SELECT 1 FROM ${quote_accomodation} JOIN ${accomodation_list} ON ${quote_accomodation.accomodation_id} = ${accomodation_list.id} WHERE ${quote_accomodation.quote_id} = ${quote.id} AND LOWER(${accomodation_list.name}) LIKE ${searchPattern})`,
        sql`EXISTS (SELECT 1 FROM ${quote_accomodation} JOIN ${accomodation_list} ON ${quote_accomodation.accomodation_id} = ${accomodation_list.id} JOIN ${resorts} ON ${accomodation_list.resorts_id} = ${resorts.id} JOIN ${destination} ON ${resorts.destination_id} = ${destination.id} WHERE ${quote_accomodation.quote_id} = ${quote.id} AND LOWER(${destination.name}) LIKE ${searchPattern})`,
        sql`EXISTS (SELECT 1 FROM ${quote_accomodation} JOIN ${accomodation_list} ON ${quote_accomodation.accomodation_id} = ${accomodation_list.id} JOIN ${resorts} ON ${accomodation_list.resorts_id} = ${resorts.id} JOIN ${destination} ON ${resorts.destination_id} = ${destination.id} JOIN ${country} ON ${destination.country_id} = ${country.id} WHERE ${quote_accomodation.quote_id} = ${quote.id} AND LOWER(${country.country_name}) LIKE ${searchPattern})`,
        sql`EXISTS (SELECT 1 FROM ${quote_flights} JOIN ${airport} ON ${quote_flights.departing_airport_id} = ${airport.id} WHERE ${quote_flights.quote_id} = ${quote.id} AND LOWER(${airport.airport_name}) LIKE ${searchPattern})`
      )
    : undefined;
}

// Tag filter: OR semantics - a quote matches if it carries ANY of the requested
// tag names. EXISTS (not a join) so it never multiplies rows.
function buildFreeQuoteTagCondition(tagNames: string[]): SQL | undefined {
  if (tagNames.length === 0) return undefined;
  return exists(
    db
      .select({ one: sql`1` })
      .from(quoteTags)
      .innerJoin(tags, eq(quoteTags.tagId, tags.id))
      .where(and(eq(quoteTags.quoteId, quote.id), inArray(tags.name, tagNames)))
  );
}

interface FreeQuoteListFilters {
  search: string;
  tags: string[];
  scope: ScopeOrTrusted;
  unscheduledOnly?: boolean;
  showOnPortal?: boolean;
  portalStatus?: PortalStatus;
  featured?: boolean;
}

// THE conditions of the free-quote list, apart from social status, holiday type, destination and the scheduled date range
// (each a facet dimension or a join). Shared by the list, the status counts and the board facets so they never disagree.
// Callers must join `transaction`.
function buildFreeQuoteListConditions(f: FreeQuoteListFilters): SQL[] {
  const searchCondition = buildFreeQuoteSearchCondition(f.search);
  // Tag filter: OR semantics - a quote matches if it carries ANY of the requested tag names. EXISTS (rather than a join)
  // so it never multiplies rows and corrupts the pagination/count.
  const tagCondition = buildFreeQuoteTagCondition(f.tags);
  return [
    eq(quote.isFreeQuote, true),
    eq(quote.is_active, true),
    notTestDealCond(),
    eq(quote.not_for_social, false),
    ...buildTransactionScopeConds(f.scope),
    ...(searchCondition ? [searchCondition] : []),
    ...(f.unscheduledOnly
      ? [sql`NOT EXISTS (SELECT 1 FROM ${travel_deal} WHERE ${travel_deal.quote_id} = ${quote.id} AND ${travel_deal.onlySocialsId} IS NOT NULL)`]
      : []),
    ...(f.showOnPortal ? [eq(quote.show_on_portal, true)] : []),
    // Portal age bucket. A post is "active" for PORTAL_ACTIVE_WINDOW_DAYS from
    // portal_added_at (stamped by setPortalVisibility) and "expired" after that.
    // An unstamped row counts as expired — it can't be inside the window, which
    // matches how the portal's own recency query treats a NULL portal_added_at.
    // Only meaningful alongside showOnPortal, so it's ignored otherwise.
    // Parenthesised explicitly: drizzle's and() concatenates raw sql`` fragments
    // without wrapping them, so a bare OR here would bind looser than the AND.
    ...(f.showOnPortal && f.portalStatus === "active"
      ? [sql`(${quote.portal_added_at} IS NOT NULL AND ${quote.portal_added_at} >= now() - make_interval(days => ${PORTAL_ACTIVE_WINDOW_DAYS}))`]
      : []),
    ...(f.showOnPortal && f.portalStatus === "expired"
      ? [sql`(${quote.portal_added_at} IS NULL OR ${quote.portal_added_at} < now() - make_interval(days => ${PORTAL_ACTIVE_WINDOW_DAYS}))`]
      : []),
    ...(f.featured ? [eq(quote.is_featured, true)] : []),
    ...(tagCondition ? [tagCondition] : []),
  ];
}

/** The date range of the scheduled view: client-supplied UTC bounds, else the server-computed range. */
function resolveScheduleRange(scheduleFilter: string, rangeStart: string, rangeEnd: string): { start: Date; end: Date } | null {
  const clientRange = rangeStart && rangeEnd ? { start: new Date(rangeStart), end: new Date(rangeEnd) } : null;
  return clientRange ?? getScheduleDateRange(scheduleFilter);
}

/** The deal a quote needs in the scheduled view (correlated on the outer quote). */
function scheduledDealConds(range: { start: Date; end: Date } | null): SQL[] {
  return [
    eq(travel_deal.quote_id, quote.id),
    isNotNull(travel_deal.onlySocialsId),
    ...(range ? [gte(travel_deal.postSchedule, range.start), lte(travel_deal.postSchedule, range.end)] : []),
  ];
}

/** The (small) country table grouped by the board's regions. */
async function loadCountryIdsByRegion(): Promise<CountryIdsByRegion> {
  const rows = await db.select({ id: country.id, name: country.country_name }).from(country);
  return groupCountryIdsByRegion(rows);
}

/** Cruises and Lodges need no country lookup; every other tile does. */
const needsCountries = (types: readonly CommunityRegion[]): boolean => types.some((t) => t !== "cruise" && t !== "lodge");

const QUOTE_CHILD_TABLES = {
  flight: quote_flights,
  accommodation: quote_accomodation,
  transfer: quote_transfers,
  passenger: passengers,
} as const;

const departAirport = alias(airport, "depart_airport");
const arriveAirport = alias(airport, "arrive_airport");
const flightTourOp = alias(tour_operator, "flight_tour_op");
const accomTourOp = alias(tour_operator, "accom_tour_op");
const transferTourOp = alias(tour_operator, "transfer_tour_op");
const carHireTourOp = alias(tour_operator, "car_hire_tour_op");
const attractionTourOp = alias(tour_operator, "attraction_tour_op");
const loungeTourOp = alias(tour_operator, "lounge_tour_op");
const loungeAirport = alias(airport, "lounge_airport");
const parkingTourOp = alias(tour_operator, "parking_tour_op");
const parkingAirport = alias(airport, "parking_airport");
const cruiseTourOp = alias(tour_operator, "cruise_tour_op");

function getScheduleDateRange(filter: string): { start: Date; end: Date } | null {
  const today = new Date();
  if (filter === "this-week") {
    const day = today.getDay();
    const daysToMonday = day === 0 ? -6 : 1 - day;
    const start = new Date(today);
    start.setDate(today.getDate() + daysToMonday);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    return { start, end };
  }
  if (filter === "next-week") {
    const day = today.getDay();
    const daysToMonday = day === 0 ? -6 : 1 - day;
    const start = new Date(today);
    start.setDate(today.getDate() + daysToMonday + 7);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    return { start, end };
  }
  if (filter === "next-month") {
    const start = new Date(today.getFullYear(), today.getMonth() + 1, 1, 0, 0, 0, 0);
    const end = new Date(today.getFullYear(), today.getMonth() + 2, 0, 23, 59, 59, 999);
    return { start, end };
  }
  return null;
}

/** THE definition of "a free quote whose details may be embedded for AI
 *  retrieval": client-less (isFreeQuote), live, not on a test transaction, not
 *  withheld from social, and org-scoped (ai_embeddings rows must be).
 *
 *  Shared deliberately by BOTH writers of the quote vector store — the backfill
 *  projection below and the per-quote runtime check — so they cannot drift.
 *  They had: the backfill applied all six conditions, the runtime sync applied
 *  only isFreeQuote, so the live store accumulated rows a rebuild would never
 *  reproduce. Callers must join `transaction` for the two conditions on it. */
function embeddableFreeQuoteConditions() {
  return [
    eq(quote.isFreeQuote, true),
    eq(quote.is_active, true),
    isNull(quote.deleted_at),
    notTestDealCond(),
    eq(quote.not_for_social, false),
    isNotNull(transaction.org_id),
  ];
}

/**
 * One free-quote card row as the Social Posts board gets it: the quote's columns plus the joined names, first flight,
 * primary hotel, first image, schedule fields and the community-copy fields (community_post_id, communitySourceWarning).
 */
export interface FreeQuoteCardRow extends Quote {
  holiday_type_name: string | null;
  main_tour_operator_name: string | null;
  client_id: string | null;
  country_id: string | null;
  country_name: string | null;
  destination_id: string | null;
  destination_name: string | null;
  departing_airport_name: string | null;
  dealId: string | null;
  onlySocialsId: string | null;
  onlySocialsTargets: OnlySocialsTarget[] | null;
  postSchedule: string | null;
  community_post_id: string | null;
  communitySourceWarning: CommunitySourceWarning | null;
  lodge_name: string | null;
  park_name: string | null;
  park_location: string | null;
  lodge_code: string | null;
  cruises: QuoteCruise[];
  tags: string[];
  flights: Array<{
    id: string;
    flight_number: string | null;
    flight_type: string | null;
    leg_order: number | null;
    departure_date_time: Date | null;
    arrival_date_time: Date | null;
    departing_airport_name: string | null;
    arrival_airport_name: string | null;
  }>;
  accommodations: Array<{
    id: string;
    accomodation_name: string | null;
    board_basis_name: string | null;
    room_type: string | null;
    check_in_date_time: Date | null;
  }>;
  images: Array<{ id: string; image_url: string | null; isPrimary: boolean | null }>;
}

export type MoveQuoteResult =
  | { ok: true; transactionId: string; fromTransactionId: string }
  | {
      ok: false;
      code: "QUOTE_MOVED" | "DEAL_BOOKING_CHANGED" | "QUOTE_ALREADY_CONVERTED";
      existingBooking?: { id: string; haysRef: string | null; supplierRef: string | null; status: string | null; isActive: boolean };
    };

export const newQuoteRepository = {
  async findById(id: string): Promise<Quote | undefined> {
    const [result] = await db.select().from(quote).where(and(eq(quote.id, id), isNull(quote.deleted_at))).limit(1);
    return result;
  },

  /** Scope-aware existence check: does quote `id` fall within the caller's scope? */
  async quoteInScope(id: string, scope: ScopeOrTrusted): Promise<boolean> {
    const [row] = await db
      .select({ id: quote.id })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      // Free (social) quotes with no shop recorded stay reachable, as they were before the legacy-deal rule.
      .where(and(eq(quote.id, id), ...buildTransactionRecordScopeConds(scope, { alsoReadable: sql`${quote.isFreeQuote} = true` })))
      .limit(1);
    return !!row;
  },

  /** Scope-aware existence check: does transaction `transactionId` fall within the caller's scope? */
  async transactionInScope(transactionId: string, scope: ScopeOrTrusted): Promise<boolean> {
    const [row] = await db
      .select({ id: transaction.id })
      .from(transaction)
      .where(and(eq(transaction.id, transactionId), ...buildTransactionRecordScopeConds(scope)))
      .limit(1);
    return !!row;
  },

  /**
   * Whether quote `id` is a free (social) quote, looked up only inside organisation `orgId` when one
   * is given: null for a missing quote AND for another organisation's, so callers cannot tell them apart.
   */
  async isFreeQuoteInOrg(id: string, orgId: string | null): Promise<boolean | null> {
    const [row] = await db
      .select({ isFree: quote.isFreeQuote })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(and(eq(quote.id, id), isNull(quote.deleted_at), ...(orgId ? [eq(transaction.org_id, orgId)] : [])))
      .limit(1);
    return row ? row.isFree === true : null;
  },

  /** Write scope (shop-pinned for agents and branch managers): may the caller change quote `id`? */
  async quoteInScopeForWrite(id: string, scope: ScopeOrTrusted): Promise<boolean> {
    const [row] = await db
      .select({ id: quote.id })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(and(eq(quote.id, id), ...buildTransactionWriteScopeConds(scope)))
      .limit(1);
    return !!row;
  },

  /** Write scope: may the caller add a quote to / change deal `transactionId`? */
  async transactionInScopeForWrite(transactionId: string, scope: ScopeOrTrusted): Promise<boolean> {
    const [row] = await db
      .select({ id: transaction.id })
      .from(transaction)
      .where(and(eq(transaction.id, transactionId), ...buildTransactionWriteScopeConds(scope)))
      .limit(1);
    return !!row;
  },

  /** Every tour-operator id stored on a quote (main operator plus each line item), de-duplicated. */
  async findTourOperatorIds(quoteId: string): Promise<string[]> {
    const result = await db.execute(sql`
      SELECT ${quote.main_tour_operator_id} AS id FROM ${quote} WHERE ${quote.id} = ${quoteId}
      UNION SELECT ${quote_flights.tour_operator_id} FROM ${quote_flights} WHERE ${quote_flights.quote_id} = ${quoteId}
      UNION SELECT ${quote_accomodation.tour_operator_id} FROM ${quote_accomodation} WHERE ${quote_accomodation.quote_id} = ${quoteId}
      UNION SELECT ${quote_transfers.tour_operator_id} FROM ${quote_transfers} WHERE ${quote_transfers.quote_id} = ${quoteId}
      UNION SELECT ${quote_car_hire.tour_operator_id} FROM ${quote_car_hire} WHERE ${quote_car_hire.quote_id} = ${quoteId}
      UNION SELECT ${quote_attraction_ticket.tour_operator_id} FROM ${quote_attraction_ticket} WHERE ${quote_attraction_ticket.quote_id} = ${quoteId}
      UNION SELECT ${quote_lounge_pass.tour_operator_id} FROM ${quote_lounge_pass} WHERE ${quote_lounge_pass.quote_id} = ${quoteId}
      UNION SELECT ${quote_airport_parking.tour_operator_id} FROM ${quote_airport_parking} WHERE ${quote_airport_parking.quote_id} = ${quoteId}
      UNION SELECT ${quote_cruise.tour_operator_id} FROM ${quote_cruise} WHERE ${quote_cruise.quote_id} = ${quoteId}
    `);
    return (result.rows as Array<{ id: string | null }>).map((r) => r.id).filter((id): id is string => !!id);
  },

  /** The operator currently stored on one flight line (null when none). */
  async findFlightTourOperatorId(flightId: string): Promise<string | null> {
    const [row] = await db.select({ id: quote_flights.tour_operator_id }).from(quote_flights).where(eq(quote_flights.id, flightId)).limit(1);
    return row?.id ?? null;
  },

  /** The operator currently stored on one accommodation line (null when none). */
  async findAccommodationTourOperatorId(accommodationId: string): Promise<string | null> {
    const [row] = await db.select({ id: quote_accomodation.tour_operator_id }).from(quote_accomodation).where(eq(quote_accomodation.id, accommodationId)).limit(1);
    return row?.id ?? null;
  },

  /** The quote a child row (flight / accommodation / transfer / passenger) belongs to, or null when the row does not exist. */
  async findChildQuoteId(kind: QuoteChildKind, childId: string): Promise<string | null> {
    const table = QUOTE_CHILD_TABLES[kind];
    const [row] = await db.select({ quoteId: table.quote_id }).from(table).where(eq(table.id, childId)).limit(1);
    return row?.quoteId ?? null;
  },

  async findByTransactionId(transactionId: string, scope: ScopeOrTrusted): Promise<Quote[]> {
    const rows = await db
      .select({ quote })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(and(eq(quote.transaction_id, transactionId), isNull(quote.deleted_at), ...buildTransactionRecordScopeConds(scope)))
      .orderBy(desc(quote.date_created));
    return rows.map((r) => r.quote);
  },

  /** Return non-deleted sibling quotes on the same transaction that are still lost,
   *  excluding the quote identified by excludeQuoteId. Used to decide whether the
   *  transaction itself can be reactivated when a quote moves off lost status. */
  async findLostSiblings(transactionId: string, excludeQuoteId: string): Promise<Quote[]> {
    const rows = await db
      .select()
      .from(quote)
      .where(
        and(
          eq(quote.transaction_id, transactionId),
          ne(quote.id, excludeQuoteId),
          isNull(quote.deleted_at),
          eq(quote.quote_status, 'lost'),
          // Only main quotes decide whether the deal is lost. A lost copy (e.g. a main demoted when a
          // newer quote took over) must not keep a revived deal inactive.
          sql`${quote.isQuoteCopy} IS NOT TRUE`,
        ),
      );
    return rows;
  },

  /** Return non-deleted sibling quotes on the same transaction that are NOT lost/archived
   *  and NOT deleted, excluding the quote identified by excludeQuoteId. Used to enforce
   *  the primary-lost guard (must reassign primary before marking it lost when siblings exist). */
  async countActiveSiblings(transactionId: string, excludeQuoteId: string): Promise<number> {
    const rows = await db
      .select({ id: quote.id })
      .from(quote)
      .where(
        and(
          eq(quote.transaction_id, transactionId),
          ne(quote.id, excludeQuoteId),
          isNull(quote.deleted_at),
          sql`${quote.quote_status} NOT IN ('lost', 'archived')`,
        ),
      );
    return rows.length;
  },

  /** Find the current primary quote for a transaction, excluding a specific quoteId. "Primary" is
   *  isQuoteCopy IS NOT TRUE, so a legacy NULL row counts as main (a superset of the `= FALSE` the
   *  pipeline columns use). If a legacy deal has several mains, a live one (not lost/archived) is
   *  returned first, then the oldest, so the result is deterministic. */
  async findCurrentPrimary(transactionId: string, excludeQuoteId?: string): Promise<Quote | undefined> {
    const conditions = [
      eq(quote.transaction_id, transactionId),
      sql`${quote.isQuoteCopy} IS NOT TRUE`,
      isNull(quote.deleted_at),
    ];
    if (excludeQuoteId) conditions.push(ne(quote.id, excludeQuoteId));
    const [row] = await db
      .select()
      .from(quote)
      .where(and(...conditions))
      .orderBy(sql`CASE WHEN ${quote.quote_status} IN ('lost', 'archived') THEN 1 ELSE 0 END`, asc(quote.date_created), asc(quote.id))
      .limit(1);
    return row;
  },

  /** Atomically flip primary: set chosenQuoteId to isQuoteCopy=false and oldPrimaryId to isQuoteCopy=true.
   *  When chosenExpiry is provided, the newly promoted primary's date_expiry is refreshed in the same txn. */
  async flipPrimary(chosenQuoteId: string, oldPrimaryId: string, chosenExpiry?: Date): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.update(quote).set({ isQuoteCopy: true }).where(eq(quote.id, oldPrimaryId));
      await tx
        .update(quote)
        .set({ isQuoteCopy: false, ...(chosenExpiry ? { date_expiry: chosenExpiry } : {}) })
        .where(eq(quote.id, chosenQuoteId));
    });
  },

  /** Inserts a new quote that takes over from a lost/archived main, all in one DB transaction.
   *  The new row is inserted as a copy; the dead main is then demoted only if it is STILL a dead main
   *  (isQuoteCopy not true and status lost/archived) - a concurrent request that got there first leaves
   *  0 rows changed. Only when the demotion won is the new quote promoted to main and, when
   *  `reactivateTransactionId` is given, the deal set active again (only if currently inactive).
   *  Otherwise the new quote simply stays a copy. A failure anywhere rolls the insert back too. */
  async createReplacingDeadPrimary(
    data: InsertQuote,
    deadQuoteId: string,
    reactivateTransactionId?: string,
  ): Promise<{ quote: Quote; promoted: boolean }> {
    return db.transaction(async (tx) => {
      const [inserted] = await tx.insert(quote).values({ ...data, isQuoteCopy: true }).returning();
      const demoted = await tx
        .update(quote)
        .set({ isQuoteCopy: true })
        .where(and(
          eq(quote.id, deadQuoteId),
          sql`${quote.isQuoteCopy} IS NOT TRUE`,
          sql`${quote.quote_status} IN ('lost', 'archived')`,
        ))
        .returning({ id: quote.id });
      if (demoted.length === 0) return { quote: inserted, promoted: false };

      const [promotedQuote] = await tx.update(quote).set({ isQuoteCopy: false }).where(eq(quote.id, inserted.id)).returning();
      if (reactivateTransactionId) {
        await tx
          .update(transaction)
          .set({ is_active: true })
          .where(and(eq(transaction.id, reactivateTransactionId), eq(transaction.is_active, false)));
      }
      return { quote: promotedQuote, promoted: true };
    });
  },

  /**
   * Moves a quote onto a NEW deal, in one database transaction: a new transaction is created for the same
   * client / agent / branch / org (and lead source, priority, test flag), the quote is re-pointed at it as its
   * MAIN quote (isQuoteCopy false, so the new deal has a valid main), and an audit row is written. The
   * quote's child rows (flights, accommodation, extras, passengers, images, tags, views) follow the quote id
   * and need no change. The original deal, its booking, enquiry, referral, tasks, notes and tickets are not
   * touched. Returns the new and the old transaction ids.
   */
  async moveQuoteToNewDeal(
    quoteId: string,
    input: { fromTransactionId: string; userId: string | null; name: string | null },
  ): Promise<MoveQuoteResult> {
    // Joins the caller's database transaction when there is one (see withDbTransaction); otherwise opens its own.
    return db.transaction(async (tx) => {
      // The quote row is locked: nobody can move, convert or delete it until this transaction ends.
      const [q] = await tx.select().from(quote).where(eq(quote.id, quoteId)).for("update");
      if (!q || q.transaction_id !== input.fromTransactionId) return { ok: false, code: "QUOTE_MOVED" };

      const [source] = await tx.select().from(transaction).where(eq(transaction.id, q.transaction_id)).limit(1);
      if (!source) return { ok: false, code: "QUOTE_MOVED" };

      // The deal must still have a booking, and not this quote's own: otherwise there is nothing to separate from.
      const [existing] = await tx.select().from(booking).where(eq(booking.transaction_id, source.id)).limit(1);
      if (!existing) return { ok: false, code: "DEAL_BOOKING_CHANGED" };
      if (existing.quote_id === quoteId) {
        return {
          ok: false,
          code: "QUOTE_ALREADY_CONVERTED",
          existingBooking: {
            id: existing.id, haysRef: existing.hays_ref, supplierRef: existing.supplier_ref,
            status: existing.booking_status ?? null, isActive: existing.is_active !== false,
          },
        };
      }

      const [created] = await tx
        .insert(transaction)
        .values({
          status: "on_quote",
          is_active: true,
          is_test: source.is_test,
          client_id: source.client_id,
          lead_source: source.lead_source,
          user_id: source.user_id,
          org_id: source.org_id,
          branch_id: source.branch_id,
          priority: source.priority,
        })
        .returning({ id: transaction.id });

      await tx.update(quote).set({ transaction_id: created.id, isQuoteCopy: false }).where(eq(quote.id, quoteId));

      await tx.insert(auditLog).values({
        action: "quote.move_to_new_deal",
        entityType: "quote",
        entityId: quoteId,
        entityTitle: q.title ?? null,
        entityData: {
          fromTransactionId: source.id,
          toTransactionId: created.id,
          wasQuoteCopy: q.isQuoteCopy === true,
          reason: "converted while the original deal already had a booking",
        },
        performedBy: input.userId ?? "system",
        performedByName: input.name,
        clientId: source.client_id ?? null,
      });

      return { ok: true, transactionId: created.id, fromTransactionId: source.id };
    });
  },

  async findAll(scope: ScopeOrTrusted): Promise<Quote[]> {
    const rows = await db
      .select({ quote })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(and(eq(quote.isFreeQuote, false), isNull(quote.deleted_at), ...buildTransactionScopeConds(scope)))
      .orderBy(desc(quote.date_created));
    return rows.map((r) => r.quote);
  },

  async findByStatus(status: Quote['quote_status'], scope: ScopeOrTrusted): Promise<Quote[]> {
    const rows = await db
      .select({ quote })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(and(sql`${quote.quote_status} = ${status}`, isNull(quote.deleted_at), ...buildTransactionScopeConds(scope)))
      .orderBy(desc(quote.date_created));
    return rows.map((r) => r.quote);
  },

  // One-query status counts over the same base set the free list uses (minus the
  // scheduling/portal params). Honours `search` and `tags` so counts match the visible filter.
  async countFreeQuotesBySocialStatus(search: string = "", tagNames: string[] = [], scope: ScopeOrTrusted): Promise<SocialStatusCounts> {
    const conds = buildFreeQuoteListConditions({ search, tags: tagNames, scope });

    const [row] = await db
      .select({
        total: sql<number>`count(*)::int`,
        not_generated: sql<number>`(count(*) FILTER (WHERE ${buildSocialStatusCondition("not_generated")}))::int`,
        draft: sql<number>`(count(*) FILTER (WHERE ${buildSocialStatusCondition("draft")}))::int`,
        scheduled: sql<number>`(count(*) FILTER (WHERE ${buildSocialStatusCondition("scheduled")}))::int`,
        posted: sql<number>`(count(*) FILTER (WHERE ${buildSocialStatusCondition("posted")}))::int`,
      })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(and(...conds));
    return {
      total: Number(row?.total ?? 0),
      not_generated: Number(row?.not_generated ?? 0),
      draft: Number(row?.draft ?? 0),
      scheduled: Number(row?.scheduled ?? 0),
      posted: Number(row?.posted ?? 0),
    };
  },

  async findFreeQuotesPaginated(page: number = 0, pageSize: number = 12, scheduledOnly = false, scheduleFilter = "none", search = "", rangeStart = "", rangeEnd = "", scope: ScopeOrTrusted, unscheduledOnly = false, showOnPortal = false, portalStatus: PortalStatus = "all", tagNames: string[] = [], socialStatus?: SocialStatus, board?: FreeQuoteBoardFilters): Promise<FreeQuoteCardRow[]> {
    const offset = page * pageSize;
    const resolvedRange = resolveScheduleRange(scheduleFilter, rangeStart, rangeEnd);

    // Step 1: Get paginated quote IDs using a single query.
    // For scheduledOnly, INNER JOIN travel_deal so the pagination OFFSET is always
    // applied over exactly the filtered set — avoids the pre-filter + inArray drift bug.
    const types = board?.types ?? [];
    const countries: CountryIdsByRegion = needsCountries(types) ? await loadCountryIdsByRegion() : new Map();
    const typesCondition = boardTypesCond(types, countries);
    const destsCondition = boardDestsCond(board?.dests ?? []);

    // Applied here (the id-selection phase), NOT in the hydration select below, so they restrict which quotes are paged.
    const baseWhereConditions: SQL[] = [
      ...buildFreeQuoteListConditions({ search, tags: tagNames, scope, unscheduledOnly, showOnPortal, portalStatus, featured: board?.featured }),
      ...(socialStatus ? [buildSocialStatusCondition(socialStatus)] : []),
      ...(typesCondition ? [typesCondition] : []),
      ...(destsCondition ? [destsCondition] : []),
    ];

    let ids: string[];

    if (scheduledOnly) {
      const pagedRows = await db
        .selectDistinct({ id: quote.id, date_created: quote.date_created })
        .from(quote)
        .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
        .innerJoin(travel_deal, and(...scheduledDealConds(resolvedRange)))
        .where(and(...baseWhereConditions))
        .orderBy(desc(quote.date_created))
        .limit(pageSize)
        .offset(offset);

      ids = pagedRows.map(r => r.id);
    } else {
      const rows = await db
        .select({ id: quote.id })
        .from(quote)
        .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
        .where(and(...baseWhereConditions))
        .orderBy(desc(quote.date_created))
        .limit(pageSize)
        .offset(offset);

      ids = rows.map(r => r.id);
    }

    return newQuoteRepository.hydrateFreeQuoteCards(ids, scheduledOnly, resolvedRange);
  },

  /**
   * The board's facet counts. Each dimension (status, holiday type, destination) counts with every OTHER active filter
   * applied, not its own; `total` applies them all. Three queries: the countries, one aggregate, one grouped destinations.
   */
  async countFreeQuoteBoardFacets(query: FreeQuoteBoardQuery, scope: ScopeOrTrusted): Promise<FreeQuoteBoardCounts> {
    const { board, socialStatus } = query;
    const countries = await loadCountryIdsByRegion();
    const range = resolveScheduleRange(query.scheduleFilter, query.rangeStart, query.rangeEnd);
    const common: SQL[] = [
      ...buildFreeQuoteListConditions({ ...query, scope, featured: board.featured }),
      ...(query.scheduledOnly ? [sql`EXISTS (SELECT 1 FROM ${travel_deal} WHERE ${and(...scheduledDealConds(range))})`] : []),
    ];
    const statusCond = socialStatus ? buildSocialStatusCondition(socialStatus) : undefined;
    const typesCond = boardTypesCond(board.types, countries);
    const destsCond = boardDestsCond(board.dests);

    const countWhere = (...parts: (SQL | undefined)[]) => sql<number>`(count(*) FILTER (WHERE ${and(...parts) ?? sql`true`}))::int`;
    const statusCount = (status: SocialStatus) => countWhere(typesCond, destsCond, buildSocialStatusCondition(status));
    const typeKeys: CommunityRegion[] = [...COMMUNITY_REGION_KEYS, "other"];
    const typeColumns = Object.fromEntries(
      typeKeys.map((key) => [`type_${key}`, countWhere(statusCond, destsCond, boardTypeCond(key, countries))]),
    ) as Record<`type_${CommunityRegion}`, SQL<number>>;

    const [[row], destRows] = await Promise.all([
      db
        .select({
          total: countWhere(statusCond, typesCond, destsCond),
          all: countWhere(typesCond, destsCond),
          not_generated: statusCount("not_generated"),
          draft: statusCount("draft"),
          scheduled: statusCount("scheduled"),
          posted: statusCount("posted"),
          ...typeColumns,
        })
        .from(quote)
        .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
        .where(and(...common)),
      db
        .select({ value: sql<string>`min(${boardDestinationExpr})`, n: sql<number>`count(*)::int` })
        .from(quote)
        .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
        .where(and(...common, statusCond, typesCond, sql`${boardDestinationKeyExpr} <> ''`))
        .groupBy(boardDestinationKeyExpr),
    ]);

    return {
      total: Number(row?.total ?? 0),
      statuses: {
        all: Number(row?.all ?? 0),
        not_generated: Number(row?.not_generated ?? 0),
        draft: Number(row?.draft ?? 0),
        scheduled: Number(row?.scheduled ?? 0),
        posted: Number(row?.posted ?? 0),
      },
      types: Object.fromEntries(typeKeys.map((key) => [key, Number(row?.[`type_${key}`] ?? 0)])) as Record<CommunityRegion, number>,
      dests: destRows.map((r) => ({ value: r.value, count: Number(r.n) })),
    };
  },

  /**
   * One free (social) quote as the Social Posts board's card row, when the caller may see it and it is still live
   * (not deleted, active, not a test deal, not marked not-for-social). Null otherwise, whatever the reason.
   */
  async findFreeQuoteCardById(id: string, scope: ScopeOrTrusted, options: { includeInactive?: boolean } = {}): Promise<FreeQuoteCardRow | null> {
    const [row] = await db
      .select({ id: quote.id })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(and(
        eq(quote.id, id),
        eq(quote.isFreeQuote, true),
        ...(options.includeInactive ? [] : [eq(quote.is_active, true)]),
        isNull(quote.deleted_at),
        notTestDealCond(),
        eq(quote.not_for_social, false),
        ...buildTransactionScopeConds(scope),
      ))
      .limit(1);
    if (!row) return null;
    const [card] = await newQuoteRepository.hydrateFreeQuoteCards([row.id], false, null);
    return card ?? null;
  },

  /** Step 2 of the free-quote list: every card field for these quote ids, in the order given. */
  async hydrateFreeQuoteCards(ids: string[], scheduledOnly: boolean, resolvedRange: { start: Date; end: Date } | null): Promise<FreeQuoteCardRow[]> {
    if (ids.length === 0) return [];

    // Fetch all data for these specific quotes using JOINs
    const results = await db
      .select({
        // Quote data
        quote: quote,
        holiday_type_name: package_type.name,
        main_tour_operator_name: tour_operator.name,
        client_id: transaction.client_id,

        // Flight data (only outbound, leg 0)
        flight_id: quote_flights.id,
        flight_number: quote_flights.flight_number,
        flight_departure_date: quote_flights.departure_date_time,
        flight_arrival_date: quote_flights.arrival_date_time,
        flight_type: quote_flights.flight_type,
        flight_leg_order: quote_flights.leg_order,
        departing_airport_name: sql<string>`(
          SELECT airport_table.airport_name
          FROM quote_flights
          LEFT JOIN airport_table ON quote_flights.departing_airport_id = airport_table.id
          WHERE quote_flights.quote_id = quote_table.id
          ORDER BY quote_flights.departure_date_time ASC
          LIMIT 1
        )`,
        arrival_airport_name: sql<string>`CASE WHEN ${arriveAirport.airport_code} IS NOT NULL AND ${arriveAirport.airport_code} <> '' THEN concat(${arriveAirport.airport_name}, ' (', ${arriveAirport.airport_code}, ')') ELSE ${arriveAirport.airport_name} END`,

        // Accommodation data (only primary)
        accommodation_id: quote_accomodation.id,
        accommodation_name: accomodation_list.name,
        board_basis_name: board_basis.type,
        room_type: quote_accomodation.room_type,
        check_in_date: quote_accomodation.check_in_date_time,
        country_id: country.id,
        country_name: country.country_name,
        destination_id: destination.id,
        destination_name: destination.name,

        // Travel deal data
        deal_id: travel_deal.id,
        only_socials_id: travel_deal.onlySocialsId,
        only_socials_targets: travel_deal.only_socials_targets,
        post_schedule: travel_deal.postSchedule,
        community_post_id: travel_deal.community_post_id,
        communitySourceWarning: communitySourceWarningSql(),

        // Image data — the quote's own gallery. Preferred over the shared
        // library fallbacks below; see the resolution comment further down.
        image_id: quoteImages.id,
        image_url: quoteImages.url,
        image_is_primary: quoteImages.isPrimary,
        // Fallback: this quote's own legacy image storage (owner_id = quote id).
        // Mirrors findWithDetails(), which falls back to deal_images when the
        // quote has no quote_images rows. owner_id is text, quote.id is uuid.
        deal_image_url: sql<string | null>`(
          SELECT di.image_url
          FROM deal_images di
          WHERE di.owner_id = ${quote.id}::text
          ORDER BY di."isPrimary" DESC NULLS LAST
          LIMIT 1
        )`,
        // Fallback: primary image from the primary accommodation
        accommodation_image_url: sql<string | null>`(
          SELECT ai.image_url
          FROM accommodation_images ai
          WHERE ai.accommodation_id = ${quote_accomodation.accomodation_id}
          ORDER BY ai."isPrimary" DESC NULLS LAST
          LIMIT 1
        )`,
        // Fallback: primary image from the quote's lodge
        lodge_image_url: sql<string | null>`(
          SELECT li.image_url
          FROM lodge_images li
          WHERE li.lodge_id = ${quote.lodge_id}
          ORDER BY li."isPrimary" DESC NULLS LAST
          LIMIT 1
        )`,
        // Lodge name and park name for hot tub break quotes
        lodge_name: sql<string | null>`(
          SELECT l.lodge_name
          FROM lodges_table l
          WHERE l.id = ${quote.lodge_id}
          LIMIT 1
        )`,
        park_name: sql<string | null>`(
          SELECT p.name
          FROM lodges_table l
          JOIN park_table p ON p.id = l.park_id
          WHERE l.id = ${quote.lodge_id}
          LIMIT 1
        )`,
        park_location: sql<string | null>`(
          SELECT p.county
          FROM lodges_table l
          JOIN park_table p ON p.id = l.park_id
          WHERE l.id = ${quote.lodge_id}
          LIMIT 1
        )`,
        lodge_code: sql<string | null>`(
          SELECT l.lodge_code
          FROM lodges_table l
          WHERE l.id = ${quote.lodge_id}
          LIMIT 1
        )`,
      })
      .from(quote)
      .where(inArray(quote.id, ids))
      .leftJoin(package_type, eq(quote.holiday_type_id, package_type.id))
      .leftJoin(tour_operator, eq(quote.main_tour_operator_id, tour_operator.id))
      .leftJoin(transaction, eq(quote.transaction_id, transaction.id))

      // LEFT JOIN for flights
      .leftJoin(quote_flights, eq(quote_flights.quote_id, quote.id))
      .leftJoin(arriveAirport, eq(quote_flights.arrival_airport_id, arriveAirport.id))

      // LEFT JOIN for primary accommodation
      .leftJoin(
        quote_accomodation,
        and(
          eq(quote_accomodation.quote_id, quote.id),
          eq(quote_accomodation.is_primary, true)
        )
      )
      .leftJoin(accomodation_list, eq(quote_accomodation.accomodation_id, accomodation_list.id))
      .leftJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
      .leftJoin(destination, eq(resorts.destination_id, destination.id))
      .leftJoin(country, eq(destination.country_id, country.id))
      .leftJoin(board_basis, eq(quote_accomodation.board_basis_id, board_basis.id))

      // LEFT JOIN for images
      .leftJoin(quoteImages, eq(quoteImages.quoteId, quote.id))

      // LEFT JOIN for travel deal — restrict to the scheduled deal when filtering
      .leftJoin(travel_deal, and(
        eq(travel_deal.quote_id, quote.id),
        ...(scheduledOnly ? [isNotNull(travel_deal.onlySocialsId) as any] : []),
        ...(scheduledOnly && resolvedRange
          ? [gte(travel_deal.postSchedule, resolvedRange.start) as any, lte(travel_deal.postSchedule, resolvedRange.end) as any]
          : [])
      ))
      // The community post this quote was copied from (a community copy only), for its changed/withdrawn warning.
      .leftJoin(community_posts, eq(travel_deal.community_post_id, community_posts.id))

      // Rows for one quote are a cross product (flights × images), and only the
      // FIRST row that carries an image populates the card — so the quote's
      // primary image has to sort first. Plain desc() puts NULLs first in
      // Postgres, which would let an unflagged image outrank the primary, hence
      // the explicit NULLS LAST; position/id break the remaining ties the same
      // way findWithDetails() orders the gallery.
      .orderBy(
        desc(quote.date_created),
        sql`${quoteImages.isPrimary} DESC NULLS LAST`,
        asc(quoteImages.position),
        asc(quoteImages.id),
      );

    // Group results by quote ID
    const quoteMap = new Map<string, FreeQuoteCardRow>();

    for (const row of results) {
      const quoteId = row.quote.id;

      if (!quoteMap.has(quoteId)) {
        quoteMap.set(quoteId, {
          ...row.quote,
          holiday_type_name: row.holiday_type_name,
          main_tour_operator_name: row.main_tour_operator_name,
          client_id: row.client_id,
          country_id: row.country_id,
          country_name: row.country_name,
          destination_id: row.destination_id,
          destination_name: row.destination_name,
          departing_airport_name: row.departing_airport_name,
          dealId: row.deal_id ?? null,
          onlySocialsId: row.only_socials_id ?? null,
          onlySocialsTargets: row.only_socials_targets ?? null,
          postSchedule: row.post_schedule ? row.post_schedule.toISOString() : null,
          community_post_id: row.community_post_id ?? null,
          communitySourceWarning: row.communitySourceWarning ?? null,
          lodge_name: row.lodge_name ?? null,
          park_name: row.park_name ?? null,
          park_location: row.park_location ?? null,
          lodge_code: row.lodge_code ?? null,
          cruises: [],
          tags: [],
          flights: [],
          accommodations: row.accommodation_id ? [{
            id: row.accommodation_id,
            accomodation_name: row.accommodation_name,
            board_basis_name: row.board_basis_name,
            room_type: row.room_type,
            check_in_date_time: row.check_in_date,
          }] : [],
          images: [],
        });
      }

      // Add flight if it's outbound and leg 0 (or null)
      const existingQuote = quoteMap.get(quoteId)!;
      if (row.flight_id &&
          row.flight_type === 'outbound' &&
          (row.flight_leg_order === 0 || row.flight_leg_order === null) &&
          existingQuote.flights.length === 0) {
        existingQuote.flights.push({
          id: row.flight_id,
          flight_number: row.flight_number,
          flight_type: row.flight_type,
          leg_order: row.flight_leg_order,
          departure_date_time: row.flight_departure_date,
          arrival_date_time: row.flight_arrival_date,
          departing_airport_name: row.departing_airport_name,
          arrival_airport_name: row.arrival_airport_name,
        });
      }

      // Add image: the quote's OWN gallery first (quote_images, then its legacy
      // deal_images), and only then the shared accommodation/lodge libraries.
      // This is the same precedence findWithDetails() uses, and the two must
      // agree: uploads are copied into those libraries on save
      // (quote.service saveImagesToAccommodation/saveImagesToLodge) as separate
      // rows with their own ids, so deleting an image from the quote removes
      // only the quote_images row — the library copy survives. Reading the
      // library first meant a deleted image kept showing on the social-post
      // card while the quote's edit view showed it gone.
      if (existingQuote.images.length === 0) {
        if (row.image_id) {
          existingQuote.images.push({
            id: row.image_id,
            image_url: row.image_url,
            isPrimary: row.image_is_primary,
          });
        } else if (row.deal_image_url) {
          existingQuote.images.push({
            id: 'deal',
            image_url: row.deal_image_url,
            isPrimary: true,
          });
        } else if (row.accommodation_image_url) {
          existingQuote.images.push({
            id: 'accom',
            image_url: row.accommodation_image_url,
            isPrimary: true,
          });
        } else if (row.lodge_image_url) {
          existingQuote.images.push({
            id: 'lodge',
            image_url: row.lodge_image_url,
            isPrimary: true,
          });
        }
      }
    }

    // Attach cruise data so cruise quotes render their cruise-specific fields
    // (cruise line, ship, cabin type, departure date, embarkation) on the cards.
    const cruiseRows = await db.select().from(quote_cruise).where(inArray(quote_cruise.quote_id, ids));
    for (const c of cruiseRows) {
      const q = c.quote_id ? quoteMap.get(c.quote_id) : undefined;
      if (q) q.cruises.push(c);
    }

    // Attach tag names so the social-post board can filter/display by tag —
    // same junction-table shape findWithDetails() uses for a single quote.
    const tagRows = await db
      .select({ quoteId: quoteTags.quoteId, tagName: tags.name })
      .from(quoteTags)
      .innerJoin(tags, eq(quoteTags.tagId, tags.id))
      .where(inArray(quoteTags.quoteId, ids));
    for (const t of tagRows) {
      const q = t.quoteId ? quoteMap.get(t.quoteId) : undefined;
      if (q) q.tags.push(t.tagName);
    }

    // Return quotes in the original order
    return ids.map(id => quoteMap.get(id)).filter((card): card is FreeQuoteCardRow => card !== undefined);
  },

  /** True when this quote currently qualifies for AI retrieval, by the SAME
   *  definition the backfill uses (see embeddableFreeQuoteConditions). The
   *  runtime writer calls this so a quote embedded on save is always one the
   *  backfill would also have produced — previously it checked `isFreeQuote`
   *  alone, and so embedded quotes that were on a test transaction, flagged
   *  not_for_social, deactivated, or soft-deleted. */
  async isEmbeddableFreeQuote(quoteId: string): Promise<boolean> {
    const [row] = await db
      .select({ id: quote.id })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(and(eq(quote.id, quoteId), ...embeddableFreeQuoteConditions()))
      .limit(1);
    return !!row;
  },

  /** Batch, org-agnostic projection of FREE quotes for the embeddings backfill
   *  script — org id + resolved names only (no raw ids in the name fields).
   *  Uses the same "free quote" definition as findFreeQuotesPaginated, but
   *  additionally requires a non-null transaction.org_id since ai_embeddings
   *  rows must be org-scoped. Ordered by date_created for stable paging. */
  async findFreeQuoteEmbeddingRows(offset: number, limit: number): Promise<Array<QuoteEmbeddingDetails & { orgId: string }>> {
    const rows = await db
      .select({
        id: quote.id,
        orgId: transaction.org_id,
        quote_ref: quote.quote_ref,
        title: quote.title,
        quote_status: quote.quote_status,
        isFreeQuote: quote.isFreeQuote,
        sales_price: quote.sales_price,
        price_per_person: quote.price_per_person,
        num_of_nights: quote.num_of_nights,
        adult: quote.adult,
        child: quote.child,
        infant: quote.infant,
        travel_date: quote.travel_date,
        holiday_type_name: package_type.name,
        main_tour_operator_name: tour_operator.name,
        board_basis_name: board_basis.type,
        country_name: country.country_name,
        destination_name: destination.name,
        resort_name: resorts.name,
        departing_airport_name: sql<string | null>`(
          SELECT airport_table.airport_name
          FROM quote_flights
          LEFT JOIN airport_table ON quote_flights.departing_airport_id = airport_table.id
          WHERE quote_flights.quote_id = quote_table.id
          ORDER BY quote_flights.departure_date_time ASC
          LIMIT 1
        )`,
      })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .leftJoin(package_type, eq(quote.holiday_type_id, package_type.id))
      .leftJoin(tour_operator, eq(quote.main_tour_operator_id, tour_operator.id))
      .leftJoin(quote_accomodation, and(eq(quote_accomodation.quote_id, quote.id), eq(quote_accomodation.is_primary, true)))
      .leftJoin(accomodation_list, eq(quote_accomodation.accomodation_id, accomodation_list.id))
      .leftJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
      .leftJoin(destination, eq(resorts.destination_id, destination.id))
      .leftJoin(country, eq(destination.country_id, country.id))
      .leftJoin(board_basis, eq(quote_accomodation.board_basis_id, board_basis.id))
      .where(and(...embeddableFreeQuoteConditions()))
      .orderBy(quote.date_created, quote.id)
      .limit(limit)
      .offset(offset);

    return rows.map((r) => ({ ...r, orgId: r.orgId as string }));
  },

  async create(data: InsertQuote): Promise<Quote> {
    const [result] = await db.insert(quote).values(data).returning();
    return result;
  },

  async update(id: string, data: Partial<InsertQuote>): Promise<Quote | undefined> {
    const [result] = await db
      .update(quote)
      .set({ ...data, ...lostAtPatch(quote.quote_status, quote.lost_at, "lost", data.quote_status) })
      .where(and(eq(quote.id, id), isNull(quote.deleted_at)))
      .returning();
    return result;
  },

  /** Manual "customer accepted" mark: set accepted_at/accepted_by, or clear both. */
  async setAccepted(id: string, accepted: boolean, userId: string): Promise<Quote | undefined> {
    return newQuoteRepository.update(id, accepted ? { accepted_at: new Date(), accepted_by: userId } : { accepted_at: null, accepted_by: null });
  },

  /** Sum of the line-item commissions for one quote (same maps as the transaction list). */
  async getServiceCommission(id: string): Promise<number> {
    const { quoteMap } = await fetchServiceCommissionMaps([id], []);
    return quoteMap.get(id) ?? 0;
  },

  /** Cost of the extras NOT marked "Included in package" (what the customer pays on top of the package). */
  async getExtrasTotal(id: string): Promise<number> {
    const { quoteMap } = await fetchExtrasTotalMaps([id], []);
    return quoteMap.get(id) ?? 0;
  },

  async remove(id: string): Promise<void> {
    await db.update(quote).set({ deleted_at: new Date(), is_active: false }).where(eq(quote.id, id));
  },

  /** Atomically promote a sibling quote to primary (isQuoteCopy=false, with a
   *  refreshed expiry) and soft-delete the old primary, in one DB transaction —
   *  so the transaction is never briefly left with zero primaries. Used when
   *  deleting a transaction's primary quote that still has live siblings. */
  async promoteSiblingAndRemove(newPrimaryId: string, oldPrimaryId: string, newPrimaryExpiry: Date): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.update(quote).set({ isQuoteCopy: false, date_expiry: newPrimaryExpiry }).where(eq(quote.id, newPrimaryId));
      await tx.update(quote).set({ deleted_at: new Date(), is_active: false }).where(eq(quote.id, oldPrimaryId));
    });
  },

  /** Bulk-update every non-copy, non-deleted, non-free quote on a transaction in
   *  one round-trip. Used by the pipeline board's future-deal / lost toggles,
   *  which apply to "all" of a deal's primary quotes rather than a single quote
   *  id. Free quotes (isFreeQuote) are excluded — they aren't a customer-facing
   *  pipeline stage and shouldn't be dragged into future/lost toggles, matching
   *  the read-side filters in transaction.repository.ts (~401/~421). */
  async updateNonCopyByTransactionId(transactionId: string, data: Partial<InsertQuote>): Promise<Quote[]> {
    return db
      .update(quote)
      .set({ ...data, ...lostAtPatch(quote.quote_status, quote.lost_at, "lost", data.quote_status) })
      .where(and(
        eq(quote.transaction_id, transactionId),
        eq(quote.isQuoteCopy, false),
        isNull(quote.deleted_at),
        sql`(${quote.isFreeQuote} IS NOT TRUE)`,
      ))
      .returning();
  },

  async findTokenById(id: string): Promise<{ token: string | null } | undefined> {
    const [row] = await db.select({ token: quote.quote_token }).from(quote).where(eq(quote.id, id)).limit(1);
    return row;
  },

  async findTitleAndPortalVisibilityById(id: string) {
    const [row] = await db
      .select({ title: quote.title, show_on_portal: quote.show_on_portal, agencyName: organization.name, orgId: transaction.org_id })
      .from(quote)
      .leftJoin(transaction, eq(quote.transaction_id, transaction.id))
      .leftJoin(organization, eq(transaction.org_id, organization.id))
      .where(eq(quote.id, id))
      .limit(1);
    return row;
  },

  /** Is this quote a live published deal of the agency, by the very rule the portal's deals list uses (portalDealActiveWhere)? */
  async isLivePortalDeal(id: string, orgId: string): Promise<boolean> {
    const [row] = await db
      .select({ id: quote.id })
      .from(quote)
      .where(and(eq(quote.id, id), portalDealActiveWhere(orgId)))
      .limit(1);
    return !!row;
  },

  /** Set show_on_portal flag (the share token is minted separately, by quotePublicRepository.setToken). */
  async setPortalVisibility(id: string, showOnPortal: boolean): Promise<void> {
    const updates: Record<string, unknown> = { show_on_portal: showOnPortal };
    // Stamp when the deal was added to the portal — drives the "Latest Deals"
    // 6-day recency window. Re-adding a deal refreshes the window.
    if (showOnPortal) updates.portal_added_at = sql`now()`;
    await db.update(quote).set(updates).where(eq(quote.id, id));
  },

  async setFeatured(id: string, isFeatured: boolean): Promise<void> {
    await db.update(quote).set({ is_featured: isFeatured }).where(eq(quote.id, id));
  },

  /** Resolve the destination name for an accommodation (accommodation → resort → destination). */
  async findDestinationNameByAccommodationId(accommodationId: string): Promise<string | null> {
    const [row] = await db
      .select({ destinationName: destination.name })
      .from(accomodation_list)
      .innerJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
      .innerJoin(destination, eq(resorts.destination_id, destination.id))
      .where(eq(accomodation_list.id, accommodationId))
      .limit(1);
    return row?.destinationName ?? null;
  },

  /** Bulk-clear is_future_deal on quotes whose future_deal_date has arrived.
   *  Also bumps a stale/missing date_expiry forward in the same UPDATE so the
   *  now-active quote doesn't immediately fall out of the Quoted/In Play
   *  columns' `effectiveExpiry >= DATE_TRUNC('month', NOW())` display window —
   *  see transaction.repository.ts findPipelineByStatus. */
  async activateDueFutureDeals(): Promise<{ id: string }[]> {
    return db
      .update(quote)
      .set({
        is_future_deal: false,
        future_deal_date: null,
        date_expiry: sql`CASE WHEN ${quote.date_expiry} IS NULL OR ${quote.date_expiry} < NOW() THEN NOW() + INTERVAL '7 days' ELSE ${quote.date_expiry} END`,
      })
      .where(
        and(
          eq(quote.is_future_deal, true),
          sql`${quote.future_deal_date} <= CURRENT_DATE`,
          sql`${quote.transaction_id} IN (SELECT id FROM ${transaction} WHERE ${transaction.status} IN ('on_enquiry', 'on_quote'))`,
        ),
      )
      .returning({ id: quote.id });
  },

  /** Lean projection for the AI's Facebook-deal reply context: the flight legs
   *  (with resolved airport names + times) and accommodation rows (hotel,
   *  board basis, resort chain) of a deal's quote. Deliberately NOT
   *  findWithDetails — that fans out 12 queries (transfers, cruises,
   *  passengers, images…) this per-turn path doesn't need. */
  async findDealReplyContext(quoteId: string) {
    const [flights, accommodations] = await Promise.all([
      db
        .select({
          flight_number: quote_flights.flight_number,
          flight_type: quote_flights.flight_type,
          departure_date_time: quote_flights.departure_date_time,
          arrival_date_time: quote_flights.arrival_date_time,
          departing_airport_name: departAirport.airport_name,
          arrival_airport_name: arriveAirport.airport_name,
        })
        .from(quote_flights)
        .leftJoin(departAirport, eq(quote_flights.departing_airport_id, departAirport.id))
        .leftJoin(arriveAirport, eq(quote_flights.arrival_airport_id, arriveAirport.id))
        .where(eq(quote_flights.quote_id, quoteId))
        .orderBy(quote_flights.leg_order),
      db
        .select({
          accomodation_name: accomodation_list.name,
          board_basis_name: board_basis.type,
          is_primary: quote_accomodation.is_primary,
          resort_name: resorts.name,
          destination_name: destination.name,
          country_name: country.country_name,
        })
        .from(quote_accomodation)
        .leftJoin(accomodation_list, eq(quote_accomodation.accomodation_id, accomodation_list.id))
        .leftJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
        .leftJoin(destination, eq(resorts.destination_id, destination.id))
        .leftJoin(country, eq(destination.country_id, country.id))
        .leftJoin(board_basis, eq(quote_accomodation.board_basis_id, board_basis.id))
        .where(eq(quote_accomodation.quote_id, quoteId)),
    ]);
    return { flights, accommodations };
  },

  async findWithDetails(id: string) {
    const [q] = await db
      .select({
        quote: quote,
        holiday_type_name: package_type.name,
        main_tour_operator_name: tour_operator.name,
        lead_source: transaction.lead_source,
        user_id: transaction.user_id,
        client_id: transaction.client_id,
        is_test: transaction.is_test,
        lodge_id: quote.lodge_id,
        park_id: lodges.park_id,
        lodge_name: lodges.lodge_name,
        lodge_code: lodges.lodge_code,
        park_name: park.name,
        park_location: park.county,
        accepted_by_name: userTable.name,
        main_tour_operator_logo_url: tour_operator.logo_url,
      })
      .from(quote)
      .leftJoin(userTable, eq(quote.accepted_by, userTable.id))
      .leftJoin(package_type, eq(quote.holiday_type_id, package_type.id))
      .leftJoin(tour_operator, eq(quote.main_tour_operator_id, tour_operator.id))
      .leftJoin(transaction, eq(quote.transaction_id, transaction.id))
      .leftJoin(lodges, eq(quote.lodge_id, lodges.id))
      .leftJoin(park, eq(lodges.park_id, park.id))
      .where(and(eq(quote.id, id), isNull(quote.deleted_at)))
      .limit(1);

    if (!q) return undefined;

    const [flights, accommodations, transfers, carHires, attractionTickets, loungePasses, airportParkings, cruises, passengerList, images, quoteTags_list, dealImgs] = await Promise.all([
      db.select({
        flight: quote_flights,
        departing_airport_name: sql<string>`CASE WHEN ${departAirport.airport_code} IS NOT NULL AND ${departAirport.airport_code} <> '' THEN concat(${departAirport.airport_name}, ' (', ${departAirport.airport_code}, ')') ELSE ${departAirport.airport_name} END`,
        arrival_airport_name: sql<string>`CASE WHEN ${arriveAirport.airport_code} IS NOT NULL AND ${arriveAirport.airport_code} <> '' THEN concat(${arriveAirport.airport_name}, ' (', ${arriveAirport.airport_code}, ')') ELSE ${arriveAirport.airport_name} END`,
        tour_operator_name: flightTourOp.name,
      })
        .from(quote_flights)
        .leftJoin(departAirport, eq(quote_flights.departing_airport_id, departAirport.id))
        .leftJoin(arriveAirport, eq(quote_flights.arrival_airport_id, arriveAirport.id))
        .leftJoin(flightTourOp, eq(quote_flights.tour_operator_id, flightTourOp.id))
        .where(eq(quote_flights.quote_id, id))
        .orderBy(quote_flights.leg_order),

      db.select({
        accommodation: quote_accomodation,
        accomodation_name: accomodation_list.name,
        board_basis_name: board_basis.type,
        tour_operator_name: accomTourOp.name,
        room_type_name: room_type.name,
        resort_id: resorts.id,
        resort_name: resorts.name,
        destination_id: destination.id,
        destination_name: destination.name,
        country_id: country.id,
        country_name: country.country_name,
      })
        .from(quote_accomodation)
        .leftJoin(accomodation_list, eq(quote_accomodation.accomodation_id, accomodation_list.id))
        .leftJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
        .leftJoin(destination, eq(resorts.destination_id, destination.id))
        .leftJoin(country, eq(destination.country_id, country.id))
        .leftJoin(board_basis, eq(quote_accomodation.board_basis_id, board_basis.id))
        .leftJoin(accomTourOp, eq(quote_accomodation.tour_operator_id, accomTourOp.id))
        .leftJoin(room_type, sql`CASE WHEN ${quote_accomodation.room_type} ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN ${quote_accomodation.room_type}::uuid ELSE NULL END = ${room_type.id}`)
        .where(eq(quote_accomodation.quote_id, id)),

      db.select({
        transfer: quote_transfers,
        tour_operator_name: transferTourOp.name,
      })
        .from(quote_transfers)
        .leftJoin(transferTourOp, eq(quote_transfers.tour_operator_id, transferTourOp.id))
        .where(eq(quote_transfers.quote_id, id)),

      db.select({
        carHire: quote_car_hire,
        tour_operator_name: carHireTourOp.name,
      })
        .from(quote_car_hire)
        .leftJoin(carHireTourOp, eq(quote_car_hire.tour_operator_id, carHireTourOp.id))
        .where(eq(quote_car_hire.quote_id, id)),

      db.select({
        attractionTicket: quote_attraction_ticket,
        tour_operator_name: attractionTourOp.name,
      })
        .from(quote_attraction_ticket)
        .leftJoin(attractionTourOp, eq(quote_attraction_ticket.tour_operator_id, attractionTourOp.id))
        .where(eq(quote_attraction_ticket.quote_id, id)),

      db.select({
        loungePass: quote_lounge_pass,
        airport_name: sql<string>`concat(${loungeAirport.airport_name}, ' (', ${loungeAirport.airport_code}, ')')`,
        tour_operator_name: loungeTourOp.name,
      })
        .from(quote_lounge_pass)
        .leftJoin(loungeAirport, eq(quote_lounge_pass.airport_id, loungeAirport.id))
        .leftJoin(loungeTourOp, eq(quote_lounge_pass.tour_operator_id, loungeTourOp.id))
        .where(eq(quote_lounge_pass.quote_id, id)),

      db.select({
        airportParking: quote_airport_parking,
        airport_name: sql<string>`concat(${parkingAirport.airport_name}, ' (', ${parkingAirport.airport_code}, ')')`,
        tour_operator_name: parkingTourOp.name,
      })
        .from(quote_airport_parking)
        .leftJoin(parkingAirport, eq(quote_airport_parking.airport_id, parkingAirport.id))
        .leftJoin(parkingTourOp, eq(quote_airport_parking.tour_operator_id, parkingTourOp.id))
        .where(eq(quote_airport_parking.quote_id, id)),

      db.select({
        cruise: quote_cruise,
        tour_operator_name: cruiseTourOp.name,
      })
        .from(quote_cruise)
        .leftJoin(cruiseTourOp, eq(quote_cruise.tour_operator_id, cruiseTourOp.id))
        .where(eq(quote_cruise.quote_id, id)),

      db.select().from(passengers).where(eq(passengers.quote_id, id)),
      db.select().from(quoteImages).where(eq(quoteImages.quoteId, id)).orderBy(asc(quoteImages.position), asc(quoteImages.id)),

      // Fetch tags through junction table
      db.select({
        tagName: tags.name,
      })
        .from(quoteTags)
        .innerJoin(tags, eq(quoteTags.tagId, tags.id))
        .where(eq(quoteTags.quoteId, id)),

      // Legacy fallback: deal_images owned by this quote (used only when no quote_images exist)
      db.select().from(deal_images).where(eq(deal_images.owner_id, id)),
    ]);

    // Fetch cruise extras and itineraries (depend on cruise IDs from above)
    const cruiseIds = cruises.map(c => c.cruise.id);
    let cruiseItemExtras: { id: string; cruise_extra_id: string | null; quote_cruise_id: string | null; name: string | null }[] = [];
    let cruiseItineraries: { id: string; quote_cruise_id: string | null; day_number: number | null; description: string | null; sub_description: string | null }[] = [];
    if (cruiseIds.length > 0) {
      [cruiseItemExtras, cruiseItineraries] = await Promise.all([
        db.select({
          id: quote_cruise_item_extra.id,
          cruise_extra_id: quote_cruise_item_extra.cruise_extra_id,
          quote_cruise_id: quote_cruise_item_extra.quote_cruise_id,
          name: cruise_extra_item.name,
        })
          .from(quote_cruise_item_extra)
          .leftJoin(cruise_extra_item, eq(quote_cruise_item_extra.cruise_extra_id, cruise_extra_item.id))
          .where(inArray(quote_cruise_item_extra.quote_cruise_id, cruiseIds)),
        db.select().from(quote_cruise_itinerary).where(inArray(quote_cruise_itinerary.quote_cruise_id, cruiseIds)),
      ]);
    }

    return {
      ...q.quote,
      park_id: q.park_id,
      lodge_name: q.lodge_name,
      lodge_code: q.lodge_code,
      park_name: q.park_name,
      park_location: q.park_location,
      holiday_type_name: q.holiday_type_name,
      main_tour_operator_name: q.main_tour_operator_name,
      main_tour_operator_logo_url: q.main_tour_operator_logo_url,
      accepted_by_name: q.accepted_by_name,
      lead_source: q.lead_source,
      user_id: q.user_id,
      client_id: q.client_id,
      country_id: accommodations[0]?.country_id || null,
      country_name: accommodations[0]?.country_name || null,
       destination_id: accommodations[0]?.destination_id || null,
      destination_name: accommodations[0]?.destination_name || null,
      resort_id: accommodations[0]?.resort_id || null,
      resort_name: accommodations[0]?.resort_name || null,
      tags: quoteTags_list.map(t => t.tagName), // Extract tag names as array
      flights: flights.map(f => ({ ...f.flight, departing_airport_name: f.departing_airport_name, arrival_airport_name: f.arrival_airport_name, tour_operator_name: f.tour_operator_name })),
      accommodations: accommodations.map(a => ({
        ...a.accommodation,
        destination_name: a.destination_name,
        accomodation_name: a.accomodation_name,
        board_basis_name: a.board_basis_name,
        tour_operator_name: a.tour_operator_name,
        room_type_name: a.room_type_name,
        // Include location IDs for frontend use
        resort_id: a.resort_id,
        destination_id: a.destination_id,
        country_id: a.country_id,
      })),
      transfers: transfers.map(t => ({ ...t.transfer, tour_operator_name: t.tour_operator_name })),
      carHires: carHires.map(c => ({ ...c.carHire, tour_operator_name: c.tour_operator_name })),
      attractionTickets: attractionTickets.map(t => ({ ...t.attractionTicket, tour_operator_name: t.tour_operator_name })),
      loungePasses: loungePasses.map(p => ({ ...p.loungePass, airport_name: p.airport_name, tour_operator_name: p.tour_operator_name })),
      airportParkings: airportParkings.map(p => ({ ...p.airportParking, airport_name: p.airport_name, tour_operator_name: p.tour_operator_name })),
      cruises: cruises.map(c => ({
        ...c.cruise,
        tour_operator_name: c.tour_operator_name,
        extras: cruiseItemExtras.filter(e => e.quote_cruise_id === c.cruise.id),
        itinerary: cruiseItineraries
          .filter(i => i.quote_cruise_id === c.cruise.id)
          .sort((a, b) => (a.day_number || 0) - (b.day_number || 0)),
      })),
      passengers: passengerList,
      // Only the quote's OWN images. The shared accommodation/lodge libraries are
      // deliberately not merged in any more: an agent's gallery should show what
      // they put on this quote, not every photo any colleague ever uploaded for
      // that hotel. Uploads are still copied into those libraries on create (see
      // quote.service writeQuoteSections) — they're just not read back here.
      //
      // deal_images stays as a fallback: it's this quote's own legacy storage
      // (owner_id = quote id), not shared inventory.
      images: (() => {
        const seen = new Set<string>();
        const result: Array<{ id: string; image_url: string | null; isPrimary: boolean | null; owner_id: string; owner_type: string; s3Key: null }> = [];
        const ownImgs = images.length > 0
          ? images.map(img => ({ id: img.id, image_url: img.url, isPrimary: img.isPrimary, owner_id: id, owner_type: 'quote', s3Key: null as null }))
          : dealImgs.map(img => ({ id: img.id, image_url: img.image_url, isPrimary: img.isPrimary, owner_id: id, owner_type: 'quote', s3Key: null as null }));
        for (const img of ownImgs) {
          const url = img.image_url || '';
          if (url && !seen.has(url)) { seen.add(url); result.push(img); }
        }
        return result;
      })(),
    };
  },

  async addFlight(data: InsertQuoteFlight): Promise<QuoteFlight> {
    const [result] = await db.insert(quote_flights).values(data).returning();
    return result;
  },

  async updateFlight(id: string, data: Partial<InsertQuoteFlight>): Promise<QuoteFlight | undefined> {
    const [result] = await db.update(quote_flights).set(data).where(eq(quote_flights.id, id)).returning();
    return result;
  },

  async removeFlight(id: string): Promise<void> {
    await db.delete(quote_flights).where(eq(quote_flights.id, id));
  },

  async addAccommodation(data: InsertQuoteAccomodation): Promise<QuoteAccomodation> {
    const [result] = await db.insert(quote_accomodation).values(data).returning();
    return result;
  },

  async updateAccommodation(id: string, data: Partial<InsertQuoteAccomodation>): Promise<QuoteAccomodation | undefined> {
    const [result] = await db.update(quote_accomodation).set(data).where(eq(quote_accomodation.id, id)).returning();
    return result;
  },

  async removeAccommodation(id: string): Promise<void> {
    await db.delete(quote_accomodation).where(eq(quote_accomodation.id, id));
  },

  async addTransfer(data: InsertQuoteTransfer) {
    const [result] = await db.insert(quote_transfers).values(data).returning();
    return result;
  },

  async removeTransfer(id: string): Promise<void> {
    await db.delete(quote_transfers).where(eq(quote_transfers.id, id));
  },

  async addCarHire(data: InsertQuoteCarHire) {
    const [result] = await db.insert(quote_car_hire).values(data).returning();
    return result;
  },

  async removeCarHire(id: string): Promise<void> {
    await db.delete(quote_car_hire).where(eq(quote_car_hire.id, id));
  },

  async addAttractionTicket(data: InsertQuoteAttractionTicket) {
    const [result] = await db.insert(quote_attraction_ticket).values(data).returning();
    return result;
  },

  async removeAttractionTicket(id: string): Promise<void> {
    await db.delete(quote_attraction_ticket).where(eq(quote_attraction_ticket.id, id));
  },

  async addLoungePass(data: InsertQuoteLoungePass) {
    const [result] = await db.insert(quote_lounge_pass).values(data).returning();
    return result;
  },

  async removeLoungePass(id: string): Promise<void> {
    await db.delete(quote_lounge_pass).where(eq(quote_lounge_pass.id, id));
  },

  async addAirportParking(data: InsertQuoteAirportParking) {
    const [result] = await db.insert(quote_airport_parking).values(data).returning();
    return result;
  },

  async removeAirportParking(id: string): Promise<void> {
    await db.delete(quote_airport_parking).where(eq(quote_airport_parking.id, id));
  },

  async addPassenger(data: InsertPassenger) {
    const [result] = await db.insert(passengers).values(data).returning();
    return result;
  },

  async removePassenger(id: string): Promise<void> {
    await db.delete(passengers).where(eq(passengers.id, id));
  },

  async replaceChildPassengers(ownerId: string, ownerType: "quote" | "booking", ages: number[]): Promise<void> {
    if (ownerType === "quote") {
      await db.delete(passengers).where(and(eq(passengers.quote_id, ownerId), eq(passengers.type, "child")));
      if (ages.length > 0) {
        await db.insert(passengers).values(ages.map(age => ({ quote_id: ownerId, type: "child", age })));
      }
    } else {
      await db.delete(passengers).where(and(eq(passengers.booking_id, ownerId), eq(passengers.type, "child")));
      if (ages.length > 0) {
        await db.insert(passengers).values(ages.map(age => ({ booking_id: ownerId, type: "child", age })));
      }
    }
  },

  async upsertFlightByType(quoteId: string, flightType: string, data: Partial<InsertQuoteFlight>, legOrder: number = 0): Promise<QuoteFlight> {
    const converted = convertFlightDates(data as Record<string, unknown>) as Partial<InsertQuoteFlight>;
    const [existing] = await db.select().from(quote_flights)
      .where(and(eq(quote_flights.quote_id, quoteId), eq(quote_flights.flight_type, flightType), eq(quote_flights.leg_order, legOrder)))
      .limit(1);

    if (existing) {
      const [result] = await db.update(quote_flights).set({ ...converted, leg_order: legOrder }).where(eq(quote_flights.id, existing.id)).returning();
      return result;
    } else {
      const [result] = await db.insert(quote_flights).values({ ...converted, quote_id: quoteId, flight_type: flightType, leg_order: legOrder }).returning();
      return result;
    }
  },

  async replaceConnectingLegs(quoteId: string, flightType: string, legs: Partial<InsertQuoteFlight>[]): Promise<QuoteFlight[]> {
    return db.transaction(async (tx) => {
      await tx.delete(quote_flights)
        .where(sql`${quote_flights.quote_id} = ${quoteId} AND ${quote_flights.flight_type} = ${flightType} AND ${quote_flights.leg_order} > 0`);

      if (legs.length === 0) return [];

      const rows = legs.map((leg, i) => ({
        ...(convertFlightDates(leg as Record<string, unknown>) as Partial<InsertQuoteFlight>),
        quote_id: quoteId,
        flight_type: flightType,
        leg_order: i + 1,
      }));
      return tx.insert(quote_flights).values(rows).returning();
    });
  },

  /** Removes every flight row of one direction (leg 0 and all connecting legs). */
  async deleteFlightsByType(quoteId: string, flightType: "outbound" | "inbound"): Promise<void> {
    await db.delete(quote_flights).where(and(eq(quote_flights.quote_id, quoteId), eq(quote_flights.flight_type, flightType)));
  },

  /** Removes the primary accommodation row only; extra accommodations stay. */
  async deletePrimaryAccommodation(quoteId: string): Promise<void> {
    await db.delete(quote_accomodation).where(and(eq(quote_accomodation.quote_id, quoteId), eq(quote_accomodation.is_primary, true)));
  },

  async upsertPrimaryAccommodation(quoteId: string, data: Partial<InsertQuoteAccomodation>): Promise<QuoteAccomodation> {
    const converted = convertAccommodationDates(data as Record<string, unknown>) as Partial<InsertQuoteAccomodation>;
    const [existing] = await db.select().from(quote_accomodation)
      .where(and(eq(quote_accomodation.quote_id, quoteId), eq(quote_accomodation.is_primary, true)))
      .limit(1);

    if (existing) {
      const [result] = await db.update(quote_accomodation).set(converted).where(eq(quote_accomodation.id, existing.id)).returning();
      return result;
    } else {
      const [result] = await db.insert(quote_accomodation).values({ ...converted, quote_id: quoteId, is_primary: true }).returning();
      return result;
    }
  },

  /** Saves the quote's cruise section; returns the ids of any cruise-extra catalogue rows it created. */
  async upsertCruise(quoteId: string, data: Record<string, unknown>): Promise<string[]> {
    const values = {
      cruise_line: (data.cruiseLine as string) || null,
      ship: (data.shipName as string) || null,
      cruise_date: (data.cruiseDate as string) || null,
      cabin_type: (data.cabinType as string) || null,
      cabin_number: (data.cabinNumber as string) || null,
      embarkation: (data.embarkation as string) || null,
      debarkation: (data.debarkation as string) || null,
      cruise_name: (data.cruiseTitle as string) || null,
      tour_operator_id: (data.tourOperatorId as string) || null,
      pre_cruise_stay: Number(data.preCruiseStay) || 0,
      post_cruise_stay: Number(data.postCruiseStay) || 0,
    };

    const [existing] = await db.select().from(quote_cruise).where(eq(quote_cruise.quote_id, quoteId)).limit(1);
    let cruiseRow;
    if (existing) {
      [cruiseRow] = await db.update(quote_cruise).set(values).where(eq(quote_cruise.id, existing.id)).returning();
    } else {
      [cruiseRow] = await db.insert(quote_cruise)
        .values({ ...values, quote_id: quoteId })
        .returning();
    }

    const cruiseId = cruiseRow.id;
    // Catalogue rows this save created; the service records them in the catalogue history.
    const createdExtraIds: string[] = [];

    await db.transaction(async (tx) => {
      // Replace the per-quote day-by-day itinerary snapshot.
      const itinerary = Array.isArray(data.cruiseItinerary) ? (data.cruiseItinerary as Array<Record<string, unknown>>) : undefined;
      if (itinerary !== undefined) {
        await tx.delete(quote_cruise_itinerary).where(eq(quote_cruise_itinerary.quote_cruise_id, cruiseId));
        const itineraryRows = itinerary
          .map((d) => {
            const dayNo = Number(d.day ?? d.day_number);
            if (!Number.isFinite(dayNo)) return null;
            return {
              quote_cruise_id: cruiseId,
              day_number: dayNo,
              description: (d.description as string) || null,
              sub_description: (d.subDescription as string) || (d.sub_description as string) || null,
            };
          })
          .filter((r): r is NonNullable<typeof r> => r !== null);
        if (itineraryRows.length > 0) {
          await tx.insert(quote_cruise_itinerary).values(itineraryRows);
        }
      }

      // Cruise extras: comma-separated free text → find-or-create catalog items, then re-link.
      if (data.cruiseExtras !== undefined) {
        await tx.delete(quote_cruise_item_extra).where(eq(quote_cruise_item_extra.quote_cruise_id, cruiseId));
        const names = String(data.cruiseExtras || "")
          .split(",")
          .map((n) => n.trim())
          .filter((n) => n.length > 0);

        if (names.length > 0) {
          // Resolve all existing catalog items in one query.
          const existingExtras = await tx
            .select({ id: cruise_extra_item.id, name: cruise_extra_item.name })
            .from(cruise_extra_item)
            .where(inArray(cruise_extra_item.name, names));

          const existingByName = new Map(existingExtras.map((e) => [e.name?.toLowerCase() ?? '', e.id]));

          // Insert any missing catalog items one-by-one (they are rare; names are unique).
          const extraIds: string[] = [];
          for (const name of names) {
            const existing = existingByName.get(name.toLowerCase());
            if (existing) {
              extraIds.push(existing);
            } else {
              const [created] = await tx.insert(cruise_extra_item).values({ name }).returning();
              extraIds.push(created.id);
              createdExtraIds.push(created.id);
            }
          }

          // Bulk-insert the link rows.
          await tx.insert(quote_cruise_item_extra).values(
            extraIds.map((extraId) => ({ quote_cruise_id: cruiseId, cruise_extra_id: extraId })),
          );
        }
      }
    });
    return createdExtraIds;
  },

  async removeFlightsByQuote(quoteId: string): Promise<void> {
    await db.delete(quote_flights).where(eq(quote_flights.quote_id, quoteId));
  },

  async removeAccommodationsByQuote(quoteId: string): Promise<void> {
    await db.delete(quote_accomodation).where(eq(quote_accomodation.quote_id, quoteId));
  },

  async saveImagesToAccommodation(accommodationId: string, imageUrls: string[]): Promise<void> {
    if (imageUrls.length === 0) return;
    await db.insert(accommodation_images)
      .values(imageUrls.map((url) => ({ accommodation_id: accommodationId, image_url: url })))
      .onConflictDoNothing();
  },

  async saveImagesToLodge(lodgeId: string, imageUrls: string[]): Promise<void> {
    if (imageUrls.length === 0) return;
    await db.insert(lodge_images)
      .values(imageUrls.map((url) => ({ lodge_id: lodgeId, image_url: url })))
      .onConflictDoNothing();
  },

  async replaceTransfers(quoteId: string, transfers: Array<Record<string, unknown>>): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(quote_transfers).where(eq(quote_transfers.quote_id, quoteId));
      if (transfers.length === 0) return;
      await tx.insert(quote_transfers).values(
        transfers.map((t) => ({
          quote_id: quoteId,
          booking_ref: (t.booking_ref as string) || null,
          tour_operator_id: (t.tour_operator_id as string) || null,
          pick_up_location: (t.pick_up_location as string) || null,
          drop_off_location: (t.drop_off_location as string) || null,
          pick_up_time: toDateOrNull(t.pick_up_time),
          drop_off_time: toDateOrNull(t.drop_off_time),
          note: (t.note as string) || null,
          cost: t.cost != null ? String(t.cost) : null,
          commission: t.commission != null ? String(t.commission) : null,
          is_included_in_package: (t.is_included_in_package as boolean) ?? true,
        }) as InsertQuoteTransfer),
      );
    });
  },

  async replaceCarHires(quoteId: string, carHires: Array<Record<string, unknown>>): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(quote_car_hire).where(eq(quote_car_hire.quote_id, quoteId));
      if (carHires.length === 0) return;
      await tx.insert(quote_car_hire).values(
        carHires.map((c) => ({
          quote_id: quoteId,
          booking_ref: (c.booking_ref as string) || null,
          tour_operator_id: (c.tour_operator_id as string) || null,
          pick_up_location: (c.pick_up_location as string) || null,
          drop_off_location: (c.drop_off_location as string) || null,
          pick_up_time: toDateOrNull(c.pick_up_time),
          drop_off_time: toDateOrNull(c.drop_off_time),
          no_of_days: (c.no_of_days as number) ?? 1,
          driver_age: (c.driver_age as number) ?? 25,
          cost: c.cost != null ? String(c.cost) : null,
          commission: c.commission != null ? String(c.commission) : null,
          is_included_in_package: (c.is_included_in_package as boolean) ?? true,
        }) as InsertQuoteCarHire),
      );
    });
  },

  async replaceAttractionTickets(quoteId: string, tickets: Array<Record<string, unknown>>): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(quote_attraction_ticket).where(eq(quote_attraction_ticket.quote_id, quoteId));
      if (tickets.length === 0) return;
      await tx.insert(quote_attraction_ticket).values(
        tickets.map((t) => ({
          quote_id: quoteId,
          booking_ref: (t.booking_ref as string) || null,
          tour_operator_id: (t.tour_operator_id as string) || null,
          ticket_type: (t.ticket_type as string) || null,
          date_of_visit: toDateOrNull(t.date_of_visit),
          number_of_tickets: (t.number_of_tickets as number) ?? 1,
          cost: t.cost != null ? String(t.cost) : null,
          commission: t.commission != null ? String(t.commission) : null,
          is_included_in_package: (t.is_included_in_package as boolean) ?? true,
        }) as InsertQuoteAttractionTicket),
      );
    });
  },

  async replaceLoungePasses(quoteId: string, passes: Array<Record<string, unknown>>): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(quote_lounge_pass).where(eq(quote_lounge_pass.quote_id, quoteId));
      if (passes.length === 0) return;
      await tx.insert(quote_lounge_pass).values(
        passes.map((p) => ({
          quote_id: quoteId,
          booking_ref: (p.booking_ref as string) || null,
          tour_operator_id: (p.tour_operator_id as string) || null,
          airport_id: (p.airport_id as string) || null,
          terminal: (p.terminal as string) || null,
          date_of_usage: toDateOrNull(p.date_of_usage),
          note: (p.note as string) || null,
          cost: p.cost != null ? String(p.cost) : null,
          commission: p.commission != null ? String(p.commission) : null,
          is_included_in_package: (p.is_included_in_package as boolean) ?? true,
        }) as InsertQuoteLoungePass),
      );
    });
  },

  async replaceAirportParkings(quoteId: string, parkings: Array<Record<string, unknown>>): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(quote_airport_parking).where(eq(quote_airport_parking.quote_id, quoteId));
      if (parkings.length === 0) return;
      await tx.insert(quote_airport_parking).values(
        parkings.map((p) => ({
          quote_id: quoteId,
          booking_ref: (p.booking_ref as string) || null,
          tour_operator_id: (p.tour_operator_id as string) || null,
          airport_id: (p.airport_id as string) || null,
          parking_type: (p.parking_type as string) || null,
          parking_date: toDateOrNull(p.parking_date),
          car_make: (p.car_make as string) || null,
          car_model: (p.car_model as string) || null,
          colour: (p.colour as string) || null,
          car_reg_number: (p.car_reg_number as string) || null,
          duration: (p.duration as string) || null,
          cost: p.cost != null ? String(p.cost) : null,
          commission: p.commission != null ? String(p.commission) : null,
          is_included_in_package: (p.is_included_in_package as boolean) ?? true,
        }) as InsertQuoteAirportParking),
      );
    });
  },

  async replaceExtraAccommodations(quoteId: string, accomms: Array<Record<string, unknown>>): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(quote_accomodation)
        .where(and(eq(quote_accomodation.quote_id, quoteId), eq(quote_accomodation.is_primary, false)));
      if (accomms.length === 0) return;
      await tx.insert(quote_accomodation).values(
        accomms.map((a) => {
          const converted = convertAccommodationDates(a) as Partial<InsertQuoteAccomodation>;
          return {
            ...converted,
            quote_id: quoteId,
            is_primary: false,
            booking_ref: (a.booking_ref as string) || null,
            tour_operator_id: (a.tour_operator_id as string) || null,
            accomodation_id: (a.accomodation_id as string) || null,
            board_basis_id: (a.board_basis_id as string) || null,
            room_type: (a.room_type as string) || null,
            no_of_nights: (a.no_of_nights as number) ?? 0,
            cost: a.cost != null ? String(a.cost) : null,
            commission: a.commission != null ? String(a.commission) : null,
            is_included_in_package: (a.is_included_in_package as boolean) ?? true,
          } as InsertQuoteAccomodation;
        }),
      );
    });
  },

  async findRecentClientEngagement(opts: {
    /** The caller's scope: org, own shop for agents / branch managers (nothing with no shop) and the partition. */
    scope: ScopeOrTrusted;
    userId?: string | null;
    limit?: number;
    /** Keep only quotes whose latest view is >= this instant. */
    viewedFrom?: Date;
    /** Keep only quotes whose latest view is < this instant. */
    viewedBefore?: Date;
  }) {
    const { scope, userId, limit = 10, viewedFrom, viewedBefore } = opts;
    const lastViewed = sql`max(${quoteViewsTable.viewedAt})`;
    // viewed_at is timestamptz, so comparing against UTC ISO instants is exact.
    const havingParts: SQL[] = [];
    if (viewedFrom) havingParts.push(sql`${lastViewed} >= ${viewedFrom.toISOString()}::timestamptz`);
    if (viewedBefore) havingParts.push(sql`${lastViewed} < ${viewedBefore.toISOString()}::timestamptz`);
    // Include public-link views (viewerName IS NULL) too — anonymous views still
    // represent client engagement and must bump the quote up the recency list.
    // The frontend already handles null viewerName.
    const whereParts: SQL[] = [...buildTransactionScopeConds(scope)];
    if (userId) whereParts.push(eq(transaction.user_id, userId));

    const grouped = await db
      .select({
        quoteId: quoteViewsTable.quoteId,
        lastViewedAt: sql<Date>`${lastViewed}`,
        quoteTitle: quote.title,
        destinationName: destination.name,
        countryName: country.country_name,
        clientId: transaction.client_id,
        clientFirstName: clientTable.firstName,
        clientSurename: clientTable.surename,
        // Deal-level: a booking row exists for this quote's deal (bookings are hard-deleted, so no soft-delete filter).
        booked: sql<boolean>`exists (select 1 from ${booking} where ${booking.transaction_id} = ${transaction.id})`,
      })
      .from(quoteViewsTable)
      .innerJoin(quote, eq(quote.id, quoteViewsTable.quoteId))
      .innerJoin(transaction, eq(transaction.id, quote.transaction_id))
      .leftJoin(clientTable, eq(clientTable.id, transaction.client_id))
      .leftJoin(quote_accomodation, and(eq(quote_accomodation.quote_id, quote.id), eq(quote_accomodation.is_primary, true)))
      .leftJoin(accomodation_list, eq(accomodation_list.id, quote_accomodation.accomodation_id))
      .leftJoin(resorts, eq(resorts.id, accomodation_list.resorts_id))
      .leftJoin(destination, eq(destination.id, resorts.destination_id))
      .leftJoin(country, eq(country.id, destination.country_id))
      .where(and(...whereParts))
      .groupBy(
        quoteViewsTable.quoteId,
        transaction.id,
        quote.title,
        destination.name,
        country.country_name,
        transaction.client_id,
        clientTable.firstName,
        clientTable.surename,
      )
      .having(havingParts.length ? and(...havingParts) : undefined)
      .orderBy(desc(lastViewed))
      .limit(limit);

    if (grouped.length === 0) return [];

    const quoteIds = grouped.map((g) => g.quoteId);
    const allViews = await db
      .select({
        quoteId: quoteViewsTable.quoteId,
        viewedAt: quoteViewsTable.viewedAt,
        viewerName: quoteViewsTable.viewerName,
        deviceType: quoteViewsTable.deviceType,
        browser: quoteViewsTable.browser,
      })
      .from(quoteViewsTable)
      .where(inArray(quoteViewsTable.quoteId, quoteIds))
      .orderBy(desc(quoteViewsTable.viewedAt));

    const viewsByQuote = new Map<string, typeof allViews>();
    for (const v of allViews) {
      const list = viewsByQuote.get(v.quoteId) ?? [];
      list.push(v);
      viewsByQuote.set(v.quoteId, list);
    }

    return grouped.map((g) => {
      const views = viewsByQuote.get(g.quoteId) ?? [];
      return {
        quoteId: g.quoteId,
        quoteTitle: g.quoteTitle || g.destinationName || g.countryName || "Quote",
        clientId: g.clientId,
        clientName: [g.clientFirstName, g.clientSurename].filter((v) => v && v !== "NULL").join(" ").trim() || "Unknown",
        // Count every view from the join-free views list so the badge matches the
        // expanded view list exactly (not count(*) on the joined query, which
        // multiplied per accommodation/destination row).
        clientViewCount: views.length,
        lastViewedAt: g.lastViewedAt,
        booked: g.booked === true,
        views,
      };
    });
  },
};
