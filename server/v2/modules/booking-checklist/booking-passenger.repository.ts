import { eq, inArray } from "drizzle-orm";
import { db } from "../../config/database";
import { bookingPassenger } from "@shared/schema";

/** The explicit "who travels" list of a booking. No rows = everyone saved on the client. */
export const bookingPassengerRepository = {
  /** Linked passenger ids per booking (a booking with no rows is absent). */
  async findLinks(bookingIds: string[]): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    if (bookingIds.length === 0) return out;
    const rows = await db
      .select({ bookingId: bookingPassenger.bookingId, passengerId: bookingPassenger.passengerId })
      .from(bookingPassenger)
      .where(inArray(bookingPassenger.bookingId, bookingIds));
    for (const r of rows) out.set(r.bookingId, [...(out.get(r.bookingId) ?? []), r.passengerId]);
    return out;
  },

  /** Replaces the list; an empty list removes every link (back to "everyone"). Run inside a transaction. */
  async replace(bookingId: string, passengerIds: string[]): Promise<void> {
    await db.delete(bookingPassenger).where(eq(bookingPassenger.bookingId, bookingId));
    if (passengerIds.length > 0) {
      await db.insert(bookingPassenger).values(passengerIds.map((passengerId) => ({ bookingId, passengerId })));
    }
  },
};
