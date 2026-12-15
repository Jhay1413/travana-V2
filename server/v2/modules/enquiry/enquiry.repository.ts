import { db } from "../../config/database";
import {
  enquiry_table, enquiry_destination, enquiry_resorts, enquiry_accomodation,
  enquiry_board_basis, enquiry_departure_airport, enquiry_departure_port,
  enquiry_cruise_line, enquiry_cruise_destination, enquiry_passenger,
  package_type, destination, resorts, accomodation_list, board_basis, airport,
  port, cruise_line, cruise_destination, transaction, park, lodges,
} from "@shared/schema";
import type { EnquiryTable, InsertEnquiryTable } from "@shared/schema";
import { eq, desc, sql, and, isNull, type SQL } from "drizzle-orm";
import { buildTransactionScopeConds, buildTransactionRecordScopeConds, buildTransactionWriteScopeConds, type ScopeOrTrusted } from "../../utils/scope-conditions";
import { lostAtPatch } from "../../utils/lost-at";

export const enquiryTableRepository = {
  async findById(id: string): Promise<EnquiryTable | undefined> {
    const [result] = await db.select().from(enquiry_table).where(and(eq(enquiry_table.id, id), isNull(enquiry_table.deleted_at))).limit(1);
    return result;
  },

  /** True when the enquiry exists AND its transaction is within the caller's scope. */
  async enquiryInScope(id: string, scope: ScopeOrTrusted): Promise<boolean> {
    const [row] = await db
      .select({ id: enquiry_table.id })
      .from(enquiry_table)
      .innerJoin(transaction, eq(enquiry_table.transaction_id, transaction.id))
      .where(and(eq(enquiry_table.id, id), isNull(enquiry_table.deleted_at), ...buildTransactionRecordScopeConds(scope)))
      .limit(1);
    return !!row;
  },

  /** Write scope (shop-pinned): may the caller change this enquiry? */
  async enquiryInScopeForWrite(id: string, scope: ScopeOrTrusted): Promise<boolean> {
    const [row] = await db
      .select({ id: enquiry_table.id })
      .from(enquiry_table)
      .innerJoin(transaction, eq(enquiry_table.transaction_id, transaction.id))
      .where(and(eq(enquiry_table.id, id), isNull(enquiry_table.deleted_at), ...buildTransactionWriteScopeConds(scope)))
      .limit(1);
    return !!row;
  },

  /** Write scope (shop-pinned): may the caller add an enquiry to this deal? */
  async transactionInScopeForWrite(transactionId: string, scope: ScopeOrTrusted): Promise<boolean> {
    const [row] = await db
      .select({ id: transaction.id })
      .from(transaction)
      .where(and(eq(transaction.id, transactionId), ...buildTransactionWriteScopeConds(scope)))
      .limit(1);
    return !!row;
  },

  /** True when the transaction exists AND is within the caller's scope. */
  async transactionInScope(transactionId: string, scope: ScopeOrTrusted): Promise<boolean> {
    const [row] = await db
      .select({ id: transaction.id })
      .from(transaction)
      .where(and(eq(transaction.id, transactionId), ...buildTransactionRecordScopeConds(scope)))
      .limit(1);
    return !!row;
  },

  async findByTransactionId(transactionId: string): Promise<EnquiryTable | undefined> {
    const [result] = await db.select().from(enquiry_table).where(and(eq(enquiry_table.transaction_id, transactionId), isNull(enquiry_table.deleted_at))).limit(1);
    return result;
  },

  async findAll(scope: ScopeOrTrusted): Promise<EnquiryTable[]> {
    const conditions: SQL[] = [
      isNull(enquiry_table.deleted_at),
      eq(transaction.status, "on_enquiry"),
      eq(transaction.is_active, true),
      ...buildTransactionScopeConds(scope),
    ];

    const rows = await db
      .select({ enquiry: enquiry_table })
      .from(enquiry_table)
      .innerJoin(transaction, eq(enquiry_table.transaction_id, transaction.id))
      .where(and(...conditions))
      .orderBy(desc(enquiry_table.date_created));

    return rows.map((r) => r.enquiry);
  },

  async create(data: InsertEnquiryTable): Promise<EnquiryTable> {
    const [result] = await db.insert(enquiry_table).values(data).returning();
    return result;
  },

  async update(id: string, data: Partial<InsertEnquiryTable>): Promise<EnquiryTable | undefined> {
    const [result] = await db
      .update(enquiry_table)
      .set({ ...data, ...lostAtPatch(enquiry_table.status, enquiry_table.lost_at, "LOST", data.status) })
      .where(and(eq(enquiry_table.id, id), isNull(enquiry_table.deleted_at)))
      .returning();
    return result;
  },

  /** Soft delete — same semantics as quote: stamp deleted_at/deleted_by and deactivate. */
  async softDelete(id: string, deletedBy: string | null): Promise<void> {
    await db
      .update(enquiry_table)
      .set({ deleted_at: new Date(), deleted_by: deletedBy, is_active: false })
      .where(and(eq(enquiry_table.id, id), isNull(enquiry_table.deleted_at)));
  },

  /** Bulk-clear is_future_deal on enquiries whose future_deal_date has arrived.
   *  Also bumps a stale/missing date_expiry forward in the same UPDATE so the
   *  now-active enquiry doesn't immediately fall out of the Enquiry column's
   *  `effectiveExpiry >= DATE_TRUNC('month', NOW())` display window — see
   *  transaction.repository.ts findPipelineByStatus. */
  async activateDueFutureDeals(): Promise<{ id: string }[]> {
    return db
      .update(enquiry_table)
      .set({
        is_future_deal: false,
        future_deal_date: null,
        date_expiry: sql`CASE WHEN ${enquiry_table.date_expiry} IS NULL OR ${enquiry_table.date_expiry} < NOW() THEN NOW() + INTERVAL '7 days' ELSE ${enquiry_table.date_expiry} END`,
      })
      .where(
        and(
          eq(enquiry_table.is_future_deal, true),
          isNull(enquiry_table.deleted_at),
          sql`${enquiry_table.future_deal_date} <= CURRENT_DATE`,
          sql`${enquiry_table.transaction_id} IN (SELECT id FROM ${transaction} WHERE ${transaction.status} = 'on_enquiry')`,
        ),
      )
      .returning({ id: enquiry_table.id });
  },

  async findWithRelations(id: string) {
    const [enq] = await db
      .select({
        enquiry: enquiry_table,
        holiday_type_name: package_type.name,
        user_id: transaction.user_id,
        client_id: transaction.client_id,
      })
      .from(enquiry_table)
      .leftJoin(package_type, eq(enquiry_table.holiday_type_id, package_type.id))
      .leftJoin(transaction, eq(enquiry_table.transaction_id, transaction.id))
      .where(and(eq(enquiry_table.id, id), isNull(enquiry_table.deleted_at)))
      .limit(1);

    if (!enq) return undefined;

    const [destinations, resortList, accommodations, boardBases, airports, ports, cruiseLines, cruiseDestinations, passengerList] = await Promise.all([
      db.select({
        enquiry_id: enquiry_destination.enquiry_id,
        destination_id: enquiry_destination.destination_id,
        destination_name: sql<string>`COALESCE(${destination.name}, ${park.name})`,
        country_id: destination.country_id,
      }).from(enquiry_destination).leftJoin(destination, eq(enquiry_destination.destination_id, destination.id)).leftJoin(park, eq(enquiry_destination.destination_id, park.id)).where(eq(enquiry_destination.enquiry_id, id)),

      db.select({
        enquiry_id: enquiry_resorts.enquiry_id,
        resorts_id: enquiry_resorts.resorts_id,
        resort_name: sql<string>`COALESCE(${resorts.name}, ${lodges.lodge_name})`,
      }).from(enquiry_resorts).leftJoin(resorts, eq(enquiry_resorts.resorts_id, resorts.id)).leftJoin(lodges, eq(enquiry_resorts.resorts_id, lodges.id)).where(eq(enquiry_resorts.enquiry_id, id)),

      db.select({ enquiry_id: enquiry_accomodation.enquiry_id, accomodation_id: enquiry_accomodation.accomodation_id, accomodation_name: accomodation_list.name }).from(enquiry_accomodation).leftJoin(accomodation_list, eq(enquiry_accomodation.accomodation_id, accomodation_list.id)).where(eq(enquiry_accomodation.enquiry_id, id)),

      db.select({ enquiry_id: enquiry_board_basis.enquiry_id, board_basis_id: enquiry_board_basis.board_basis_id, board_basis_name: board_basis.type }).from(enquiry_board_basis).leftJoin(board_basis, eq(enquiry_board_basis.board_basis_id, board_basis.id)).where(eq(enquiry_board_basis.enquiry_id, id)),

      db.select({ enquiry_id: enquiry_departure_airport.enquiry_id, airport_id: enquiry_departure_airport.airport_id, airport_name: sql<string>`concat(${airport.airport_name}, ' (', ${airport.airport_code}, ')')` }).from(enquiry_departure_airport).leftJoin(airport, eq(enquiry_departure_airport.airport_id, airport.id)).where(eq(enquiry_departure_airport.enquiry_id, id)),

      db.select({ enquiry_id: enquiry_departure_port.enquiry_id, port_id: enquiry_departure_port.port_id, port_name: port.name }).from(enquiry_departure_port).leftJoin(port, eq(enquiry_departure_port.port_id, port.id)).where(eq(enquiry_departure_port.enquiry_id, id)),

      db.select({ enquiry_id: enquiry_cruise_line.enquiry_id, cruise_line_id: enquiry_cruise_line.cruise_line_id, cruise_line_name: cruise_line.name }).from(enquiry_cruise_line).leftJoin(cruise_line, eq(enquiry_cruise_line.cruise_line_id, cruise_line.id)).where(eq(enquiry_cruise_line.enquiry_id, id)),

      db.select({ enquiry_id: enquiry_cruise_destination.enquiry_id, cruise_destination_id: enquiry_cruise_destination.cruise_destination_id, cruise_destination_name: cruise_destination.name }).from(enquiry_cruise_destination).leftJoin(cruise_destination, eq(enquiry_cruise_destination.cruise_destination_id, cruise_destination.id)).where(eq(enquiry_cruise_destination.enquiry_id, id)),

      db.select().from(enquiry_passenger).where(eq(enquiry_passenger.enquiry_id, id)),
    ]);

    return {
      ...enq.enquiry,
      holiday_type_name: enq.holiday_type_name,
      user_id: enq.user_id,
      client_id: enq.client_id,
      destinations,
      resorts: resortList,
      accommodations,
      boardBases,
      airports,
      ports,
      cruiseLines,
      cruiseDestinations,
      passengers: passengerList,
    };
  },

  async addDestination(enquiryId: string, destinationId: string) {
    await db.insert(enquiry_destination).values({ enquiry_id: enquiryId, destination_id: destinationId });
  },

  async addResort(enquiryId: string, resortsId: string) {
    await db.insert(enquiry_resorts).values({ enquiry_id: enquiryId, resorts_id: resortsId });
  },

  async addAccommodation(enquiryId: string, accommodationId: string) {
    await db.insert(enquiry_accomodation).values({ enquiry_id: enquiryId, accomodation_id: accommodationId });
  },

  async addBoardBasis(enquiryId: string, boardBasisId: string) {
    await db.insert(enquiry_board_basis).values({ enquiry_id: enquiryId, board_basis_id: boardBasisId });
  },

  async addDepartureAirport(enquiryId: string, airportId: string) {
    await db.insert(enquiry_departure_airport).values({ enquiry_id: enquiryId, airport_id: airportId });
  },

  async addPassenger(enquiryId: string, type: string, age: number) {
    const [result] = await db.insert(enquiry_passenger).values({ enquiry_id: enquiryId, type, age }).returning();
    return result;
  },

  async clearRelations(enquiryId: string) {
    await Promise.all([
      db.delete(enquiry_destination).where(eq(enquiry_destination.enquiry_id, enquiryId)),
      db.delete(enquiry_resorts).where(eq(enquiry_resorts.enquiry_id, enquiryId)),
      db.delete(enquiry_accomodation).where(eq(enquiry_accomodation.enquiry_id, enquiryId)),
      db.delete(enquiry_board_basis).where(eq(enquiry_board_basis.enquiry_id, enquiryId)),
      db.delete(enquiry_departure_airport).where(eq(enquiry_departure_airport.enquiry_id, enquiryId)),
      db.delete(enquiry_departure_port).where(eq(enquiry_departure_port.enquiry_id, enquiryId)),
      db.delete(enquiry_cruise_line).where(eq(enquiry_cruise_line.enquiry_id, enquiryId)),
      db.delete(enquiry_cruise_destination).where(eq(enquiry_cruise_destination.enquiry_id, enquiryId)),
      db.delete(enquiry_passenger).where(eq(enquiry_passenger.enquiry_id, enquiryId)),
    ]);
  },
};
