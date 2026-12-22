import { and, eq, sql } from "drizzle-orm";
import { accomodation_list, destination, resorts, room_type } from "@shared/schema";
import { db } from "../../config/database";

// Reads (and one lock) for adding a hotel or resort from iSell when a booking is saved. The inserts themselves go through the
// catalogue's own repositories (resort and accommodation settings), in the booking's transaction.

const squash = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();
const nameEq = (column: typeof resorts.name | typeof accomodation_list.name, name: string) => sql`lower(regexp_replace(trim(${column}), '[[:space:]]+', ' ', 'g')) = ${squash(name)}`;

export const isellCatalogueRepository = {
  /** Serialises two saves that add the same name at once (released when the surrounding transaction ends). */
  async lock(key: string): Promise<void> {
    await db.execute(sql`select pg_advisory_xact_lock(hashtext(${`isell-catalogue|${squash(key)}`}))`);
  },

  /** The country of an existing destination, or null when there is no such destination. */
  async destinationCountry(destinationId: string): Promise<string | null | undefined> {
    const [row] = await db.select({ countryId: destination.country_id }).from(destination).where(eq(destination.id, destinationId)).limit(1);
    return row === undefined ? undefined : row.countryId;
  },

  /** The destination of an existing resort; undefined when there is no such resort. */
  async resortDestination(resortId: string): Promise<string | null | undefined> {
    const [row] = await db.select({ destinationId: resorts.destination_id }).from(resorts).where(eq(resorts.id, resortId)).limit(1);
    return row === undefined ? undefined : row.destinationId;
  },

  async findResortId(destinationId: string, name: string): Promise<string | null> {
    const rows = await db.select({ id: resorts.id }).from(resorts).where(and(eq(resorts.destination_id, destinationId), nameEq(resorts.name, name))).limit(2);
    return rows.length === 1 ? rows[0].id : null;
  },

  async findRoomTypeId(name: string): Promise<string | null> {
    const rows = await db.select({ id: room_type.id }).from(room_type).where(sql`lower(regexp_replace(trim(${room_type.name}), '[[:space:]]+', ' ', 'g')) = ${squash(name)}`).limit(2);
    return rows.length === 1 ? rows[0].id : null;
  },

  async findHotelId(resortId: string, name: string): Promise<string | null> {
    const rows = await db.select({ id: accomodation_list.id }).from(accomodation_list).where(and(eq(accomodation_list.resorts_id, resortId), nameEq(accomodation_list.name, name))).limit(2);
    return rows.length === 1 ? rows[0].id : null;
  },
};
