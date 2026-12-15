import { db } from "../../config/database";
import { notTestDealCond } from "../../utils/live-booking";
import { publicClientColumns } from "../neon-client/neon-client.serializer";
import { transaction, tickets, enquiry_table, quote, booking, clientTable, user, enquiry_destination, enquiry_resorts, enquiry_accomodation, enquiry_board_basis, enquiry_departure_airport, enquiry_passenger, destination, package_type, deal_images, quoteImages, bookingImages, accommodation_images, lodge_images, booking_accomodation, booking_flights, booking_transfers, booking_car_hire, booking_attraction_ticket, booking_lounge_pass, booking_airport_parking, park, quote_accomodation, accomodation_list, board_basis, room_type, quote_flights, airport, tour_operator, resorts, country, quote_transfers, quote_car_hire, quote_attraction_ticket, quote_lounge_pass, quote_airport_parking, notes, tasks, favorites } from "@shared/schema";
import type { Transaction, TaskPriority, InsertTransaction, InsertEnquiryTable, InsertQuote, InsertBooking, InsertQuoteFlight, InsertQuoteAccomodation, InsertBookingFlight, InsertBookingAccomodation } from "@shared/schema";
import { tourOperatorFields } from "./tour-operator-fields";
import { eq, desc, and, sql, inArray, count, or, lt, lte, isNull, gte, getTableColumns, type SQL, type Column } from "drizzle-orm";
import { randomUUID } from "crypto";
import { lostAtPatch } from "../../utils/lost-at";
import type { Scope } from "../../utils/scope";
import { buildTransactionRecordScopeConds, buildTransactionScopeConds } from "../../utils/scope-conditions";
import type { NextTask, PipelineCandidateItem, PipelineFilters, PipelineQuickCounts, PipelineSqlSort, PipelineTotals } from "./transaction.types";
import { fetchServiceCommissionMaps } from "./service-commission.repository";
import { fetchExtrasTotalMaps } from "./extras-total.repository";
import { deletedClientIds } from "./client-deleted-flag";
import { dealProfitExpr, dealValueExpr, pipelineFilterConds, quickCond, sortExpr } from "./transaction-pipeline.sql";

interface ConnectingLeg extends Partial<InsertQuoteFlight> {}
interface BookingConnectingLeg extends Partial<InsertBookingFlight> {}

interface CreateTransactionWithQuoteInput {
  transactionData: InsertTransaction;
  quoteFields: Partial<InsertQuote> & { lodge_id?: string | null };
  outboundFlight?: Partial<InsertQuoteFlight> | null;
  inboundFlight?: Partial<InsertQuoteFlight> | null;
  outboundConnectingLegs?: ConnectingLeg[];
  inboundConnectingLegs?: ConnectingLeg[];
  primaryAccommodation?: (Partial<InsertQuoteAccomodation> & { accomodation_id?: string | null }) | null;
  images?: string[];
  scope: Scope;
}

export interface CreateTransactionWithEnquiryInput {
  transactionData: InsertTransaction;
  enquiryFields: Omit<InsertEnquiryTable, "transaction_id">;
  destinations?: string[];
  resorts?: string[];
  accommodations?: string[];
  boardBases?: string[];
  departureAirports?: string[];
  passengers?: Array<{ type: string; age: number }>;
  /** Already sanitised note bodies. */
  notes?: Array<{ content: string; agent_id: string | null }>;
  scope: Scope;
}

interface CreateTransactionWithBookingInput {
  transactionData: InsertTransaction;
  bookingFields: Partial<InsertBooking> & { lodge_id?: string | null };
  outboundFlight?: Partial<InsertBookingFlight> | null;
  inboundFlight?: Partial<InsertBookingFlight> | null;
  outboundConnectingLegs?: BookingConnectingLeg[];
  inboundConnectingLegs?: BookingConnectingLeg[];
  primaryAccommodation?: (Partial<InsertBookingAccomodation> & { accomodation_id?: string | null }) | null;
  images?: string[];
  scope: Scope;
}

// package_type is small, near-static lookup data. The pipeline board enriches
// four columns per load (each calling enrich), so re-reading the whole table
// every time is wasted work. Cache it process-wide with a short TTL.
let packageTypeCache: { at: number; map: Map<string, string> } | null = null;
const PACKAGE_TYPE_TTL_MS = 5 * 60 * 1000;

async function getPackageTypeMap(): Promise<Map<string, string>> {
  const now = Date.now();
  if (packageTypeCache && now - packageTypeCache.at < PACKAGE_TYPE_TTL_MS) {
    return packageTypeCache.map;
  }
  const rows = await db.select().from(package_type);
  const map = new Map<string, string>(rows.map((pt) => [pt.id, pt.name]));
  packageTypeCache = { at: now, map };
  return map;
}

// Columns a request body may never set when a deal is created: ids and parents, deletion and acceptance stamps,
// share tokens, the free-quote flag and portal switches. Everything else that is a real column is kept.
const PROTECTED_ENQUIRY_COLUMNS: ReadonlySet<string> = new Set(["id", "transaction_id", "deleted_by", "deleted_at", "deletion_code", "date_created", "is_active"]);
const PROTECTED_QUOTE_COLUMNS: ReadonlySet<string> = new Set([
  "id", "transaction_id", "deal_id", "deleted_by", "deleted_by_v2", "deleted_at", "deletion_code", "isFreeQuote", "quote_token",
  "quote_sent_at", "quote_sent_via", "accepted_at", "accepted_by", "date_created", "parent_quote_id", "portal_added_at", "show_on_portal", "is_featured",
]);
const PROTECTED_BOOKING_COLUMNS: ReadonlySet<string> = new Set(["id", "transaction_id", "quote_id", "deleted_by", "deleted_by_user", "deleted_at", "deletion_code", "date_created"]);

