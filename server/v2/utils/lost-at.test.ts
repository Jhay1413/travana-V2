import { describe, expect, it } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { quote } from "@shared/schema";
import { lostAtPatch } from "./lost-at";

const dialect = new PgDialect();
const render = (value: SQL) => dialect.sqlToQuery(value);

describe("lostAtPatch", () => {
  it("does nothing when the status is not part of the write", () => {
    expect(lostAtPatch(quote.quote_status, quote.lost_at, "lost", undefined)).toEqual({});
  });

  it("clears lost_at when the status moves to anything but lost", () => {
    expect(lostAtPatch(quote.quote_status, quote.lost_at, "lost", "quoted")).toEqual({ lost_at: null });
    expect(lostAtPatch(quote.quote_status, quote.lost_at, "lost", null)).toEqual({ lost_at: null });
  });

  it("stamps now() only when the row was not already lost", () => {
    const patch = lostAtPatch(quote.quote_status, quote.lost_at, "lost", "lost");
    const { sql: text, params } = render(patch.lost_at as SQL);
    expect(text).toContain("CASE WHEN");
    expect(text).toContain("IS DISTINCT FROM");
    expect(text).toContain("THEN now() ELSE");
    expect(text).toContain('"lost_at"');
    expect(params).toEqual(["lost"]);
  });
});
