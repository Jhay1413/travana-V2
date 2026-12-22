import { and, desc, eq, gte, ilike, inArray, isNotNull, lt, or, sql, type SQL } from "drizzle-orm";
import {
  accomodation_list,
  airport,
  bookingPayments,
  board_basis,
  booking,
  branches,
  clientTable,
  country,
  cruise_line,
  cruise_ship,
  destination,
  isellBookingImports,
  lodges,
  orgIsellSettings,
  package_type,
  park,
  resorts,
  room_type,
  transaction,
  user,
  type IsellBookingImportRow,
} from "@shared/schema";
import type { IsellImportCode, IsellImportSnapshot, IsellImportStatus } from "@shared/isell-import/isell-import.contract";
import { db, withDbTransaction } from "../../config/database";
import type { CatalogueLocation, LodgeCandidateRow } from "./isell-import.types";
import { liveBookingConds } from "../../utils/live-booking";

// Everything "New booking from HAY" reads or writes in its own table, plus the read-only catalogue lookups it needs. Nothing here
// ever creates a catalogue row: an unknown name stays unknown and the staff pick.

/** A Postgres unique violation (23505), directly or wrapped by the driver. */
function isUniqueViolation(err: unknown): boolean {
  const code = (e: unknown): unknown => (typeof e === "object" && e !== null && "code" in e ? (e as { code: unknown }).code : undefined);
  const cause = typeof err === "object" && err !== null && "cause" in err ? (err as { cause: unknown }).cause : undefined;
  return code(err) === "23505" || code(cause) === "23505";
}

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

export interface ImportListFilter {
  /** An agent sees their own imports. */
  requestedBy?: string;
  /** A shop manager sees their shop's. */
  branchId?: string;
}

export interface ExistingBookingFact {
  bookingId: string;
  branchId: string | null;
  branchName: string | null;
}

export interface ImportRowWithRequester extends IsellBookingImportRow {
  requesterName: string | null;
}

const NORMALISED_HAY = (col: SQL | typeof booking.hays_ref): SQL => sql`upper(regexp_replace(${col}, '[[:space:]-]', '', 'g'))`; // POSIX class: a JS template literal would turn \\s into a plain s

async function findByHay(orgId: string, haysRef: string, which: "live" | "earlier"): Promise<ExistingBookingFact[]> {
  const live = and(...liveBookingConds()) as SQL;
  const rows = await db
    .select({ bookingId: booking.id, branchId: transaction.branch_id, branchName: branches.name })
    .from(booking)
    .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
    .leftJoin(clientTable, eq(transaction.client_id, clientTable.id))
    .leftJoin(branches, eq(branches.id, transaction.branch_id))
    .where(
      and(
        sql`${NORMALISED_HAY(booking.hays_ref)} = ${haysRef.replace(/[\s-]/g, "").toUpperCase()}`,
        or(eq(transaction.org_id, orgId), eq(clientTable.orgId, orgId)),
        which === "live" ? live : sql`NOT (${live})`,
      ),
    );
  return rows.map((r) => ({ bookingId: r.bookingId, branchId: r.branchId ?? null, branchName: r.branchName ?? null }));
}

/** A read lease this long covers a login plus two pages (each request times out at 20 s); it expires by itself after a crash. */
const LEASE_MS = 60_000;