/** The values of `table`'s own columns, minus the protected ones (a whitelist built from the table definition). */
export function pickCreateColumns(table: Parameters<typeof getTableColumns>[0], values: object, protectedKeys: ReadonlySet<string>): Record<string, unknown> {
  const columns = Object.keys(getTableColumns(table));
  const source = values as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of columns) {
    if (!protectedKeys.has(key) && source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

function hasFlightData(leg: Partial<InsertQuoteFlight> | Partial<InsertBookingFlight> | null | undefined): boolean {
  if (!leg) return false;
  return Boolean(
    (leg as any).departing_airport_id ||
    (leg as any).arrival_airport_id ||
    (leg as any).departure_date_time ||
    (leg as any).arrival_date_time ||
    (leg as any).flight_number,
  );
}

function buildTxnScopeConds(scope?: Scope, branchOverride?: string): SQL[] {
  if (!scope) return [];
  // Org, shop pin (agents and branch managers: own shop plus own legacy deals, nothing with no shop) and the
  // shop/homeworker partition all come from the shared helper.
  const conds = buildTransactionScopeConds(scope);
  // Admins may narrow to one branch; branch users are pinned to their own shop, so any override is ignored for
  // them. For org_admin the org condition already prevents cross-org access if a foreign branch id is supplied.
  if (branchOverride && (scope.orgRole === "platform_admin" || scope.orgRole === "org_admin")) {
    conds.push(eq(transaction.branch_id, branchOverride));
  }
  return conds;
}

async function enrichTransactions(txns: Transaction[]) {
  if (txns.length === 0) return [];
  const txnIds = txns.map(t => t.id);
  const clientIds = Array.from(new Set(txns.map(t => t.client_id).filter((id): id is string => !!id)));

  const [allEnquiries, allQuotes, allBookings, allPackageTypes, allClients] = await Promise.all([
    // Enquiry rows plus their departure airport codes ("NCL, MAN") for the client page holidays rail.
    db.select({
      ...getTableColumns(enquiry_table),
      departing_airport_code: sql<string | null>`(
      SELECT STRING_AGG(airport_table.airport_code, ', ' ORDER BY airport_table.airport_code)
      FROM enquiry_departure_airport
      JOIN airport_table ON enquiry_departure_airport.airport_id = airport_table.id
      WHERE enquiry_departure_airport.enquiry_id = enquiry_table.id
    )`,
    }).from(enquiry_table).where(and(inArray(enquiry_table.transaction_id, txnIds), isNull(enquiry_table.deleted_at))),
    // Full quote rows plus the display joins the client-details panels need
    // (destination / operator / departing airport) — same scalar-subquery
    // pattern as enrichTransactionsLightweight below.
    db.select({
      ...getTableColumns(quote),
      destination_name: sql<string | null>`(
      SELECT d.name FROM quote_accomodation qa
      JOIN accomodation_list_table al ON qa.accomodation_id = al.id
      JOIN resorts_table r ON al.resorts_id = r.id
      JOIN destination_table d ON r.destination_id = d.id
      WHERE qa.quote_id = quote_table.id
      ORDER BY qa.is_primary DESC NULLS LAST
      LIMIT 1
    )`,
      main_tour_operator_name: sql<string | null>`(
      SELECT tour_operator_table.name FROM tour_operator_table
      WHERE tour_operator_table.id = quote_table.main_tour_operator_id
    )`,
      main_tour_operator_logo_url: sql<string | null>`(
      SELECT tour_operator_table.logo_url FROM tour_operator_table
      WHERE tour_operator_table.id = quote_table.main_tour_operator_id
    )`,
      departing_airport_name: sql<string | null>`(
      SELECT airport_table.airport_name
      FROM quote_flights
      LEFT JOIN airport_table ON quote_flights.departing_airport_id = airport_table.id
      WHERE quote_flights.quote_id = quote_table.id
      ORDER BY quote_flights.departure_date_time ASC
      LIMIT 1
    )`,
      departing_airport_code: sql<string | null>`(
      SELECT airport_table.airport_code
      FROM quote_flights
      LEFT JOIN airport_table ON quote_flights.departing_airport_id = airport_table.id
      WHERE quote_flights.quote_id = quote_table.id
      ORDER BY quote_flights.departure_date_time ASC
      LIMIT 1
    )`,
    }).from(quote).where(and(inArray(quote.transaction_id, txnIds), isNull(quote.deleted_at))),
    // Booking rows plus the operator display joins the client-details panels
    // need — same scalar-subquery pattern as the quotes select above.
    db.select({
      ...getTableColumns(booking),
      main_tour_operator_name: sql<string | null>`(
      SELECT tour_operator_table.name FROM tour_operator_table
      WHERE tour_operator_table.id = booking_table.main_tour_operator_id
    )`,
      main_tour_operator_logo_url: sql<string | null>`(
      SELECT tour_operator_table.logo_url FROM tour_operator_table
      WHERE tour_operator_table.id = booking_table.main_tour_operator_id
    )`,
      departing_airport_code: sql<string | null>`(
      SELECT airport_table.airport_code
      FROM booking_flights
      LEFT JOIN airport_table ON booking_flights.departing_airport_id = airport_table.id
      WHERE booking_flights.booking_id = booking_table.id
      ORDER BY booking_flights.departure_date_time ASC
      LIMIT 1
    )`,
    }).from(booking).where(inArray(booking.transaction_id, txnIds)),
    getPackageTypeMap(),
    clientIds.length > 0
      ? db.select({
          id: clientTable.id,
          title: clientTable.title,
          firstName: clientTable.firstName,
          surename: clientTable.surename,
        }).from(clientTable).where(inArray(clientTable.id, clientIds))
      : Promise.resolve([] as Array<{ id: string; title: string | null; firstName: string | null; surename: string | null }>),
  ]);

  const clientMap = new Map<string, { id: string; title: string | null; firstName: string | null; surename: string | null; name: string }>();
  for (const c of allClients) {
    const title = c.title && c.title !== "NULL" ? c.title : "";
    const name = [title, c.firstName, c.surename].filter(Boolean).join(" ");
    clientMap.set(c.id, { ...c, name });
  }

  const packageTypeMap = allPackageTypes;

  const enquiryIds = allEnquiries.map(e => e.id);
  let allDestinations: any[] = [];
  if (enquiryIds.length > 0) {
    allDestinations = await db.select({
      enquiry_id: enquiry_destination.enquiry_id,
      destination_id: enquiry_destination.destination_id,
      name: sql<string>`COALESCE(${destination.name}, ${park.name})`,
      country_id: destination.country_id,
    }).from(enquiry_destination)
      .leftJoin(destination, eq(enquiry_destination.destination_id, destination.id))
      .leftJoin(park, eq(enquiry_destination.destination_id, park.id))
      .where(inArray(enquiry_destination.enquiry_id, enquiryIds));
  }

  const quoteIds = allQuotes.map(q => q.id);
  const bookingIds = allBookings.map(b => b.id);
  const lodgeIds = allBookings.map(b => b.lodge_id).filter((id): id is string => id !== null);
  const ownerIds = [...quoteIds, ...bookingIds];
  let allDealImages: any[] = [];
  let allQuoteImages: any[] = [];
  let allBookingImages: any[] = [];
  let allAccomImages: any[] = [];
  let allLodgeImages: any[] = [];
  const fetchPromises: Promise<any>[] = [];
  if (ownerIds.length > 0) {
    fetchPromises.push(db.select().from(deal_images).where(inArray(deal_images.owner_id, ownerIds)).then(r => { allDealImages = r; }));
  }
  if (quoteIds.length > 0) {
    fetchPromises.push(db.select().from(quoteImages).where(inArray(quoteImages.quoteId, quoteIds)).then(r => { allQuoteImages = r; }));
  }
  if (bookingIds.length > 0) {
    fetchPromises.push(db.select().from(bookingImages).where(inArray(bookingImages.bookingId, bookingIds)).then(r => { allBookingImages = r; }));
  }
  if (bookingIds.length > 0) {
    fetchPromises.push(
      db.select({ booking_id: booking_accomodation.booking_id, id: accommodation_images.id, accommodation_id: accommodation_images.accommodation_id, image_url: accommodation_images.image_url, isPrimary: accommodation_images.isPrimary })
        .from(accommodation_images)
        .innerJoin(booking_accomodation, and(eq(booking_accomodation.accomodation_id, accommodation_images.accommodation_id), inArray(booking_accomodation.booking_id, bookingIds)))
        .then(r => { allAccomImages = r; })
    );
  }
  if (lodgeIds.length > 0) {
    fetchPromises.push(db.select({ id: lodge_images.id, lodge_id: lodge_images.lodge_id, image_url: lodge_images.image_url, isPrimary: lodge_images.isPrimary }).from(lodge_images).where(inArray(lodge_images.lodge_id, lodgeIds)).then(r => { allLodgeImages = r; }));
  }
  // All fetches settle together so a failure in one cannot leave another as an unhandled rejection.
  const [serviceCommissions, extrasTotals] = await Promise.all([
    fetchServiceCommissionMaps(quoteIds, bookingIds),
    fetchExtrasTotalMaps(quoteIds, bookingIds),
    ...fetchPromises,
  ]);
  const { quoteMap: quoteServiceCommissionMap, bookingMap: bookingServiceCommissionMap } = serviceCommissions;
  const { quoteMap: quoteExtrasTotalMap, bookingMap: bookingExtrasTotalMap } = extrasTotals;

  const enquiryMap = new Map<string, any>();
  for (const enq of allEnquiries) {
    const destinations = allDestinations.filter(d => d.enquiry_id === enq.id);
    enquiryMap.set(enq.transaction_id, { ...enq, destinations, holiday_type_name: packageTypeMap.get(enq.holiday_type_id) || null });
  }

  const quotesMap = new Map<string, any[]>();
  for (const q of allQuotes) {
    const quoteImgs = allQuoteImages.filter(qi => qi.quoteId === q.id).map((qi: any) => ({ id: qi.id, owner_id: qi.quoteId, image_url: qi.url, isPrimary: qi.isPrimary }));
    // Prefer the quote's own images; fall back to legacy deal_images only when none exist.
    const images = quoteImgs.length > 0
      ? quoteImgs
      : allDealImages.filter(img => img.owner_id === q.id);
    const entry = {
      ...q,
      holiday_type_name: packageTypeMap.get(q.holiday_type_id) || q.holiday_type_id,
      images,
      service_commission: quoteServiceCommissionMap.get(q.id) || 0,
      extras_total: quoteExtrasTotalMap.get(q.id) || 0,
    };
    if (!quotesMap.has(q.transaction_id)) quotesMap.set(q.transaction_id, []);
    quotesMap.get(q.transaction_id)!.push(entry);
  }

  const bookingMap = new Map<string, any>();
  for (const b of allBookings) {
    const seen = new Set<string>();
    const images: any[] = [];
    const bookingImgs = allBookingImages
      .filter(bi => bi.bookingId === b.id)
      .map((bi: any) => ({ id: bi.id, owner_id: bi.bookingId, image_url: bi.url, isPrimary: bi.isPrimary, s3Key: null }));
    // Prefer the booking's own images; fall back to legacy deal_images only when none exist.
    const ownImgs = bookingImgs.length > 0
      ? bookingImgs
      : allDealImages.filter(img => img.owner_id === b.id);
    for (const img of ownImgs) {
      const url = img.image_url || '';
      if (url && !seen.has(url)) { seen.add(url); images.push(img); }
    }
    for (const img of allAccomImages.filter(img => img.booking_id === b.id)) {
      const url = img.image_url || '';
      if (url && !seen.has(url)) { seen.add(url); images.push({ id: img.id, image_url: url, isPrimary: img.isPrimary, owner_id: img.accommodation_id, s3Key: null }); }
    }
    if (b.lodge_id) {
      for (const img of allLodgeImages.filter((img: any) => img.lodge_id === b.lodge_id)) {
        const url = img.image_url || '';
        if (url && !seen.has(url)) { seen.add(url); images.push({ id: img.id, image_url: url, isPrimary: img.isPrimary, owner_id: img.lodge_id, s3Key: null }); }
      }
    }
    bookingMap.set(b.transaction_id, {
      ...b,
      holiday_type_name: packageTypeMap.get(b.holiday_type_id) || b.holiday_type_id,
      images,
      service_commission: bookingServiceCommissionMap.get(b.id) || 0,
      extras_total: bookingExtrasTotalMap.get(b.id) || 0,
    });
  }

  return txns.map(txn => {
    const enquiry = txn.status === "on_enquiry" ? (enquiryMap.get(txn.id) || null) : null;
    const quotes = quotesMap.get(txn.id) || [];
    const bookingEntry = bookingMap.get(txn.id) || null;
    const holiday_type_name = enquiry?.holiday_type_name || quotes[0]?.holiday_type_name || bookingEntry?.holiday_type_name || null;
    const client = txn.client_id ? clientMap.get(txn.client_id) ?? null : null;
    return { ...txn, holiday_type_name, enquiry, quotes, booking: bookingEntry, client };
  });
}

async function enrichTransactionsLightweight(txns: Transaction[], options?: { includeLost?: boolean }) {
  if (txns.length === 0) return [];
  const txnIds = txns.map(t => t.id);
  const userIds = Array.from(new Set(txns.map(t => t.user_id).filter(Boolean))) as string[];
  const clientIds = Array.from(new Set(txns.map(t => t.client_id).filter(Boolean))) as string[];
  // The `lost` pipeline column deliberately surfaces lost quotes (unlike every
  // other column). Default false preserves today's exclude-lost behaviour.
  const quoteLostCond = options?.includeLost ? sql`TRUE` : sql`(${quote.quote_status} IS NULL OR ${quote.quote_status} != 'lost')`;

  const [allEnquiries, allQuotes, allBookings, allPackageTypes, allUsers, allClients, allQuoteVariants] = await Promise.all([
    db.select({ id: enquiry_table.id, transaction_id: enquiry_table.transaction_id, title: enquiry_table.title, travel_date: enquiry_table.travel_date, budget: enquiry_table.budget, no_of_nights: enquiry_table.no_of_nights, adults: enquiry_table.adults, children: enquiry_table.children, infants: enquiry_table.infants, holiday_type_id: enquiry_table.holiday_type_id, status: enquiry_table.status, date_created: enquiry_table.date_created, date_expiry: enquiry_table.date_expiry, is_future_deal: enquiry_table.is_future_deal, future_deal_date: enquiry_table.future_deal_date, destination_name: sql<string | null>`(
      SELECT d.name FROM enquiry_destination ed
      JOIN destination_table d ON ed.destination_id = d.id
      WHERE ed.enquiry_id = enquiry_table.id
      LIMIT 1
    )` }).from(enquiry_table).where(and(inArray(enquiry_table.transaction_id, txnIds), isNull(enquiry_table.deleted_at))),
    db.select({ id: quote.id, transaction_id: quote.transaction_id, title: quote.title, travel_date: quote.travel_date, num_of_nights: quote.num_of_nights, adult: quote.adult, child: quote.child, infant: quote.infant, sales_price: quote.sales_price, package_commission: quote.package_commission, holiday_type_id: quote.holiday_type_id, quote_status: quote.quote_status, isQuoteCopy: quote.isQuoteCopy, date_created: quote.date_created, date_expiry: quote.date_expiry, is_future_deal: quote.is_future_deal, future_deal_date: quote.future_deal_date, discounts: quote.discounts, service_charge: quote.service_charge, destination_name: sql<string | null>`(
      SELECT d.name FROM quote_accomodation qa
      JOIN accomodation_list_table al ON qa.accomodation_id = al.id
      JOIN resorts_table r ON al.resorts_id = r.id
      JOIN destination_table d ON r.destination_id = d.id
      WHERE qa.quote_id = quote_table.id
      ORDER BY qa.is_primary DESC NULLS LAST
      LIMIT 1
    )`, departing_airport_code: sql<string | null>`(
      SELECT airport_table.airport_code
      FROM quote_flights
      LEFT JOIN airport_table ON quote_flights.departing_airport_id = airport_table.id
      WHERE quote_flights.quote_id = quote_table.id
      ORDER BY quote_flights.departure_date_time ASC
      LIMIT 1
    )`, main_tour_operator_name: sql<string | null>`(
      SELECT tour_operator_table.name FROM tour_operator_table
      WHERE tour_operator_table.id = quote_table.main_tour_operator_id
    )`, main_tour_operator_logo_url: sql<string | null>`(
      SELECT tour_operator_table.logo_url FROM tour_operator_table
      WHERE tour_operator_table.id = quote_table.main_tour_operator_id
    )` }).from(quote).where(and(inArray(quote.transaction_id, txnIds), sql`(${quote.isFreeQuote} IS NOT TRUE)`, sql`(${quote.isQuoteCopy} IS NOT TRUE)`, quoteLostCond, isNull(quote.deleted_at))).orderBy(quote.date_created),
    db.select({ id: booking.id, transaction_id: booking.transaction_id, title: booking.title, travel_date: booking.travel_date, adult: booking.adult, child: booking.child, infant: booking.infant, sales_price: booking.sales_price, package_commission: booking.package_commission, holiday_type_id: booking.holiday_type_id, hays_ref: booking.hays_ref, supplier_ref: booking.supplier_ref, booking_status: booking.booking_status, discounts: booking.discounts, service_charge: booking.service_charge, date_created: booking.date_created, destination_name: sql<string | null>`(
      SELECT d.name FROM booking_accomodation ba
      JOIN accomodation_list_table al ON ba.accomodation_id = al.id
      JOIN resorts_table r ON al.resorts_id = r.id
      JOIN destination_table d ON r.destination_id = d.id
      WHERE ba.booking_id = booking_table.id
      ORDER BY ba.is_primary DESC NULLS LAST, ba.id
      LIMIT 1
    )`, main_tour_operator_name: sql<string | null>`(
      SELECT tour_operator_table.name FROM tour_operator_table
      WHERE tour_operator_table.id = booking_table.main_tour_operator_id
    )`, main_tour_operator_logo_url: sql<string | null>`(
      SELECT tour_operator_table.logo_url FROM tour_operator_table
      WHERE tour_operator_table.id = booking_table.main_tour_operator_id
    )` }).from(booking).where(inArray(booking.transaction_id, txnIds)),
    getPackageTypeMap(),
    userIds.length > 0 ? db.select({ id: user.id, firstName: user.firstName, lastName: user.lastName, name: user.name, email: user.email }).from(user).where(inArray(user.id, userIds)) : Promise.resolve([]),
    clientIds.length > 0 ? db.select({ id: clientTable.id, title: clientTable.title, firstName: clientTable.firstName, surename: clientTable.surename, phoneNumber: clientTable.phoneNumber, deletedAt: clientTable.deletedAt }).from(clientTable).where(inArray(clientTable.id, clientIds)) : Promise.resolve([]),
    // All active quotes (primary + copies) for the pipeline card duplicate badge/dropdown. Unlike allQuotes above, this does NOT exclude isQuoteCopy.
    db.select({ id: quote.id, transaction_id: quote.transaction_id, title: quote.title, isQuoteCopy: quote.isQuoteCopy, quote_status: quote.quote_status }).from(quote).where(and(inArray(quote.transaction_id, txnIds), sql`(${quote.isFreeQuote} IS NOT TRUE)`, quoteLostCond, isNull(quote.deleted_at))),
  ]);

  const userMap = new Map(allUsers.map((u: any) => [u.id, u]));
  const clientNameMap = new Map(allClients.map((c: any) => {
    const t = c.title && c.title !== "NULL" ? c.title : "";
    const name = [t, c.firstName, c.surename].filter(Boolean).join(" ").trim();
    return [c.id, name || null];
  }));
  const clientPhoneMap = new Map(allClients.map((c: any) => [c.id, c.phoneNumber || null]));
  // Soft-deleted clients keep their deals on the board; the flag lets the drawer gate "Open full deal".
  const clientDeletedSet = deletedClientIds(allClients);
  const packageTypeMap = allPackageTypes;

  const enquiryMap = new Map<string, any>();
  for (const enq of allEnquiries) {
    enquiryMap.set(enq.transaction_id, { ...enq, holiday_type_name: packageTypeMap.get(enq.holiday_type_id) || null });
  }

  const allQuoteIds = allQuotes.map(q => q.id);
  const allBookingIds = allBookings.map(b => b.id);
  const { quoteMap: quoteServiceCommissionMap, bookingMap: bookingServiceCommissionMap } =
    await fetchServiceCommissionMaps(allQuoteIds, allBookingIds);
  const { quoteMap: quoteExtrasTotalMap, bookingMap: bookingExtrasTotalMap } =
    await fetchExtrasTotalMaps(allQuoteIds, allBookingIds);

  const quotesMap = new Map<string, any[]>();
  for (const q of allQuotes) {
    const entry = {
      ...q,
      holiday_type_name: packageTypeMap.get(q.holiday_type_id) || q.holiday_type_id,
      service_commission: quoteServiceCommissionMap.get(q.id) || 0,
      extras_total: quoteExtrasTotalMap.get(q.id) || 0,
    };
    if (!quotesMap.has(q.transaction_id)) quotesMap.set(q.transaction_id, []);
    quotesMap.get(q.transaction_id)!.push(entry);
  }

  const bookingMap = new Map<string, any>();
  for (const b of allBookings) {
    bookingMap.set(b.transaction_id, {
      ...b,
      holiday_type_name: packageTypeMap.get(b.holiday_type_id) || b.holiday_type_id,
      service_commission: bookingServiceCommissionMap.get(b.id) || 0,
      extras_total: bookingExtrasTotalMap.get(b.id) || 0,
    });
  }

  const quoteVariantsMap = new Map<string, any[]>();
  for (const q of allQuoteVariants) {
    if (!quoteVariantsMap.has(q.transaction_id)) quoteVariantsMap.set(q.transaction_id, []);
    quoteVariantsMap.get(q.transaction_id)!.push({ id: q.id, title: q.title, isQuoteCopy: q.isQuoteCopy, quote_status: q.quote_status });
  }

  // last_activity_at / next_task: entityId → owning transaction, across the
  // enquiry (primary — allEnquiries is not status-filtered), the primary
  // (non-copy, non-lost-unless-includeLost) quotes, and the booking.
  const entityIdToTxnId = new Map<string, string>();
  for (const enq of allEnquiries) entityIdToTxnId.set(enq.id, enq.transaction_id);
  for (const q of allQuotes) entityIdToTxnId.set(q.id, q.transaction_id);
  for (const b of allBookings) entityIdToTxnId.set(b.id, b.transaction_id);
  const activityEntityIds = Array.from(entityIdToTxnId.keys());

  const [notesRows, taskRows] = await Promise.all([
    db.select({ transaction_id: notes.transaction_id, createdAt: notes.createdAt }).from(notes).where(inArray(notes.transaction_id, txnIds)),
    activityEntityIds.length > 0
      ? db.select({ id: tasks.id, entityId: tasks.entityId, title: tasks.title, dueDate: tasks.dueDate, completed: tasks.completed, completedAt: tasks.completedAt, createdAt: tasks.createdAt, userId: tasks.userId, priority: tasks.priority })
          .from(tasks)
          .where(and(inArray(tasks.entityId, activityEntityIds), inArray(tasks.entityType, ['enquiry', 'quote', 'booking'])))
      : Promise.resolve([] as { id: string; entityId: string | null; title: string | null; dueDate: Date | null; completed: boolean | null; completedAt: Date | null; createdAt: Date | null; userId: string | null; priority: TaskPriority }[]),
  ]);

  const notesMaxByTxn = new Map<string, number>();
  for (const n of notesRows) {
    if (!n.transaction_id || !n.createdAt) continue;
    const t = new Date(n.createdAt).getTime();
    // notes.createdAt is a string column — an unparseable value yields NaN,
    // which would later poison Math.max(...) and make `new Date(NaN).toISOString()`
    // throw, 500-ing the whole column. Skip anything that doesn't parse.
    if (!Number.isFinite(t)) continue;
    const prev = notesMaxByTxn.get(n.transaction_id);
    if (prev === undefined || t > prev) notesMaxByTxn.set(n.transaction_id, t);
  }

  // "next" ordering mirrors ORDER BY due_date ASC NULLS LAST, created_at ASC.
  const isEarlierTask = (a: typeof taskRows[number], b: typeof taskRows[number]): boolean => {
    if (a.dueDate == null && b.dueDate != null) return false;
    if (a.dueDate != null && b.dueDate == null) return true;
    if (a.dueDate != null && b.dueDate != null) {
      const ad = new Date(a.dueDate).getTime();
      const bd = new Date(b.dueDate).getTime();
      if (ad !== bd) return ad < bd;
    }
    const aCreated = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bCreated = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return aCreated < bCreated;
  };

  const taskActivityMaxByTxn = new Map<string, number>();
  const nextTaskByTxn = new Map<string, typeof taskRows[number]>();
  for (const t of taskRows) {
    const txnId = t.entityId ? entityIdToTxnId.get(t.entityId) : undefined;
    if (!txnId) continue;
    const times = [t.createdAt, t.completedAt]
      .filter((d): d is Date => !!d)
      .map(d => new Date(d).getTime())
      .filter((n) => Number.isFinite(n));
    if (times.length > 0) {
      const maxT = Math.max(...times);
      const prev = taskActivityMaxByTxn.get(txnId);
      if (prev === undefined || maxT > prev) taskActivityMaxByTxn.set(txnId, maxT);
    }
    if (t.completed !== true) {
      const existing = nextTaskByTxn.get(txnId);
      if (!existing || isEarlierTask(t, existing)) nextTaskByTxn.set(txnId, t);
    }
  }

  return txns.map(txn => {
    const enquiry = txn.status === "on_enquiry" ? (enquiryMap.get(txn.id) || null) : null;
    const quotes = quotesMap.get(txn.id) || [];
    const bookingEntry = bookingMap.get(txn.id) || null;
    const holiday_type_name = enquiry?.holiday_type_name || quotes[0]?.holiday_type_name || bookingEntry?.holiday_type_name || null;
    const assignedUser = txn.user_id ? (userMap.get(txn.user_id) || null) : null;
    const client_name = txn.client_id ? (clientNameMap.get(txn.client_id) || null) : null;
    const client_phone = txn.client_id ? (clientPhoneMap.get(txn.client_id) || null) : null;

    const txnCreatedAtMs = new Date(txn.created_at).getTime();
    const activityTimes: number[] = [];
    if (Number.isFinite(txnCreatedAtMs)) activityTimes.push(txnCreatedAtMs);
    const notesMax = notesMaxByTxn.get(txn.id);
    if (notesMax !== undefined) activityTimes.push(notesMax);
    const taskMax = taskActivityMaxByTxn.get(txn.id);
    if (taskMax !== undefined) activityTimes.push(taskMax);
    if (enquiry?.date_created) {
      const t = new Date(enquiry.date_created).getTime();
      if (Number.isFinite(t)) activityTimes.push(t);
    }
    for (const q of quotes) {
      if (q.date_created) {
        const t = new Date(q.date_created).getTime();
        if (Number.isFinite(t)) activityTimes.push(t);
      }
    }
    if (bookingEntry?.date_created) {
      const t = new Date(bookingEntry.date_created).getTime();
      if (Number.isFinite(t)) activityTimes.push(t);
    }
    // Every candidate timestamp above is guarded with Number.isFinite before being
    // pushed, so Math.max(...) can't be poisoned by a single unparseable value
    // (unlike plain Math.max, which returns NaN if ANY argument is NaN). Falls
    // back to the transaction's own created_at if every candidate was unusable.
    const maxActivityTime = activityTimes.length > 0 ? Math.max(...activityTimes) : NaN;
    const last_activity_at = Number.isFinite(maxActivityTime)
      ? new Date(maxActivityTime).toISOString()
      : new Date(txn.created_at).toISOString();

    const nt = nextTaskByTxn.get(txn.id);
    const next_task: NextTask | null = nt
      ? { id: nt.id, title: nt.title ?? null, due_date: nt.dueDate ? new Date(nt.dueDate).toISOString() : null, user_id: nt.userId ?? null, priority: nt.priority }
      : null;

    return {
      ...txn,
      priority: txn.priority ?? 'low',
      last_activity_at,
      next_task,
      holiday_type_name,
      client_name,
      client_deleted: txn.client_id ? clientDeletedSet.has(txn.client_id) : false,
      client_phone,
      enquiry,
      quotes,
      quote_variants: quoteVariantsMap.get(txn.id) || [],
      booking: bookingEntry,
      assignedUser,
    };
  });
}

// Restoring a deal to the pipeline (clearing future-deal / lost) via the same
// UPDATE that flips the flag also bumps a stale/missing expiry forward so the
// deal doesn't immediately fall out of the Enquiry/Quoted/In Play columns'
// `effectiveExpiry >= DATE_TRUNC('month', NOW())` display window (see
// findPipelineByStatus below). Only bumps when the existing expiry is null or
// already in the past — a still-valid future expiry is left untouched.
function bumpStaleExpirySql(column: Column) {
  return sql`CASE WHEN ${column} IS NULL OR ${column} < NOW() THEN NOW() + INTERVAL '7 days' ELSE ${column} END`;
}

const PIPELINE_COLUMNS = ["enquiry", "quoted", "in_play", "booking", "future", "lost"] as const;

// Shared by findPipelineByStatus and findPipelineCandidates so both the
// normal (SQL-ordered) path and the "oldest activity" candidate-fetch path
// (see transaction.service.ts) filter identically. Column keys are the board
// column identifiers; callers must validate `column` against PIPELINE_COLUMNS
// before calling. Phase 3: status-derivation model — each column maps purely
// to transaction.status + (for quoted/in_play) the primary quote's quote_status.
// No time-window filters; expiry is display-only.
function buildPipelineConditions(scope: Scope | undefined, column: string, agentId?: string, quoteStatusFilter?: string, branchId?: string, filters?: PipelineFilters): SQL {
  // Base conditions shared by every column.
  const conditions: SQL[] = [
    sql`${transaction.client_id} IS NOT NULL`,
    notTestDealCond(),
    ...buildTxnScopeConds(scope),
  ];
  if (agentId) conditions.push(eq(transaction.user_id, agentId));
  if (branchId) conditions.push(eq(transaction.branch_id, branchId));

  // Display filter for the Enquiry / Quoted / In Play columns, derived from dates the
  // same way as server/v2/utils/expiry.ts (effectiveExpiry = date_expiry, else date_created + 7d).
  // We show items that are EITHER not yet expired (effectiveExpiry >= NOW()) OR expired but
  // within the current calendar month (effectiveExpiry >= start-of-month). Those two cases
  // collapse to a single bound: effectiveExpiry >= DATE_TRUNC('month', NOW()). Expired-this-month
  // cards still surface so the agent can act on them (the client pulses their border); anything
  // that expired in a previous month drops off the board.
  // NOTE: this filters DISPLAY only — it never mutates quote_status / enquiry.status.
  const enquiryVisible = sql`(
    (e.date_expiry IS NOT NULL AND e.date_expiry >= DATE_TRUNC('month', NOW()))
    OR (e.date_expiry IS NULL AND e.date_created >= DATE_TRUNC('month', NOW()) - INTERVAL '7 days')
  )`;
  const quoteVisible = sql`(
    (${quote.date_expiry} IS NOT NULL AND ${quote.date_expiry} >= DATE_TRUNC('month', NOW()))
    OR (${quote.date_expiry} IS NULL AND ${quote.date_created} >= DATE_TRUNC('month', NOW()) - INTERVAL '7 days')
  )`;

  if (column === "enquiry") {
    // Enquiry column: an active, non-lost, non-expired, non-future enquiry is still pending.
    conditions.push(eq(transaction.status, "on_enquiry"));
    conditions.push(sql`EXISTS (
      SELECT 1 FROM ${enquiry_table} e
      WHERE e.transaction_id = ${transaction.id}
        AND e.deleted_at IS NULL
        AND e.is_active IS NOT FALSE
        AND e.status <> 'LOST'
        AND e.status <> 'Converted'
        AND e.is_future_deal IS NOT TRUE
        AND ${enquiryVisible}
    )`);
  } else if (column === "quoted") {
    // Quoted column: deal is on_quote AND its primary quote is 'quoted', not expired, not a future deal.
    conditions.push(eq(transaction.status, "on_quote"));
    // Legacy quoteStatusFilter: if provided, it overrides the default 'quoted' match
    // in the EXISTS. Kept for backwards compat but largely redundant post-Phase 3.
    const quotedStatus = (quoteStatusFilter && quoteStatusFilter === "in_play") ? "in_play" : "quoted";
    conditions.push(sql`EXISTS (
      SELECT 1 FROM ${quote}
      WHERE ${quote.transaction_id} = ${transaction.id}
        AND ${quote.isQuoteCopy} = FALSE
        AND ${quote.deleted_at} IS NULL
        AND ${quote.quote_status}::text = ${quotedStatus}
        AND ${quote.is_future_deal} IS NOT TRUE
        AND ${quoteVisible}
    )`);
  } else if (column === "in_play") {
    // In Play column: deal is on_quote AND its primary quote is 'in_play', not expired, not a future deal.
    conditions.push(eq(transaction.status, "on_quote"));
    conditions.push(sql`EXISTS (
      SELECT 1 FROM ${quote}
      WHERE ${quote.transaction_id} = ${transaction.id}
        AND ${quote.isQuoteCopy} = FALSE
        AND ${quote.deleted_at} IS NULL
        AND ${quote.quote_status}::text = 'in_play'
        AND ${quote.is_future_deal} IS NOT TRUE
        AND ${quoteVisible}
    )`);
  } else if (column === "booking") {
    // booking column: transaction.status = 'on_booking', limited to bookings
    // created in the current calendar month (keeps the column focused on recent wins).
    // Excludes LOST bookings so a booking can't appear in both Booked and Lost.
    conditions.push(eq(transaction.status, "on_booking"));
    conditions.push(sql`EXISTS (
      SELECT 1 FROM ${booking}
      WHERE ${booking.transaction_id} = ${transaction.id}
        AND ${booking.date_created} >= DATE_TRUNC('month', NOW())
        AND ${booking.booking_status}::text IS DISTINCT FROM 'LOST'
    )`);
  } else if (column === "future") {
    // Future column: an enquiry/quote earmarked for a future date. No expiry window.
    conditions.push(sql`(
      (${transaction.status} = 'on_enquiry' AND EXISTS (
        SELECT 1 FROM ${enquiry_table} e
        WHERE e.transaction_id = ${transaction.id}
          AND e.deleted_at IS NULL
          AND e.is_active IS NOT FALSE
          AND e.is_future_deal = TRUE
          AND e.status <> 'LOST'
      ))
      OR (${transaction.status} = 'on_quote' AND EXISTS (
        SELECT 1 FROM ${quote}
        WHERE ${quote.transaction_id} = ${transaction.id}
          AND ${quote.isQuoteCopy} = FALSE
          AND ${quote.deleted_at} IS NULL
          AND ${quote.quote_status}::text != 'lost'
          AND ${quote.is_future_deal} = TRUE
      ))
    )`);
  } else {
    // lost column: an enquiry/primary-quote/booking explicitly marked lost. No expiry window.
    // Free quotes (isFreeQuote) are excluded from lost detection entirely — they
    // aren't a customer-facing stage and shouldn't drive the deal's pipeline column.
    // NULL quote_status is treated as "not lost" throughout (matches the eq() below
    // and the IS DISTINCT FROM check, both of which are NULL-safe).
    conditions.push(sql`(
      (${transaction.status} = 'on_enquiry' AND EXISTS (
        SELECT 1 FROM ${enquiry_table} e
        WHERE e.transaction_id = ${transaction.id} AND e.deleted_at IS NULL AND e.status = 'LOST'
      ))
      OR (${transaction.status} = 'on_quote' AND EXISTS (
        SELECT 1 FROM ${quote}
        WHERE ${quote.transaction_id} = ${transaction.id}
          AND ${quote.isQuoteCopy} = FALSE
          AND ${quote.deleted_at} IS NULL
          AND ${quote.isFreeQuote} IS NOT TRUE
          AND ${quote.quote_status}::text = 'lost'
      ) AND NOT EXISTS (
        SELECT 1 FROM ${quote}
        WHERE ${quote.transaction_id} = ${transaction.id}
          AND ${quote.isQuoteCopy} = FALSE
          AND ${quote.deleted_at} IS NULL
          AND ${quote.isFreeQuote} IS NOT TRUE
          AND (${quote.quote_status}::text IS DISTINCT FROM 'lost')
      ))
      OR (${transaction.status} = 'on_booking' AND EXISTS (
        SELECT 1 FROM ${booking}
        WHERE ${booking.transaction_id} = ${transaction.id} AND ${booking.booking_status}::text = 'LOST'
      ))
    )`);
  }

  // Optional board filters (search / priority / tour operator / quick chip).
  // Always ANDed onto the scope + column conditions above, never replacing them.
  conditions.push(...pipelineFilterConds(filters));

  return and(...conditions)!;
}

// "oldest" reverses the default newest-first order (used by the agent
// dashboard's Pipeline Live "Oldest" view); "oldest-activity" is handled
// separately (see findPipelineCandidates + transaction.service.ts, since
// last_activity_at is computed in JS, not a SQL column) and never reaches
// this function. The future column overrides this with its own ordering.
function buildPipelineOrderBy(column: string, sort?: "newest" | "oldest"): SQL {
  // (Redesign sorts go through buildPipelineOrderByForSort below.)
  if (column === "future") {
    // Sort by the earmarked future date, soonest first, falling back to created_at.
    const futureDealDateExpr = sql`(
      CASE WHEN ${transaction.status} = 'on_enquiry'
        THEN (
          SELECT e.future_deal_date FROM ${enquiry_table} e
          WHERE e.transaction_id = ${transaction.id} AND e.deleted_at IS NULL AND e.is_future_deal = TRUE
          ORDER BY e.date_created DESC LIMIT 1
        )
        ELSE (
          SELECT ${quote.future_deal_date} FROM ${quote}
          WHERE ${quote.transaction_id} = ${transaction.id} AND ${quote.isQuoteCopy} = FALSE AND ${quote.deleted_at} IS NULL
          ORDER BY ${quote.future_deal_date} ASC NULLS LAST LIMIT 1
        )
      END
    )`;
    return sql`${futureDealDateExpr} ASC NULLS LAST, ${transaction.created_at} DESC`;
  }
  return sort === "oldest" ? sql`${transaction.created_at} ASC` : sql`${transaction.created_at} DESC`;
}

// The redesign's SQL-side sorts. Unlike newest/oldest these also apply to the
// future column (the user explicitly picked one), so they bypass the
// future-date ordering above.
function buildPipelineOrderByForSort(column: string, sort?: PipelineSqlSort): SQL {
  if (sort && sort !== "newest" && sort !== "oldest") return sortExpr(sort, column === "lost");
  return buildPipelineOrderBy(column, sort);
}

// Whole-column aggregates (no LIMIT). value/profit use the card formula and are
// only computed when withMoney is set (page 1); otherwise it is a plain count.
async function aggregatePipelineColumn(where: SQL, column: string, withMoney: boolean): Promise<PipelineTotals> {
  if (!withMoney) {
    const [countRow] = await db.select({ total: count() }).from(transaction).where(where);
    return { total: Number(countRow?.total ?? 0), totalValue: 0, totalProfit: 0 };
  }
  const includeLost = column === "lost";
  const [row] = await db
    .select({
      total: count(),
      totalValue: sql<string | null>`COALESCE(SUM(${dealValueExpr(includeLost)}), 0)`,
      totalProfit: sql<string | null>`COALESCE(SUM(${dealProfitExpr(includeLost)}), 0)`,
    })
    .from(transaction)
    .where(where);
  const round2 = (v: string | number | null | undefined): number => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
  };
  return { total: Number(row?.total ?? 0), totalValue: round2(row?.totalValue), totalProfit: round2(row?.totalProfit) };
}

// Per-user pin lookup for the board. Returns the time the viewing user pinned
// this deal (NULL when not pinned). The pin target is resolved from the deal's
// own status, which is 1:1 with the pipeline column family and mirrors the
// client's resolveDealTarget (features/transaction/lib/resolve-deal-target.ts):
//   on_enquiry -> the deal's live enquiry   (favorites.item_type = 'enquiry')
//   on_booking -> the deal's booking        (favorites.item_type = 'booking')
//   on_quote   -> the deal's primary quote  (non-copy, not deleted; 'quote')
// Pins are stored in `favorites` (one row per user + item), so a correlated
// subquery keeps ordering correct across pagination without a join fan-out.
//
// The `::text` casts are required, not cosmetic: `favorites.item_id` is varchar
// while enquiry/booking/quote ids are uuid, and Postgres has no implicit cast
// between them — without these the whole pipeline query dies with
// `operator does not exist: character varying = uuid` (SQLSTATE 42883).
// Cast the uuid side, never `item_id::uuid`: `favorites` holds ids for several
// entity types, so one non-uuid value there would error the entire query.
function buildPinnedAtExpr(userId: string): SQL {
  return sql`(
    SELECT MAX(${favorites.createdAt}) FROM ${favorites}
    WHERE ${favorites.userId} = ${userId}
      AND (
        (${transaction.status} = 'on_enquiry' AND ${favorites.itemType} = 'enquiry' AND ${favorites.itemId} IN (
          SELECT e.id::text FROM ${enquiry_table} e
          WHERE e.transaction_id = ${transaction.id} AND e.deleted_at IS NULL
        ))
        OR (${transaction.status} = 'on_booking' AND ${favorites.itemType} = 'booking' AND ${favorites.itemId} IN (
          SELECT ${booking.id}::text FROM ${booking}
          WHERE ${booking.transaction_id} = ${transaction.id}
        ))
        OR (${transaction.status} = 'on_quote' AND ${favorites.itemType} = 'quote' AND ${favorites.itemId} IN (
          SELECT ${quote.id}::text FROM ${quote}
          WHERE ${quote.transaction_id} = ${transaction.id}
            AND ${quote.isQuoteCopy} = FALSE
            AND ${quote.deleted_at} IS NULL
        ))
      )
  )`;
}

export const transactionRepository = {
  async findById(id: string, scope?: Scope): Promise<Transaction | undefined> {
    // Record-level access: staff may open any deal in their org (no branch
    // pinning); homeworkers only their own. See buildTransactionRecordScopeConds.
    const conds = [eq(transaction.id, id), ...(scope ? buildTransactionRecordScopeConds(scope) : [])];
    const [result] = await db.select().from(transaction).where(and(...conds)).limit(1);
    return result;
  },

  /** Record-level access for WRITES that must respect branch pinning — mirrors
   *  the scope conditions `update()` already applies, so a 404 here means the
   *  same update() call would also reject the write. Used by setFutureDeal /
   *  setLost so those endpoints are as strict as updateTransaction / updatePriority. */
  async findByIdScopedForWrite(id: string, scope?: Scope): Promise<Transaction | undefined> {
    const conds: SQL[] = [eq(transaction.id, id), ...buildTxnScopeConds(scope)];
    const [result] = await db.select().from(transaction).where(and(...conds)).limit(1);
    return result;
  },

  /** Atomically flip the future-deal flag on the transaction's enquiry (when
   *  on_enquiry) or non-copy quotes (when on_quote), bumping a stale/missing
   *  expiry when the deal is being returned to the pipeline (date === null).
   *  Returns the number of rows affected so the service can 404 when the
   *  transaction has no enquiry/quote row to update. */
  async applyFutureDeal(id: string, status: string, futureDealDate: string | null): Promise<number> {
    const isFutureDeal = futureDealDate !== null;
    return db.transaction(async (tx) => {
      if (status === "on_enquiry") {
        const rows = await tx
          .update(enquiry_table)
          .set({
            is_future_deal: isFutureDeal,
            future_deal_date: futureDealDate,
            ...(isFutureDeal ? {} : { date_expiry: bumpStaleExpirySql(enquiry_table.date_expiry) }),
          })
          .where(eq(enquiry_table.transaction_id, id))
          .returning({ id: enquiry_table.id });
        return rows.length;
      }
      if (status === "on_quote") {
        const rows = await tx
          .update(quote)
          .set({
            is_future_deal: isFutureDeal,
            future_deal_date: futureDealDate,
            ...(isFutureDeal ? {} : { date_expiry: bumpStaleExpirySql(quote.date_expiry) }),
          })
          .where(and(eq(quote.transaction_id, id), eq(quote.isQuoteCopy, false), isNull(quote.deleted_at)))
          .returning({ id: quote.id });
        return rows.length;
      }
      return 0;
    });
  },

  /** Is the deal's enquiry (on_enquiry) or are its non-copy, non-free quotes (on_quote) already lost? Lets a repeat "mark lost" be told apart from a real move. */
  async isLost(id: string, status: string): Promise<boolean> {
    if (status === "on_enquiry") {
      const [row] = await db
        .select({ id: enquiry_table.id })
        .from(enquiry_table)
        .where(and(eq(enquiry_table.transaction_id, id), eq(enquiry_table.status, "LOST")))
        .limit(1);
      return Boolean(row);
    }
    if (status === "on_quote") {
      const [row] = await db
        .select({ id: quote.id })
        .from(quote)
        .where(and(eq(quote.transaction_id, id), eq(quote.isQuoteCopy, false), isNull(quote.deleted_at), sql`(${quote.isFreeQuote} IS NOT TRUE)`, eq(quote.quote_status, "lost")))
        .limit(1);
      return Boolean(row);
    }
    return false;
  },

  /** Atomically flip the lost flag on the transaction's enquiry (when
   *  on_enquiry) or non-copy, non-free quotes (when on_quote), bumping a
   *  stale/missing expiry when the deal is being restored (lost === false).
   *  Restoring a quote always sets quote_status back to 'quoted' — there is no
   *  column tracking the prior stage (e.g. 'in_play'), so that distinction is
   *  intentionally not preserved. Returns the number of rows affected so the
   *  service can 404 when the transaction has no enquiry/quote row to update. */
  async applyLost(id: string, status: string, lost: boolean): Promise<number> {
    return db.transaction(async (tx) => {
      if (status === "on_enquiry") {
        const rows = await tx
          .update(enquiry_table)
          .set({
            status: lost ? "LOST" : "ACTIVE",
            ...lostAtPatch(enquiry_table.status, enquiry_table.lost_at, "LOST", lost ? "LOST" : "ACTIVE"),
            ...(lost ? {} : { date_expiry: bumpStaleExpirySql(enquiry_table.date_expiry) }),
          })
          .where(eq(enquiry_table.transaction_id, id))
          .returning({ id: enquiry_table.id });
        return rows.length;
      }
      if (status === "on_quote") {
        const rows = await tx
          .update(quote)
          .set({
            quote_status: lost ? "lost" : "quoted",
            ...lostAtPatch(quote.quote_status, quote.lost_at, "lost", lost ? "lost" : "quoted"),
            ...(lost ? {} : { date_expiry: bumpStaleExpirySql(quote.date_expiry) }),
          })
          .where(and(
            eq(quote.transaction_id, id),
            eq(quote.isQuoteCopy, false),
            isNull(quote.deleted_at),
            sql`(${quote.isFreeQuote} IS NOT TRUE)`,
          ))
          .returning({ id: quote.id });
        return rows.length;
      }
      return 0;
    });
  },

  async findAll(scope: Scope | undefined, filters: {
    clientId?: string;
    agentId?: string;
    dateFrom?: Date;
    dateTo?: Date;
    branchOverride?: string;
  } = {}) {
    // Owner decision: the client page's deals list and deal history are shop-pinned like the
    // board (agents and branch managers see only their own shop's deals; org admins and social
    // media managers stay org-wide; homeworkers only their own). The client itself is still
    // visible org-wide. A branch override is ignored when a client is named.
    const conditions: SQL[] = [...buildTxnScopeConds(scope, filters.clientId ? undefined : filters.branchOverride)];
    if (filters.clientId) conditions.push(eq(transaction.client_id, filters.clientId));
    if (filters.agentId) conditions.push(eq(transaction.user_id, filters.agentId));
    if (filters.dateFrom) conditions.push(sql`${transaction.created_at} >= ${filters.dateFrom.toISOString()}`);
    if (filters.dateTo) conditions.push(sql`${transaction.created_at} <= ${filters.dateTo.toISOString()}`);

    let query = db.select().from(transaction);
    if (conditions.length > 0) query = query.where(and(...conditions)) as any;
    const txns = await query.orderBy(desc(transaction.created_at));
    return enrichTransactions(txns);
  },

  async findAllLightweight(scope?: Scope) {
    const conds: SQL[] = [notTestDealCond(), ...buildTxnScopeConds(scope)];
    const txns = await db.select().from(transaction).where(and(...conds)).orderBy(desc(transaction.created_at));
    return enrichTransactionsLightweight(txns);
  },

  async findPipelineByStatus(scope: Scope | undefined, column: string, page: number, limit: number, agentId?: string, quoteStatusFilter?: string, sort?: PipelineSqlSort, pinnedForUserId?: string, branchId?: string, filters?: PipelineFilters): Promise<{ items: any[]; total: number; page: number; hasMore: boolean; totalProfit: number; totalValue: number }> {
    const emptyPage = { items: [] as any[], total: 0, page, hasMore: false, totalProfit: 0, totalValue: 0 };

    if (!(PIPELINE_COLUMNS as readonly string[]).includes(column)) {
      return emptyPage;
    }

    const where = buildPipelineConditions(scope, column, agentId, quoteStatusFilter, branchId, filters);
    const baseOrderBy = buildPipelineOrderByForSort(column, sort);

    const offset = (page - 1) * limit;
    const totalsPromise = aggregatePipelineColumn(where, column, page === 1);

    if (!pinnedForUserId) {
      const [{ total, totalValue, totalProfit }, txns] = await Promise.all([
        totalsPromise,
        db.select().from(transaction).where(where).orderBy(baseOrderBy).limit(limit).offset(offset),
      ]);
      const enriched = await enrichTransactionsLightweight(txns, { includeLost: column === "lost" });
      return { items: enriched, total, page, hasMore: page * limit < total, totalProfit, totalValue };
    }

    // Pinned deals lead each column (most-recently-pinned first), then the
    // column's normal order — applied in SQL so it holds across pagination.
    const pinnedAt = buildPinnedAtExpr(pinnedForUserId);
    const orderByClause = sql`(${pinnedAt}) IS NOT NULL DESC, (${pinnedAt}) DESC NULLS LAST, ${baseOrderBy}`;
    const [{ total, totalValue, totalProfit }, rows] = await Promise.all([
      totalsPromise,
      db
        .select({ ...getTableColumns(transaction), pinned_at: sql<Date | string | null>`(${pinnedAt})` })
        .from(transaction)
        .where(where)
        .orderBy(orderByClause)
        .limit(limit)
        .offset(offset),
    ]);
    const pinnedAtById = new Map<string, Date | string | null>(rows.map((r) => [r.id, r.pinned_at]));
    const txns: Transaction[] = rows.map(({ pinned_at: _pinnedAt, ...txn }) => txn);
    const enriched = await enrichTransactionsLightweight(txns, { includeLost: column === "lost" });
    const items = enriched.map((item) => {
      const raw = pinnedAtById.get(item.id) ?? null;
      const parsed = raw ? new Date(raw) : null;
      const valid = parsed !== null && Number.isFinite(parsed.getTime());
      return { ...item, pinned: valid, pinned_at: valid ? parsed.toISOString() : null };
    });
    return { items, total, page, hasMore: page * limit < total, totalProfit, totalValue };
  },

  // Enriched candidate set for a pipeline column with no SQL-level order or
  // page/limit applied beyond `cap` — used for the "oldest activity" view
  // (see transaction.service.ts), which sorts by last_activity_at (a value
  // computed in JS during enrichment, not a SQL column) and paginates itself.
  // `transaction` has no updated_at/activity column to order by, so rows are
  // capped to the `cap` OLDEST-created matches (ASC), not newest — last_activity_at
  // only ever moves forward from created_at, so the oldest-created rows are the
  // ones most likely to include the genuinely stalest-activity deals; capping
  // by newest-created would systematically exclude exactly the rows this view
  // is trying to surface. This is still an approximation: a deal created just
  // outside the cap with zero activity since could rank ahead of one included
  // here — acceptable for a live dashboard "oldest activity" view, not a
  // general-purpose paginated listing. `total` is the true, uncapped count of
  // matching rows (see listPipelineByOldestActivity for how it's reconciled
  // with the capped page actually served).
  async findPipelineCandidates(scope: Scope | undefined, column: string, agentId: string | undefined, quoteStatusFilter: string | undefined, cap: number, branchId?: string, filters?: PipelineFilters, withMoney = true): Promise<{ items: PipelineCandidateItem[] } & PipelineTotals> {
    if (!(PIPELINE_COLUMNS as readonly string[]).includes(column)) {
      return { items: [], total: 0, totalValue: 0, totalProfit: 0 };
    }

    const where = buildPipelineConditions(scope, column, agentId, quoteStatusFilter, branchId, filters);
    const [{ total, totalValue, totalProfit }, txns] = await Promise.all([
      aggregatePipelineColumn(where, column, withMoney),
      db.select().from(transaction).where(where).orderBy(sql`${transaction.created_at} ASC`).limit(cap),
    ]);
    const items = await enrichTransactionsLightweight(txns, { includeLost: column === "lost" });
    return { items, total, totalValue, totalProfit };
  },

  // Chip counts over the OPEN columns (enquiry, quoted, in_play): one row per
  // column with the filtered total and a per-quick-chip count. `quick` is not
  // accepted here — the chips are what is being counted.
  async countPipelineQuickByColumn(scope: Scope | undefined, agentId: string | undefined, branchId: string | undefined, filters: Omit<PipelineFilters, "quick"> | undefined): Promise<PipelineQuickCounts[]> {
    const openColumns = ["enquiry", "quoted", "in_play"] as const;
    return Promise.all(
      openColumns.map(async (column) => {
        const where = buildPipelineConditions(scope, column, agentId, undefined, branchId, filters);
        const [row] = await db
          .select({
            all: count(),
            due_today: sql<number>`COUNT(*) FILTER (WHERE ${quickCond("due_today")})::int`,
            no_task: sql<number>`COUNT(*) FILTER (WHERE ${quickCond("no_task")})::int`,
            quiet_7: sql<number>`COUNT(*) FILTER (WHERE ${quickCond("quiet_7")})::int`,
          })
          .from(transaction)
          .where(where);
        return {
          all: Number(row?.all ?? 0),
          due_today: Number(row?.due_today ?? 0),
          no_task: Number(row?.no_task ?? 0),
          quiet_7: Number(row?.quiet_7 ?? 0),
        };
      }),
    );
  },

  async create(data: InsertTransaction, scope?: Scope): Promise<Transaction> {
    const values: InsertTransaction = scope
      ? { ...data, org_id: data.org_id ?? scope.orgId ?? null, branch_id: data.branch_id ?? scope.branchId ?? null }
      : data;
    const [result] = await db.insert(transaction).values(values).returning();
    return result;
  },

  async update(id: string, data: Partial<InsertTransaction>, scope?: Scope): Promise<Transaction | undefined> {
    const conds: SQL[] = [eq(transaction.id, id), ...buildTxnScopeConds(scope)];
    const [result] = await db.update(transaction).set(data).where(and(...conds)).returning();
    return result;
  },

  /**
   * Updates a deal AND moves everything attached to it into `branchId` in one DB
   * transaction: its tasks (via its quotes/enquiries/bookings, or the deal itself)
   * and its tickets. Used when an admin hands a deal across the shop/homeworker
   * partition, so the new owner's side can open all of it.
   */
  async updateAndRehome(id: string, data: Partial<InsertTransaction>, scope: Scope, branchId: string): Promise<Transaction | undefined> {
    const conds: SQL[] = [eq(transaction.id, id), ...buildTxnScopeConds(scope)];
    return db.transaction(async (tx) => {
      const [result] = await tx.update(transaction).set({ ...data, branch_id: branchId }).where(and(...conds)).returning();
      if (!result) return undefined;
      await tx
        .update(tasks)
        .set({ branchId })
        .where(
          or(
            and(eq(tasks.entityType, "transaction"), eq(tasks.entityId, id)),
            and(eq(tasks.entityType, "quote"), sql`${tasks.entityId} IN (SELECT ${quote.id}::text FROM ${quote} WHERE ${quote.transaction_id} = ${id})`),
            and(eq(tasks.entityType, "enquiry"), sql`${tasks.entityId} IN (SELECT ${enquiry_table.id}::text FROM ${enquiry_table} WHERE ${enquiry_table.transaction_id} = ${id})`),
            and(eq(tasks.entityType, "booking"), sql`${tasks.entityId} IN (SELECT ${booking.id}::text FROM ${booking} WHERE ${booking.transaction_id} = ${id})`),
          ),
        );
      await tx.update(tickets).set({ branchId }).where(eq(tickets.transactionId, id));
      return result;
    });
  },

  async remove(id: string, scope?: Scope): Promise<boolean> {
    const conds: SQL[] = [eq(transaction.id, id), ...buildTxnScopeConds(scope)];
    const result = await db.delete(transaction).where(and(...conds)).returning({ id: transaction.id });
    return result.length > 0;
  },

  async findWithDetails(id: string, scope?: Scope) {
    const conds: SQL[] = [eq(transaction.id, id), ...buildTxnScopeConds(scope)];
    const [txn] = await db.select().from(transaction).where(and(...conds)).limit(1);
    if (!txn) return undefined;

    const [enquiryResult] = await db.select().from(enquiry_table).where(and(eq(enquiry_table.transaction_id, id), isNull(enquiry_table.deleted_at))).limit(1);
    const rawQuotes = await db.select().from(quote).where(and(eq(quote.transaction_id, id), isNull(quote.deleted_at)));
    const [bookingResult] = await db.select().from(booking).where(eq(booking.transaction_id, id)).limit(1);
    const [client] = txn.client_id ? await db.select(publicClientColumns).from(clientTable).where(eq(clientTable.id, txn.client_id)).limit(1) : [undefined];
    const [agent] = txn.user_id ? await db.select({ id: user.id, name: user.name, email: user.email, image: user.image, phoneNumber: user.phoneNumber, firstName: user.firstName, lastName: user.lastName }).from(user).where(eq(user.id, txn.user_id)).limit(1) : [undefined];

    const quoteIds = rawQuotes.map(q => q.id);
    let allAccoms: any[] = [];
    let allFlights: any[] = [];
    if (quoteIds.length > 0) {
      const departAirport = airport;
      [allAccoms, allFlights] = await Promise.all([
        db.select({ accommodation: quote_accomodation, accomodation_name: accomodation_list.name, board_basis_name: board_basis.type, room_type_name: room_type.name, resort_name: resorts.name, destination_name: destination.name, country_name: country.country_name })
          .from(quote_accomodation)
          .leftJoin(accomodation_list, eq(quote_accomodation.accomodation_id, accomodation_list.id))
          .leftJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
          .leftJoin(destination, eq(resorts.destination_id, destination.id))
          .leftJoin(country, eq(destination.country_id, country.id))
          .leftJoin(board_basis, eq(quote_accomodation.board_basis_id, board_basis.id))
          .leftJoin(room_type, sql`CASE WHEN ${quote_accomodation.room_type} ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN ${quote_accomodation.room_type}::uuid ELSE NULL END = ${room_type.id}`)
          .where(inArray(quote_accomodation.quote_id, quoteIds)),
        db.select({ flight: quote_flights, departing_airport_name: departAirport.airport_name })
          .from(quote_flights)
          .leftJoin(departAirport, eq(quote_flights.departing_airport_id, departAirport.id))
          .where(inArray(quote_flights.quote_id, quoteIds)),
      ]);
    }

    const operatorIds = [...rawQuotes.map(q => q.main_tour_operator_id), bookingResult?.main_tour_operator_id].filter((v): v is string => !!v);
    const operators = operatorIds.length > 0
      ? await db.select({ id: tour_operator.id, name: tour_operator.name, logo_url: tour_operator.logo_url }).from(tour_operator).where(inArray(tour_operator.id, operatorIds))
      : [];

    const quotes = rawQuotes.map(q => ({
      ...q,
      ...tourOperatorFields(q.main_tour_operator_id, operators),
      accommodations: allAccoms.filter(a => a.accommodation.quote_id === q.id).map(a => ({ ...a.accommodation, accomodation_name: a.accomodation_name, board_basis_name: a.board_basis_name, room_type_name: a.room_type_name, resort_name: a.resort_name, destination_name: a.destination_name, country_name: a.country_name })),
      flights: allFlights.filter(f => f.flight.quote_id === q.id).map(f => ({ ...f.flight, departing_airport_name: f.departing_airport_name })),
    }));

    let enrichedEnquiry: any = enquiryResult || null;
    if (enquiryResult) {
      const [destinations, resorts2, accommodations, boardBases, airports] = await Promise.all([
        db.select({ enquiry_id: enquiry_destination.enquiry_id, destination_id: enquiry_destination.destination_id, country_id: destination.country_id }).from(enquiry_destination).leftJoin(destination, eq(enquiry_destination.destination_id, destination.id)).where(eq(enquiry_destination.enquiry_id, enquiryResult.id)),
        db.select().from(enquiry_resorts).where(eq(enquiry_resorts.enquiry_id, enquiryResult.id)),
        db.select().from(enquiry_accomodation).where(eq(enquiry_accomodation.enquiry_id, enquiryResult.id)),
        db.select().from(enquiry_board_basis).where(eq(enquiry_board_basis.enquiry_id, enquiryResult.id)),
        db.select().from(enquiry_departure_airport).where(eq(enquiry_departure_airport.enquiry_id, enquiryResult.id)),
      ]);
      enrichedEnquiry = { ...enquiryResult, destinations, resorts: resorts2, accommodations, boardBases, airports };
    }

    return { ...txn, enquiry: enrichedEnquiry, quotes, booking: bookingResult ? { ...bookingResult, ...tourOperatorFields(bookingResult.main_tour_operator_id, operators) } : null, client: client || null, agent: agent || null };
  },

  async findExpiringQuotes(scope?: Scope, agentId?: string) {
    const now = new Date();
    const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const conditions: SQL[] = [
      eq(transaction.is_active, true),
      notTestDealCond(),
      eq(transaction.status, 'on_quote'),
      eq(quote.is_active, true),
      // NB: expiry is decided by the date window below, NOT by the stored
      // is_expired flag — that flag is set by a cron keyed on date_created+7d and
      // goes stale when date_expiry is extended, which previously hid legitimately
      // expiring quotes from this list.
      eq(quote.isFreeQuote, false),
      eq(quote.isQuoteCopy, false),
      sql`(${quote.quote_status} IS NULL OR ${quote.quote_status} != 'lost')`,
      sql`((${quote.date_expiry} IS NOT NULL AND ${quote.date_expiry} <= ${sevenDaysFromNow}) OR (${quote.date_expiry} IS NULL AND ${quote.date_created} < ${sevenDaysAgo}))`,
      ...buildTxnScopeConds(scope),
    ];

    if (agentId) conditions.push(eq(transaction.user_id, agentId));

    const rows = await db.select({
      quoteId: quote.id,
      clientId: transaction.client_id,
      clientFirstName: clientTable.firstName,
      clientSurename: clientTable.surename,
      clientTitle: clientTable.title,
      salesPrice: quote.sales_price,
      dateCreated: quote.date_created,
      dateExpiry: quote.date_expiry,
      transactionId: transaction.id,
    }).from(quote).innerJoin(transaction, eq(quote.transaction_id, transaction.id)).leftJoin(clientTable, eq(transaction.client_id, clientTable.id)).where(and(...conditions));

    return rows;
  },

  /**
   * Atomic insert: transaction + enquiry + its relation rows, passengers and notes.
   * Any failing insert rolls the whole lot back, so no orphan transaction is left behind.
   */
  async createWithEnquiryAndChildren(input: CreateTransactionWithEnquiryInput) {
    return db.transaction(async (tx) => {
      const [txn] = await tx.insert(transaction).values({
        ...input.transactionData,
        status: 'on_enquiry',
        org_id: input.transactionData.org_id ?? input.scope.orgId ?? null,
        branch_id: input.transactionData.branch_id ?? input.scope.branchId ?? null,
      } as InsertTransaction).returning();

      const [enq] = await tx.insert(enquiry_table).values({
        ...(pickCreateColumns(enquiry_table, input.enquiryFields, PROTECTED_ENQUIRY_COLUMNS) as InsertEnquiryTable),
        transaction_id: txn.id,
      }).returning();

      if (input.destinations?.length) {
        await tx.insert(enquiry_destination).values(input.destinations.map((destination_id) => ({ enquiry_id: enq.id, destination_id })));
      }
      if (input.resorts?.length) {
        await tx.insert(enquiry_resorts).values(input.resorts.map((resorts_id) => ({ enquiry_id: enq.id, resorts_id })));
      }
      if (input.accommodations?.length) {
        await tx.insert(enquiry_accomodation).values(input.accommodations.map((accomodation_id) => ({ enquiry_id: enq.id, accomodation_id })));
      }
      if (input.boardBases?.length) {
        await tx.insert(enquiry_board_basis).values(input.boardBases.map((board_basis_id) => ({ enquiry_id: enq.id, board_basis_id })));
      }
      if (input.departureAirports?.length) {
        await tx.insert(enquiry_departure_airport).values(input.departureAirports.map((airport_id) => ({ enquiry_id: enq.id, airport_id })));
      }
      if (input.passengers?.length) {
        await tx.insert(enquiry_passenger).values(input.passengers.map((p) => ({ enquiry_id: enq.id, type: p.type, age: p.age })));
      }
      if (input.notes?.length) {
        await tx.insert(notes).values(input.notes.map((n) => ({ transaction_id: txn.id, content: n.content, agent_id: n.agent_id })));
      }

      return { transaction: txn, enquiry: enq };
    });
  },

  /**
   * Atomic insert: transaction + quote + flights + primary accommodation + image rows.
   * The service is responsible for all data normalisation/conversion before calling.
   */
  async createWithQuoteAndChildren(input: CreateTransactionWithQuoteInput) {
    return db.transaction(async (tx) => {
      const [txn] = await tx.insert(transaction).values({
        ...input.transactionData,
        status: 'on_quote',
        org_id: input.transactionData.org_id ?? input.scope.orgId ?? null,
        branch_id: input.transactionData.branch_id ?? input.scope.branchId ?? null,
      } as InsertTransaction).returning();

      const [q] = await tx.insert(quote).values({
        ...(pickCreateColumns(quote, input.quoteFields, PROTECTED_QUOTE_COLUMNS) as InsertQuote),
        transaction_id: txn.id,
      } as InsertQuote).returning();

      if (hasFlightData(input.outboundFlight)) {
        await tx.insert(quote_flights).values({ ...input.outboundFlight, quote_id: q.id, flight_type: 'outbound', leg_order: 0 } as InsertQuoteFlight);
      }
      if (hasFlightData(input.inboundFlight)) {
        await tx.insert(quote_flights).values({ ...input.inboundFlight, quote_id: q.id, flight_type: 'inbound', leg_order: 0 } as InsertQuoteFlight);
      }

      const outConn = input.outboundConnectingLegs ?? [];
      for (let i = 0; i < outConn.length; i++) {
        if (!hasFlightData(outConn[i])) continue;
        await tx.insert(quote_flights).values({ ...outConn[i], quote_id: q.id, flight_type: 'outbound', leg_order: i + 1 } as InsertQuoteFlight);
      }
      const inConn = input.inboundConnectingLegs ?? [];
      for (let i = 0; i < inConn.length; i++) {
        if (!hasFlightData(inConn[i])) continue;
        await tx.insert(quote_flights).values({ ...inConn[i], quote_id: q.id, flight_type: 'inbound', leg_order: i + 1 } as InsertQuoteFlight);
      }

      if (input.primaryAccommodation && input.primaryAccommodation.accomodation_id) {
        await tx.insert(quote_accomodation).values({ ...input.primaryAccommodation, quote_id: q.id, is_primary: true } as InsertQuoteAccomodation);
      }

      const images = input.images ?? [];
      if (images.length > 0) {
        await tx.insert(quoteImages).values(images.map((url, index) => ({ id: randomUUID(), quoteId: q.id, url, isPrimary: index === 0 })));
        if (input.primaryAccommodation?.accomodation_id) {
          for (const url of images) {
            await tx.insert(accommodation_images).values({ accommodation_id: input.primaryAccommodation.accomodation_id, image_url: url }).onConflictDoNothing();
          }
        }
        if (input.quoteFields.lodge_id) {
          for (const url of images) {
            await tx.insert(lodge_images).values({ lodge_id: input.quoteFields.lodge_id, image_url: url }).onConflictDoNothing();
          }
        }
      }

      return { transaction: txn, quote: q };
    });
  },

  /**
   * Atomic insert: transaction + booking + flights + primary accommodation + image rows.
   * The service is responsible for all data normalisation before calling.
   */
  async createWithBookingAndChildren(input: CreateTransactionWithBookingInput) {
    return db.transaction(async (tx) => {
      const [txn] = await tx.insert(transaction).values({
        ...input.transactionData,
        status: 'on_booking',
        org_id: input.transactionData.org_id ?? input.scope.orgId ?? null,
        branch_id: input.transactionData.branch_id ?? input.scope.branchId ?? null,
      } as InsertTransaction).returning();

      const [b] = await tx.insert(booking).values({
        ...(pickCreateColumns(booking, input.bookingFields, PROTECTED_BOOKING_COLUMNS) as InsertBooking),
        transaction_id: txn.id,
        booking_status: 'BOOKED',
      } as InsertBooking).returning();

      if (hasFlightData(input.outboundFlight)) {
        await tx.insert(booking_flights).values({ ...input.outboundFlight, booking_id: b.id, flight_type: 'outbound' } as InsertBookingFlight);
      }
      if (hasFlightData(input.inboundFlight)) {
        await tx.insert(booking_flights).values({ ...input.inboundFlight, booking_id: b.id, flight_type: 'inbound' } as InsertBookingFlight);
      }

      const outConn = input.outboundConnectingLegs ?? [];
      for (const leg of outConn) {
        if (!hasFlightData(leg)) continue;
        await tx.insert(booking_flights).values({ ...leg, booking_id: b.id, flight_type: 'outbound' } as InsertBookingFlight);
      }
      const inConn = input.inboundConnectingLegs ?? [];
      for (const leg of inConn) {
        if (!hasFlightData(leg)) continue;
        await tx.insert(booking_flights).values({ ...leg, booking_id: b.id, flight_type: 'inbound' } as InsertBookingFlight);
      }

      if (input.primaryAccommodation && input.primaryAccommodation.accomodation_id) {
        await tx.insert(booking_accomodation).values({ ...input.primaryAccommodation, booking_id: b.id, is_primary: true } as InsertBookingAccomodation);
      }

      const images = input.images ?? [];
      if (images.length > 0) {
        await tx.insert(bookingImages).values(images.map((url, index) => ({ id: randomUUID(), bookingId: b.id, url, isPrimary: index === 0 })));
        if (input.primaryAccommodation?.accomodation_id) {
          for (const imageUrl of images) {
            await tx.insert(accommodation_images).values({ accommodation_id: input.primaryAccommodation.accomodation_id, image_url: imageUrl }).onConflictDoNothing();
          }
        }
        if (input.bookingFields.lodge_id) {
          for (const imageUrl of images) {
            await tx.insert(lodge_images).values({ lodge_id: input.bookingFields.lodge_id, image_url: imageUrl }).onConflictDoNothing();
          }
        }
      }

      return { transaction: txn, booking: b };
    });
  },

  async getStats(scope?: Scope) {
    const conds = buildTxnScopeConds(scope);
    const query = db.select({
      total: sql<number>`count(*)`,
      active: sql<number>`count(*) FILTER (WHERE ${transaction.is_active} = true)`,
      enquiry: sql<number>`count(*) FILTER (WHERE ${transaction.status} = 'on_enquiry')`,
      quoted: sql<number>`count(*) FILTER (WHERE ${transaction.status} = 'on_quote')`,
      booked: sql<number>`count(*) FILTER (WHERE ${transaction.status} = 'on_booking')`,
    }).from(transaction);
    const [result] = conds.length > 0 ? await query.where(and(...conds)) : await query;
    return result;
  },
};
