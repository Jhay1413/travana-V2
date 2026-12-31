import { drizzle } from "drizzle-orm/pg-proxy";

/**
 * The real query builder over a driver that only records the SQL it is sent: nothing is connected to. For tests that
 * lock a query's shape. Use as: vi.mock("../../config/database", () => import("../../test/record-db"));
 */
export const sent: { text: string; params: unknown[] }[] = [];

/** Rows (in column order) to answer a statement matching the pattern with; everything else gets none. */
export const answers: { match: RegExp; rows: unknown[][] }[] = [];

export const db = drizzle(async (text, params) => {
  sent.push({ text, params });
  return { rows: answers.find((a) => a.match.test(text))?.rows ?? [] };
});

export function withDbTransaction<T>(fn: () => Promise<T>): Promise<T> {
  return fn();
}

export function resetRecordedSql(): void {
  sent.length = 0;
  answers.length = 0;
}

/** How many times `part` is written in the statement. */
export function timesIn(text: string, part: string): number {
  return text.split(part).length - 1;
}

/** One per run of the booking extras / commission subqueries: the last line-item table both of them read. */
export const LINE_ITEM_SUBQUERY = 'FROM "booking_airport_parking"';
