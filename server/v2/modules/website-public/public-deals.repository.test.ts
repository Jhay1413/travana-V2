import { describe, it, expect, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

vi.mock("../../config/database", () => ({ db: {} }));
vi.mock("../../../config/database", () => ({ db: {} }));

import { notCommunityCopyCond as v2Cond } from "./public-deals.repository";
import { notCommunityCopyCond as v1Cond } from "../../../repositories/public-deals.repository";

const render = (cond: ReturnType<typeof v2Cond>) => new PgDialect().sqlToQuery(cond).sql;

// Quotes made from a Community Post never reach the public website: both public-deals repositories carry the same filter.
describe.each([
  ["v2 website-public", v2Cond],
  ["v1 public-deals", v1Cond],
])("%s notCommunityCopyCond", (_name, cond) => {
  it("excludes a quote whose travel deal points at a community post", () => {
    const sql = render(cond());
    expect(sql).toContain("NOT EXISTS");
    expect(sql).toContain('"travel_deal"."quote_id" = "quote_table"."id"');
    expect(sql).toContain('"travel_deal"."community_post_id" IS NOT NULL');
  });
});