export const isellImportRepository = {
  inTransaction<T>(fn: () => Promise<T>): Promise<T> {
    return withDbTransaction(fn);
  },

  /** Holds the agency+HAY lock until the surrounding transaction ends: two imports of one HAY run one after the other. */
  async lockImport(orgId: string, haysRef: string): Promise<void> {
    await db.execute(sql`select pg_advisory_xact_lock(hashtext(${`isell-import|${orgId}|${haysRef}`}))`);
  },

  // ----- the import rows

  /** Inserts a "reading" row. Null when another open import of this HAY exists (the unique partial index said no). */
  async insertReading(input: { orgId: string; haysRef: string; requestedBy: string | null; branchId: string | null }): Promise<IsellBookingImportRow | null> {
    try {
      const [row] = await db.insert(isellBookingImports).values({ ...input, status: "reading" }).returning();
      return row;
    } catch (err) {
      if (isUniqueViolation(err)) return null;
      throw err;
    }
  },

  async findOpenByHay(orgId: string, haysRef: string): Promise<IsellBookingImportRow | null> {
    const [row] = await db
      .select()
      .from(isellBookingImports)
      .where(and(eq(isellBookingImports.orgId, orgId), eq(isellBookingImports.haysRef, haysRef), inArray(isellBookingImports.status, ["reading", "needs_review"])))
      .limit(1);
    return row ?? null;
  },

  async findById(orgId: string, id: string, forUpdate = false): Promise<IsellBookingImportRow | null> {
    const query = db.select().from(isellBookingImports).where(and(eq(isellBookingImports.orgId, orgId), eq(isellBookingImports.id, id))).limit(1);
    const [row] = forUpdate ? await query.for("update") : await query;
    return row ?? null;
  },

  async list(orgId: string, filter: ImportListFilter, since: Date, limit: number): Promise<ImportRowWithRequester[]> {
    const conds: SQL[] = [eq(isellBookingImports.orgId, orgId), gte(isellBookingImports.createdAt, since)];
    if (filter.requestedBy) conds.push(eq(isellBookingImports.requestedBy, filter.requestedBy));
    if (filter.branchId) conds.push(eq(isellBookingImports.branchId, filter.branchId));
    const rows = await db
      .select({ row: isellBookingImports, requesterName: user.name })
      .from(isellBookingImports)
      .leftJoin(user, eq(user.id, isellBookingImports.requestedBy))
      .where(and(...conds))
      .orderBy(desc(isellBookingImports.createdAt))
      .limit(limit);
    return rows.map((r) => ({ ...r.row, requesterName: r.requesterName ?? null }));
  },

  async requesterName(userId: string | null): Promise<string | null> {
    if (!userId) return null;
    const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
    return row?.name ?? null;
  },

  async markFailed(id: string, code: IsellImportCode, snapshot?: IsellImportSnapshot | null): Promise<void> {
    await db
      .update(isellBookingImports)
      .set({ status: "failed", problems: [code], reviewEnc: null, reviewExpiresAt: null, ...(snapshot ? { snapshot } : {}), updatedAt: sql`now()` })
      .where(eq(isellBookingImports.id, id));
  },

  /** Only an import still in one of `expected` moves; false means someone else got there first. */
  async markNeedsReview(id: string, input: { problems: IsellImportCode[]; reviewEnc: string; reviewExpiresAt: Date; snapshot: IsellImportSnapshot }, expected: IsellImportStatus[] = ["reading"]): Promise<boolean> {
    const rows = await db
      .update(isellBookingImports)
      .set({ status: "needs_review", problems: input.problems, reviewEnc: input.reviewEnc, reviewExpiresAt: input.reviewExpiresAt, snapshot: input.snapshot, updatedAt: sql`now()` })
      .where(and(eq(isellBookingImports.id, id), inArray(isellBookingImports.status, expected)))
      .returning({ id: isellBookingImports.id });
    return rows.length > 0;
  },

  /** A re-check that still has open problems: keeps the sealed data and shows the problems that are left. */
  async updateProblems(id: string, problems: IsellImportCode[]): Promise<boolean> {
    const rows = await db
      .update(isellBookingImports)
      .set({ problems, updatedAt: sql`now()` })
      .where(and(eq(isellBookingImports.id, id), eq(isellBookingImports.status, "needs_review")))
      .returning({ id: isellBookingImports.id });
    return rows.length > 0;
  },

  async markCreated(id: string, input: { bookingId: string; clientId: string; snapshot: IsellImportSnapshot }, expected: IsellImportStatus): Promise<boolean> {
    const rows = await db
      .update(isellBookingImports)
      .set({ status: "created", resultBookingId: input.bookingId, resultClientId: input.clientId, problems: [], reviewEnc: null, reviewExpiresAt: null, snapshot: input.snapshot, updatedAt: sql`now()` })
      .where(and(eq(isellBookingImports.id, id), eq(isellBookingImports.status, expected)))
      .returning({ id: isellBookingImports.id });
    return rows.length > 0;
  },

  async markCancelled(id: string): Promise<void> {
    await db
      .update(isellBookingImports)
      .set({ status: "cancelled" satisfies IsellImportStatus, reviewEnc: null, reviewExpiresAt: null, updatedAt: sql`now()` })
      .where(eq(isellBookingImports.id, id));
  },

  /** A "reading" row left behind (a crash mid-read) is closed so the HAY can be tried again. Returns how many. */
  async failStaleReading(orgId: string, haysRef: string, olderThan: Date): Promise<number> {
    const rows = await db
      .update(isellBookingImports)
      .set({ status: "failed", problems: ["ISELL_UNAVAILABLE"], updatedAt: sql`now()` })
      .where(and(eq(isellBookingImports.orgId, orgId), eq(isellBookingImports.haysRef, haysRef), eq(isellBookingImports.status, "reading"), lt(isellBookingImports.updatedAt, olderThan)))
      .returning({ id: isellBookingImports.id });
    return rows.length;
  },

  /** Deletes the sealed review data of every import whose 7-day hold ran out; those imports end as cancelled. Returns how many. */
  async purgeExpiredReviews(now: Date): Promise<number> {
    const rows = await db
      .update(isellBookingImports)
      .set({ status: "cancelled", reviewEnc: null, reviewExpiresAt: null, updatedAt: sql`now()` })
      .where(and(isNotNull(isellBookingImports.reviewEnc), lt(isellBookingImports.reviewExpiresAt, now)))
      .returning({ id: isellBookingImports.id });
    return rows.length;
  },

  // ----- duplicates

  /**
   * LIVE bookings (active, not LOST, not a test deal) of THIS agency that already carry the HAY: the only ones that block an
   * import. The deal's org or the client's org counts; another agency's booking with the same ref is never returned. Refs are
   * compared in their canonical form (upper case, no spaces or dashes), so a hand-typed "hay 1000001" still counts.
   */
  async findBookingsByHay(orgId: string, haysRef: string): Promise<ExistingBookingFact[]> {
    return findByHay(orgId, haysRef, "live");
  },

  /** Earlier bookings with this HAY that are NOT live (lost, switched off, test): their receipt payments move to a re-import. */
  async findEarlierBookingsByHay(orgId: string, haysRef: string): Promise<ExistingBookingFact[]> {
    return findByHay(orgId, haysRef, "earlier");
  },

  /**
   * Moves the live (not deleted) iSell receipt payments of the OLD bookings that carry one of these receipt ids onto the new
   * booking: same rows, same amounts, dates, methods and receipt ids. Never touches a payment of a live booking: the caller passes
   * only non-live booking ids. Returns what moved (amounts only).
   */
  async movePaymentsToBooking(orgId: string, fromBookingIds: string[], toBookingId: string, receiptIds: string[]): Promise<Array<{ paymentId: string; fromBookingId: string; amount: string }>> {
    if (fromBookingIds.length === 0 || receiptIds.length === 0) return [];
    const found = await db
      .select({ paymentId: bookingPayments.id, fromBookingId: bookingPayments.bookingId, amount: bookingPayments.amount })
      .from(bookingPayments)
      .where(and(eq(bookingPayments.orgId, orgId), inArray(bookingPayments.bookingId, fromBookingIds), inArray(bookingPayments.isellReceiptId, receiptIds), sql`${bookingPayments.deletedAt} IS NULL`));
    if (found.length === 0) return [];
    await db
      .update(bookingPayments)
      .set({ bookingId: toBookingId })
      .where(and(eq(bookingPayments.orgId, orgId), inArray(bookingPayments.id, found.map((r) => r.paymentId))));
    return found;
  },

  /** Imports of this agency started since `since` (any outcome): the rate limit. */
  async countSince(orgId: string, since: Date): Promise<number> {
    const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(isellBookingImports).where(and(eq(isellBookingImports.orgId, orgId), gte(isellBookingImports.createdAt, since)));
    return Number(row?.n ?? 0);
  },

  /** An expired check for this agency and HAY must not block a new import: its sealed data is deleted and it ends as cancelled. */
  async expireReviewsFor(orgId: string, haysRef: string, now: Date): Promise<number> {
    const rows = await db
      .update(isellBookingImports)
      .set({ status: "cancelled", reviewEnc: null, reviewExpiresAt: null, updatedAt: sql`now()` })
      .where(and(eq(isellBookingImports.orgId, orgId), eq(isellBookingImports.haysRef, haysRef), eq(isellBookingImports.status, "needs_review"), lt(isellBookingImports.reviewExpiresAt, now)))
      .returning({ id: isellBookingImports.id });
    return rows.length;
  },

  /**
   * Runs `work` while this agency holds the iSell-read LEASE, so two imports never log in to the same iSell account at once.
   * The lease is a timestamp on the agency's iSell settings row (`import_lease_until`), claimed with one conditional UPDATE and
   * released when the work ends; it also expires by itself after `LEASE_MS`, so a crash cannot hold it for long. No advisory
   * lock is used: session locks leak behind the transaction-mode connection pooler. Waits up to `waitMs` for the lease;
   * `acquired: false` means iSell is busy.
   */
  async withReadLock<T>(orgId: string, work: () => Promise<T>, waitMs = 4000): Promise<{ acquired: true; result: T } | { acquired: false }> {
    const deadline = Date.now() + waitMs;
    for (;;) {
      const claimed = await db
        .update(orgIsellSettings)
        .set({ importLeaseUntil: sql`now() + (${LEASE_MS} * interval '1 millisecond')` })
        .where(and(eq(orgIsellSettings.orgId, orgId), or(sql`${orgIsellSettings.importLeaseUntil} IS NULL`, sql`${orgIsellSettings.importLeaseUntil} < now()`)))
        .returning({ orgId: orgIsellSettings.orgId });
      if (claimed.length > 0) {
        try {
          return { acquired: true, result: await work() };
        } finally {
          await db.update(orgIsellSettings).set({ importLeaseUntil: null }).where(eq(orgIsellSettings.orgId, orgId));
        }
      }
      // No settings row at all: there is nothing to lease (and the reader will say "no credentials").
      const [row] = await db.select({ orgId: orgIsellSettings.orgId }).from(orgIsellSettings).where(eq(orgIsellSettings.orgId, orgId)).limit(1);
      if (!row) return { acquired: true, result: await work() };
      if (Date.now() >= deadline) return { acquired: false };
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  },

  // ----- catalogue lookups (read only)

  async activeHolidayTypes(): Promise<Array<{ id: string; name: string }>> {
    return db.select({ id: package_type.id, name: package_type.name }).from(package_type).where(eq(package_type.is_active, true));
  },

  async holidayTypeExists(id: string): Promise<boolean> {
    const [row] = await db.select({ id: package_type.id }).from(package_type).where(and(eq(package_type.id, id), eq(package_type.is_active, true))).limit(1);
    return !!row;
  },

  /** IATA code -> airport id for the codes the catalogue has (a code with two rows is left out: it is not clear). */
  async airportIdsByCode(codes: string[]): Promise<Record<string, string>> {
    const wanted = Array.from(new Set(codes.map((c) => c.trim().toUpperCase()).filter((c) => c.length > 0)));
    if (wanted.length === 0) return {};
    const rows = await db
      .select({ id: airport.id, code: sql<string>`upper(${airport.airport_code})` })
      .from(airport)
      .where(inArray(sql`upper(${airport.airport_code})`, wanted));
    const byCode = new Map<string, string[]>();
    for (const r of rows) byCode.set(r.code, [...(byCode.get(r.code) ?? []), r.id]);
    const out: Record<string, string> = {};
    for (const [code, ids] of byCode) if (ids.length === 1) out[code] = ids[0];
    return out;
  },

  async airportExists(id: string): Promise<boolean> {
    const [row] = await db.select({ id: airport.id }).from(airport).where(eq(airport.id, id)).limit(1);
    return !!row;
  },

  /** The one active accommodation named exactly like one of the candidates (resort narrows a tie); null when none or unclear. */
  async findAccommodationId(candidates: string[], resortName: string | null): Promise<string | null> {
    for (const name of candidates) {
      const rows = await db
        .select({ id: accomodation_list.id, resort: resorts.name })
        .from(accomodation_list)
        .leftJoin(resorts, eq(resorts.id, accomodation_list.resorts_id))
        .where(and(ilike(accomodation_list.name, escapeLike(name.trim())), eq(accomodation_list.is_active, true)))
        .limit(5);
      if (rows.length === 1) return rows[0].id;
      if (rows.length > 1 && resortName) {
        const narrowed = rows.filter((r) => (r.resort ?? "").trim().toLowerCase() === resortName.trim().toLowerCase());
        if (narrowed.length === 1) return narrowed[0].id;
      }
    }
    return null;
  },

  /** Where a catalogue hotel is: its resort, that resort's destination and the destination's country (each null when the chain stops). Read only. */
  async accommodationLocation(accommodationId: string): Promise<CatalogueLocation> {
    const [row] = await db
      .select({ resortId: resorts.id, destinationId: destination.id, countryId: destination.country_id })
      .from(accomodation_list)
      .leftJoin(resorts, eq(resorts.id, accomodation_list.resorts_id))
      .leftJoin(destination, eq(destination.id, resorts.destination_id))
      .where(eq(accomodation_list.id, accommodationId))
      .limit(1);
    return { resortId: row?.resortId ?? null, destinationId: row?.destinationId ?? null, countryId: row?.countryId ?? null };
  },

  /** The location of the ONE active resort named exactly like this text (case-insensitive); null when none or more than one. Read only. */
  async resortLocationByName(name: string): Promise<CatalogueLocation | null> {
    const text = name.trim();
    if (!text) return null;
    const rows = await db
      .select({ resortId: resorts.id, destinationId: destination.id, countryId: destination.country_id })
      .from(resorts)
      .leftJoin(destination, eq(destination.id, resorts.destination_id))
      .where(and(ilike(resorts.name, escapeLike(text)), eq(resorts.is_active, true)))
      .limit(2);
    if (rows.length !== 1) return null;
    return { resortId: rows[0].resortId, destinationId: rows[0].destinationId ?? null, countryId: rows[0].countryId ?? null };
  },

  /** Lodges whose name equals one of these (case and spacing ignored), with their parks. Read only; the matching is pure (isell-import.lodge). */
  async findLodgesByName(names: string[]): Promise<LodgeCandidateRow[]> {
    const wanted = names.map((n) => n.replace(/\s+/g, " ").trim().toLowerCase()).filter((n) => n !== "");
    if (wanted.length === 0) return [];
    const rows = await db
      .select({ lodgeId: lodges.id, lodgeName: lodges.lodge_name, lodgeCode: lodges.lodge_code, parkId: park.id, parkName: park.name, parkLocation: park.location, parkCity: park.city, parkCounty: park.county, createdAt: lodges.created_at })
      .from(lodges)
      .leftJoin(park, eq(park.id, lodges.park_id))
      .where(inArray(sql`lower(regexp_replace(trim(${lodges.lodge_name}), '[[:space:]]+', ' ', 'g'))`, wanted))
      .orderBy(lodges.lodge_name, lodges.id)
      .limit(300);
    return rows;
  },

  async lodgeExists(id: string): Promise<boolean> {
    const [row] = await db.select({ id: lodges.id }).from(lodges).where(eq(lodges.id, id)).limit(1);
    return !!row;
  },

  /** How many of the agency's live bookings with this main operator are hot tub breaks (the operator-history suggestion). Counts only. */
  async hotTubShareForOperator(orgId: string, operatorId: string): Promise<{ total: number; hotTub: number }> {
    const [row] = await db
      .select({ total: sql<number>`count(*)::int`, hotTub: sql<number>`count(*) filter (where lower(trim(${package_type.name})) = 'hot tub break')::int` })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(package_type, eq(package_type.id, booking.holiday_type_id))
      .where(and(eq(transaction.org_id, orgId), eq(booking.main_tour_operator_id, operatorId), ...liveBookingConds()));
    return { total: row?.total ?? 0, hotTub: row?.hotTub ?? 0 };
  },

  /** The catalogue's cruise line and ship names for the ship iSell names (a ship found once), else a cruise line named like the supplier. Read only. */
  async findCruiseLineAndShip(shipText: string | null, supplierText: string | null): Promise<{ cruiseLine: string | null; ship: string | null }> {
    const norm = (t: string | null): string => (t ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    const ship = norm(shipText);
    if (ship !== "") {
      const rows = await db
        .select({ ship: cruise_ship.name, line: cruise_line.name })
        .from(cruise_ship)
        .innerJoin(cruise_line, eq(cruise_line.id, cruise_ship.cruise_line_id))
        .where(sql`lower(regexp_replace(trim(${cruise_ship.name}), '[[:space:]]+', ' ', 'g')) = ${ship}`)
        .limit(2);
      if (rows.length === 1) return { cruiseLine: rows[0].line, ship: rows[0].ship };
    }
    const line = norm(supplierText);
    if (line !== "") {
      const rows = await db.select({ name: cruise_line.name }).from(cruise_line).where(sql`lower(regexp_replace(trim(${cruise_line.name}), '[[:space:]]+', ' ', 'g')) = ${line}`).limit(2);
      if (rows.length === 1) return { cruiseLine: rows[0].name, ship: null };
    }
    return { cruiseLine: null, ship: null };
  },

  // ----- catalogue lookups for a hotel that is not in the catalogue (read only; the booking save adds it, see isell-catalogue)

  /** Active countries: the only ones the AI may choose from. */
  async activeCountries(): Promise<Array<{ id: string; name: string }>> {
    const rows = await db.select({ id: country.id, name: country.country_name }).from(country).where(eq(country.is_active, true)).orderBy(country.country_name);
    return rows;
  },

  /** Active destinations of a country (capped), the only ones the AI may choose from. */
  async activeDestinations(countryId: string): Promise<Array<{ id: string; name: string }>> {
    const rows = await db.select({ id: destination.id, name: destination.name }).from(destination).where(and(eq(destination.country_id, countryId), eq(destination.is_active, true))).orderBy(destination.name).limit(400);
    return rows;
  },

  /** Every active resort named exactly like this (case and spacing ignored), with its destination and country. */
  async findResortsByName(name: string): Promise<Array<{ id: string; destinationId: string | null; countryId: string | null }>> {
    const text = name.replace(/\s+/g, " ").trim().toLowerCase();
    if (text === "") return [];
    const rows = await db
      .select({ id: resorts.id, destinationId: destination.id, countryId: destination.country_id })
      .from(resorts)
      .leftJoin(destination, eq(destination.id, resorts.destination_id))
      .where(and(sql`lower(regexp_replace(trim(${resorts.name}), '[[:space:]]+', ' ', 'g')) = ${text}`, eq(resorts.is_active, true)))
      .limit(5);
    return rows.map((r) => ({ id: r.id, destinationId: r.destinationId ?? null, countryId: r.countryId ?? null }));
  },

  async findRoomTypeIdByName(name: string): Promise<string | null> {
    const text = name.replace(/\s+/g, " ").trim().toLowerCase();
    if (text === "") return null;
    const rows = await db.select({ id: room_type.id }).from(room_type).where(and(sql`lower(regexp_replace(trim(${room_type.name}), '[[:space:]]+', ' ', 'g')) = ${text}`, eq(room_type.is_active, true))).limit(2);
    return rows.length === 1 ? rows[0].id : null;
  },

  async findResortIdUnderDestination(destinationId: string, name: string): Promise<string | null> {
    const text = name.replace(/\s+/g, " ").trim().toLowerCase();
    const rows = await db.select({ id: resorts.id }).from(resorts).where(and(eq(resorts.destination_id, destinationId), sql`lower(regexp_replace(trim(${resorts.name}), '[[:space:]]+', ' ', 'g')) = ${text}`)).limit(2);
    return rows.length === 1 ? rows[0].id : null;
  },

  async findHotelIdUnderResort(resortId: string, name: string): Promise<string | null> {
    const text = name.replace(/\s+/g, " ").trim().toLowerCase();
    const rows = await db.select({ id: accomodation_list.id }).from(accomodation_list).where(and(eq(accomodation_list.resorts_id, resortId), sql`lower(regexp_replace(trim(${accomodation_list.name}), '[[:space:]]+', ' ', 'g')) = ${text}`)).limit(2);
    return rows.length === 1 ? rows[0].id : null;
  },

  async accommodationExists(id: string): Promise<boolean> {
    const [row] = await db.select({ id: accomodation_list.id }).from(accomodation_list).where(and(eq(accomodation_list.id, id), eq(accomodation_list.is_active, true))).limit(1);
    return !!row;
  },

  /** The one active board basis whose type (or code) is exactly this text, or null. */
  async findBoardBasisId(name: string): Promise<string | null> {
    const text = name.trim();
    if (!text) return null;
    const rows = await db
      .select({ id: board_basis.id })
      .from(board_basis)
      .where(and(or(ilike(board_basis.type, escapeLike(text)), ilike(board_basis.code, escapeLike(text))), eq(board_basis.is_active, true)))
      .limit(2);
    return rows.length === 1 ? rows[0].id : null;
  },

  async boardBasisExists(id: string): Promise<boolean> {
    const [row] = await db.select({ id: board_basis.id }).from(board_basis).where(and(eq(board_basis.id, id), eq(board_basis.is_active, true))).limit(1);
    return !!row;
  },
};
