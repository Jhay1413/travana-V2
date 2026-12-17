import { describe, it, expect } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { dimensionCond, feedConds, FEED_DIMENSIONS, priceBucketCond, whenCond } from "./community-post.sql";
import type { CommunityFeedFilters } from "./community-post.types";

const render = (cond: SQL) => new PgDialect().sqlToQuery(cond);

const EMPTY: CommunityFeedFilters = {
  page: 1, pageSize: 24, when: "all", sort: "new", regions: [], dests: [], price: [], board: [], who: [], from: [],
};
const filters = (over: Partial<CommunityFeedFilters>): CommunityFeedFilters => ({ ...EMPTY, ...over });

describe("whenCond (Europe/London received day)", () => {
  it("has no condition for All posts", () => {
    expect(whenCond("all")).toBeUndefined();
  });
  it("today and yesterday compare the London day of created_at with London today", () => {
    const today = render(whenCond("today") as SQL).sql;
    expect(today).toContain("AT TIME ZONE 'Europe/London'");
    expect(today).toContain('"community_posts"."created_at"');
    expect(render(whenCond("yesterday") as SQL).sql).toMatch(/- 1$/);
  });
  it("this week is since Monday (date_trunc week)", () => {
    expect(render(whenCond("week") as SQL).sql).toContain("date_trunc('week'");
  });
});

describe("a pinned clock", () => {
  it("whenCond and the derived is_new use the given instant instead of now()", () => {
    const now = new Date("2026-03-30T10:00:00Z");
    for (const when of ["today", "yesterday", "week"] as const) {
      const q = render(whenCond(when, now) as SQL);
      expect(q.sql).not.toContain("now()");
      expect(q.params).toContain("2026-03-30T10:00:00.000Z");
    }
    expect(render(whenCond("today") as SQL).sql).toContain("now()");
    expect(feedConds(filters({ when: "today" }), undefined, now).map((c) => render(c).params).flat()).toContain("2026-03-30T10:00:00.000Z");
  });
});

describe("the destination filter", () => {
  it("compares trimmed lower-case names, so 'Crete ' and 'crete' are one destination", () => {
    const q = render(dimensionCond(filters({ dests: [" Crete "] }), "dests") as SQL);
    expect(q.params).toEqual(["crete"]);
    expect(q.sql).toContain("trim(");
  });
  it("reads the stored region directly (NOT NULL), without a COALESCE, so the index can be used", () => {
    expect(render(dimensionCond(filters({ regions: ["med"] }), "regions") as SQL).sql).not.toContain("COALESCE");
  });
});

describe("priceBucketCond (price per person, half the total)", () => {
  it("builds [from, to) bounds from the bucket and ignores posts with no price", () => {
    const u300 = render(priceBucketCond("u300"));
    expect(u300.sql).toContain("IS NOT NULL");
    expect(u300.sql).toContain("< $1");
    expect(u300.sql).not.toContain(">=");
    expect(u300.params).toEqual([300]);
    const mid = render(priceBucketCond("600"));
    expect(mid.params).toEqual([600, 1000]);
    const top = render(priceBucketCond("1000"));
    expect(top.sql).toContain(">= $1");
    expect(top.sql).not.toContain("<");
    expect(top.params).toEqual([1000]);
  });
  it("halves a total price (the 2-adult rule) in the expression", () => {
    expect(render(priceBucketCond("300")).sql).toContain("'total'");
  });
});

describe("dimensionCond", () => {
  it("is undefined for an inactive dimension", () => {
    for (const dim of FEED_DIMENSIONS) expect(dimensionCond(EMPTY, dim)).toBeUndefined();
  });
  it("matches regions, boards and audiences exactly and destinations case-insensitively", () => {
    expect(render(dimensionCond(filters({ regions: ["med", "other"] }), "regions") as SQL).params).toEqual(["med", "other"]);
    expect(render(dimensionCond(filters({ board: ["All Inclusive"] }), "board") as SQL).params).toEqual(["All Inclusive"]);
    expect(render(dimensionCond(filters({ who: ["Families"] }), "who") as SQL).params).toEqual(["Families"]);
    const dests = render(dimensionCond(filters({ dests: ["Costa Del Sol"] }), "dests") as SQL);
    expect(dests.sql).toContain("LOWER(");
    expect(dests.params).toEqual(["costa del sol"]);
  });
  it("'No flights' means a missing departure airport", () => {
    const from = render(dimensionCond(filters({ from: ["No flights", "Manchester"] }), "from") as SQL);
    expect(from.sql).toContain("COALESCE(NULLIF(trim(");
    expect(from.sql).toContain("'No flights'");
    expect(from.params).toEqual(["No flights", "Manchester"]);
  });
  it("ORs the selected price buckets", () => {
    const price = render(dimensionCond(filters({ price: ["u300", "1000"] }), "price") as SQL);
    expect(price.sql).toContain(" OR ");
    expect(price.params).toEqual([300, 1000]);
  });
});

describe("feedConds (each facet skips its own dimension)", () => {
  const all = filters({ when: "today", regions: ["med"], dests: ["Crete"], price: ["300"], board: ["BB"], who: ["Couples"], from: ["Gatwick"] });
  it("applies every active dimension for the rows", () => {
    expect(feedConds(all)).toHaveLength(FEED_DIMENSIONS.length);
  });
  it.each(FEED_DIMENSIONS)("leaves out %s when counting that facet, and keeps the other six", (dim) => {
    const conds = feedConds(all, dim);
    expect(conds).toHaveLength(FEED_DIMENSIONS.length - 1);
    const skipped = render(dimensionCond(all, dim) as SQL).sql;
    expect(conds.map((c) => render(c).sql)).not.toContain(skipped);
  });
  it("adds the search text and the older destination filter whatever dimension is skipped", () => {
    const withText = filters({ q: "sun", destination: "spain" });
    for (const dim of FEED_DIMENSIONS) expect(feedConds(withText, dim)).toHaveLength(2);
    const search = render(feedConds(withText)[0]);
    expect(search.params).toEqual(["%sun%"]);
    expect(search.sql).toContain('"user"."name"');
  });
  it("escapes LIKE wildcards in the search text", () => {
    expect(render(feedConds(filters({ q: "50%_off" }))[0]).params).toEqual(["%50\\%\\_off%"]);
  });
});
