import { describe, it, expect, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

const joins = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock("../../config/database", () => {
  const chain: object = new Proxy({}, {
    get(_t, prop) {
      if (prop === "then") return (resolve: (v: unknown) => unknown) => Promise.resolve([]).then(resolve);
      if (prop === "leftJoin") return (...args: unknown[]) => { joins.calls.push(args); return chain; };
      return () => chain;
    },
  });
  return { db: new Proxy({}, { get: () => () => chain }), withDbTransaction: (fn: () => unknown) => fn() };
});

import { neonClientRepository } from "./neon-client.repository";

describe("countDealsByClientIds booking count", () => {
  it("joins only LIVE bookings on a real deal (not LOST, not inactive, not a test deal; NULLs count) - same rule as countByClientId", async () => {
    await neonClientRepository.countDealsByClientIds(["c1"]);
    const bookingJoin = joins.calls[joins.calls.length - 1]; // the booking join is the last leftJoin
    const on = new PgDialect().sqlToQuery(bookingJoin[1] as SQL).sql;
    expect(on).toContain('"booking_table"."transaction_id" = "transaction"."id"');
    expect(on).toContain('"transaction"."is_test" IS NOT TRUE');
    expect(on).toContain(`"booking_table"."booking_status" <> 'LOST'`);
    expect(on).toContain('"booking_table"."is_active" IS NULL');
  });
});
