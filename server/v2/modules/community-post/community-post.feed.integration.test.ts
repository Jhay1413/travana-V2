// Needs a live Postgres: run with `npm run test:integration` (not part of `npm test`).
// The shared Community posts feed query on the test database: facet counts that exclude their own dimension, the Europe/London
// received-time tabs, price-per-person buckets, the per-shop copy scope, and the Deal finder feed (all / mine) with facets.
import { describe, it, expect, beforeEach } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "../../config/database";
import { community_posts } from "@shared/schema";
import { communityRegionFor } from "@shared/community/community-region";
import type { CommunityPriceKey } from "@shared/community/community-feed.contract";
import { communityPostRepository, findCommunityFeed } from "./community-post.repository";
import { visibleToStaff } from "./community-post.sql";
import { dealFinderRepository } from "../deal-finder/deal-finder.repository";
import { socialPostRepository } from "../social-post/social-post.repository";
import { truncateAll, makeOrg, makeBranch, makeUser } from "../../test/factories";
import type { Scope } from "../../utils/scope";
import type { CommunityFacets, CommunityFeedFilters, CommunitySummary } from "./community-post.types";

let orgA: string;
let shop1: string;
let shop2: string;
let userId: string;

const scope = (over: Partial<Scope> = {}): Scope => ({ orgId: orgA, branchId: shop1, orgRole: "agent", orgRoles: ["agent"], userId, branchType: "shop", ownsHomeworkerBranch: false, ...over });
const agent1 = () => scope();
const agent2 = () => scope({ branchId: shop2 });

const base: CommunityFeedFilters = { page: 1, pageSize: 50, when: "all", sort: "new", regions: [], dests: [], price: [], board: [], who: [], from: [] };
/** The raw page (facets and summary are null after page 1). */
const feedRaw = (over: Partial<CommunityFeedFilters> = {}, s: Scope = agent1()) =>
  communityPostRepository.findVisiblePaginated({ ...base, ...over, added: "all" }, s);
/** Page 1, with the facets and summary present. */
const feed = async (over: Partial<CommunityFeedFilters> = {}, s: Scope = agent1()) => {
  const page = await feedRaw(over, s);
  return { ...page, facets: page.facets as CommunityFacets, summary: page.summary as CommunitySummary };
};
const titles = (rows: { title: string }[]) => rows.map((r) => r.title).sort();
const facetMap = (list: { value: string; count: number }[]) => Object.fromEntries(list.map((v) => [v.value, v.count]));
const regionMap = (list: { key: string; count: number }[]) => Object.fromEntries(list.map((v) => [v.key, v.count]));

async function makePost(over: Partial<typeof community_posts.$inferInsert> = {}) {
  const country = over.country === undefined ? "Spain" : over.country;
  const [row] = await db
    .insert(community_posts)
    .values({
      external_id: `e-${Math.random()}`, title: "Deal", country, destination: "Majorca", region: communityRegionFor(country), images: [], price: "400.00", price_basis: "pp",
      ...over,
    })
    .returning();
  return row;
}

beforeEach(async () => {
  await truncateAll();
  await db.execute(sql`TRUNCATE TABLE "community_posts" CASCADE`);
  orgA = (await makeOrg()).id;
  shop1 = (await makeBranch(orgA, { name: "Shop 1" })).id;
  shop2 = (await makeBranch(orgA, { name: "Shop 2" })).id;
  userId = (await makeUser()).id;
});

describe("facets count with every OTHER filter applied, never their own", () => {
  beforeEach(async () => {
    await makePost({ title: "A", country: "Spain", destination: "Majorca", board_basis: "All Inclusive", who_for: "Families", departure_airport: "Manchester", price: "400.00" });
    await makePost({ title: "B", country: "Spain", destination: "Crete", board_basis: "Bed and Breakfast", who_for: "Couples", departure_airport: null, price: "1200.00", price_basis: "total" });
    await makePost({ title: "C", country: "Jamaica", destination: "Montego Bay", board_basis: "All Inclusive", who_for: "Families", departure_airport: "Gatwick", price: "1500.00" });
    await makePost({ title: "D", country: "Thailand", destination: "Phuket", board_basis: null, who_for: null, departure_airport: "Manchester", price: null, price_basis: null });
  });

  it("with no filter every facet counts the whole feed; the regions list keeps tile order, zero tiles and 'other' only when it has posts", async () => {
    const f = (await feed()).facets;
    expect(regionMap(f.regions)).toEqual({ med: 2, car: 1, usa: 0, uae: 0, uk: 0, lodge: 0, cruise: 0, other: 1 });
    expect(f.regions.map((r) => r.key)).toEqual(["med", "car", "usa", "uae", "uk", "lodge", "cruise", "other"]);
    expect(f.regions[0]).toMatchObject({ label: "Mediterranean" });
    expect(facetMap(f.dests)).toEqual({ Majorca: 1, Crete: 1, "Montego Bay": 1, Phuket: 1 });
    expect(facetMap(f.board)).toEqual({ "All Inclusive": 2, "Bed and Breakfast": 1 });
    expect(facetMap(f.who)).toEqual({ Families: 2, Couples: 1, "Adults only": 0, Groups: 0 });
    expect(f.who.map((w) => w.value)).toEqual(["Families", "Couples", "Adults only", "Groups"]);
    expect(facetMap(f.from)).toEqual({ Manchester: 2, Gatwick: 1, "No flights": 1 });
  });

  it("a region filter narrows every facet except the regions list itself", async () => {
    const page = await feed({ regions: ["med"] });
    expect(titles(page.rows)).toEqual(["A", "B"]);
    expect(page.total).toBe(2);
    expect(regionMap(page.facets.regions)).toMatchObject({ med: 2, car: 1, other: 1 });
    expect(facetMap(page.facets.dests)).toEqual({ Majorca: 1, Crete: 1 });
    expect(facetMap(page.facets.board)).toEqual({ "All Inclusive": 1, "Bed and Breakfast": 1 });
    expect(facetMap(page.facets.from)).toEqual({ Manchester: 1, "No flights": 1 });
  });

  it("two filters: each facet applies the other one", async () => {
    const page = await feed({ regions: ["med"], board: ["All Inclusive"] });
    expect(titles(page.rows)).toEqual(["A"]);
    // regions applies the board filter (not the region filter)
    expect(regionMap(page.facets.regions)).toEqual({ med: 1, car: 1, usa: 0, uae: 0, uk: 0, lodge: 0, cruise: 0 });
    // "other" has no matching post and is not selected, so it is not listed
    expect(page.facets.regions.map((r) => r.key)).not.toContain("other");
    // board applies the region filter (not the board filter)
    expect(facetMap(page.facets.board)).toEqual({ "All Inclusive": 1, "Bed and Breakfast": 1 });
    expect(facetMap(page.facets.dests)).toEqual({ Majorca: 1 });
  });

  it("an active value with no matches stays listed with count 0 so it can be unticked; the summary ignores the filters", async () => {
    const page = await feed({ dests: ["Crete"], board: ["All Inclusive"], from: ["Gatwick"] });
    expect(page.rows).toHaveLength(0);
    // dests counts with board + from applied (only C matches); the selected Crete stays listed with 0
    expect(facetMap(page.facets.dests)).toEqual({ "Montego Bay": 1, Crete: 0 });
    // from counts with dests + board applied (nothing matches); the selected Gatwick stays listed with 0
    expect(facetMap(page.facets.from)).toEqual({ Gatwick: 0 });
    expect(page.summary.all).toBe(4);
    const none = await feed({ dests: ["crete"], regions: ["car"] });
    expect(facetMap(none.facets.dests)).toMatchObject({ "Montego Bay": 1 });
    expect(facetMap((await feed({ regions: ["other"] })).facets.dests)).toEqual({ Phuket: 1 });
  });

  it("filters by destination (any case), audience, flying from, and 'No flights'", async () => {
    expect(titles((await feed({ dests: ["CRETE", "majorca"] })).rows)).toEqual(["A", "B"]);
    expect(titles((await feed({ who: ["Families"] })).rows)).toEqual(["A", "C"]);
    expect(titles((await feed({ from: ["Manchester"] })).rows)).toEqual(["A", "D"]);
    expect(titles((await feed({ from: ["No flights"] })).rows)).toEqual(["B"]);
    expect(titles((await feed({ from: ["No flights", "Gatwick"] })).rows)).toEqual(["B", "C"]);
  });

  it("searches title, destination, hotel, caption and the poster's name (case-insensitive)", async () => {
    await makePost({ title: "Zed", caption: "Great for sunseekers", hotel_name: "Hotel Sol" });
    expect(titles((await feed({ q: "SUNSEEKERS" })).rows)).toEqual(["Zed"]);
    expect(titles((await feed({ q: "hotel sol" })).rows)).toEqual(["Zed"]);
    expect(titles((await feed({ q: "montego" })).rows)).toEqual(["C"]);
    const dana = (await makeUser({ name: "Dana Finder" })).id;
    await makePost({ title: "Posted", created_by: dana, source: "deal-finder" });
    expect(titles((await feed({ q: "dana fin" })).rows)).toEqual(["Posted"]);
    // wildcards in the text are plain characters
    expect((await feed({ q: "%" })).rows).toHaveLength(0);
  });

  it("sorts newest first, by price per person (no price last) and by departing soonest (no date last)", async () => {
    const early = await makePost({ title: "Early", travel_date: "2099-01-01", price: "900.00" });
    await makePost({ title: "Late", travel_date: "2099-06-01", price: "100.00" });
    await db.execute(sql`UPDATE community_posts SET created_at = now() - interval '1 hour' WHERE id = ${early.id}`);
    const price = (await feed({ sort: "price" })).rows.map((r) => r.title);
    expect(price.slice(0, 2)).toEqual(["Late", "A"]);
    expect(price[price.length - 1]).toBe("D");
    const soon = (await feed({ sort: "soon" })).rows.map((r) => r.title);
    expect(soon.slice(0, 2)).toEqual(["Early", "Late"]);
    const newest = (await feed({ sort: "new" })).rows.map((r) => r.title);
    // "Early" was received an hour ago, so it is the oldest
    expect(newest[newest.length - 1]).toBe("Early");
    expect(newest.indexOf("Early")).toBeGreaterThan(newest.indexOf("Late"));
  });

  it("pages the rows and reports the whole filtered total", async () => {
    const page2 = await feed({ page: 2, pageSize: 3 });
    expect(page2.rows).toHaveLength(1);
    expect(page2.total).toBe(4);
  });
});

describe("price per person buckets (a total is halved: the 2-adult rule)", () => {
  const cases: [string, string, string, CommunityPriceKey][] = [
    ["pp 299.99", "299.99", "pp", "u300"],
    ["pp 300", "300.00", "pp", "300"],
    ["total 1199.98 = 599.99", "1199.98", "total", "300"],
    ["total 1200 = 600", "1200.00", "total", "600"],
    ["pp 999.99", "999.99", "pp", "600"],
    ["pp 1000", "1000.00", "pp", "1000"],
    ["total 4000 = 2000", "4000.00", "total", "1000"],
  ];
  beforeEach(async () => {
    for (const [title, price, basis] of cases) await makePost({ title, price, price_basis: basis });
    await makePost({ title: "no price", price: null, price_basis: null });
    await makePost({ title: "no basis", price: "250.00", price_basis: null });
  });

  it("counts each bucket, leaves a post with no price out of every bucket, and treats a missing basis as per person", async () => {
    const f = (await feed()).facets.price;
    expect(f.map((p) => p.key)).toEqual(["u300", "300", "600", "1000"]);
    expect(f.map((p) => p.label)).toEqual(["Under £300", "£300 to £600", "£600 to £1,000", "£1,000 and over"]);
    expect(Object.fromEntries(f.map((p) => [p.key, p.count]))).toEqual({ u300: 2, "300": 2, "600": 2, "1000": 2 });
  });

  it("filters by bucket (several buckets are OR-ed) and exposes the price per person on each item", async () => {
    const mid = await feed({ price: ["300"] });
    expect(titles(mid.rows)).toEqual(["pp 300", "total 1199.98 = 599.99"]);
    expect(mid.rows.find((r) => r.title === "total 1199.98 = 599.99")?.price_per_person).toBe("599.99");
    expect(mid.rows.find((r) => r.title === "pp 300")?.price_per_person).toBe("300.00");
    expect(titles((await feed({ price: ["u300", "1000"] })).rows)).toEqual(["no basis", "pp 1000", "pp 299.99", "total 4000 = 2000"]);
    // the price facet itself ignores the price filter
    expect((await feed({ price: ["300"] })).facets.price.map((p) => p.count)).toEqual([2, 2, 2, 2]);
  });
});

describe("received-time tabs use the Europe/London calendar (clock pinned)", () => {
  // Each case pins "now" and lists the instants (UTC) of the posts and which tabs they belong to, so a London midnight, the Monday
  // boundary and the 29 Mar / 25 Oct 2026 clock-change days (a 23-hour and a 25-hour day) are exact, not offsets of 86,400 seconds.
  const cases: { name: string; now: string; posts: string[]; today: string[]; yesterday: string[]; week: string[] }[] = [
    {
      name: "Monday 30 Mar 2026 (BST, the day after the clocks went forward): this week is only today",
      now: "2026-03-30T10:00:00Z",
      posts: ["2026-03-29T23:00:00Z", "2026-03-29T00:00:00Z", "2026-03-29T22:59:59Z", "2026-03-28T23:59:59Z"],
      today: ["2026-03-29T23:00:00Z"],
      yesterday: ["2026-03-29T00:00:00Z", "2026-03-29T22:59:59Z"],
      week: ["2026-03-29T23:00:00Z"],
    },
    {
      name: "Sunday 29 Mar 2026 (the 23-hour clock-change day): this week runs back to Monday 23 Mar",
      now: "2026-03-29T12:00:00Z",
      posts: ["2026-03-29T00:00:00Z", "2026-03-28T23:59:59Z", "2026-03-28T00:00:00Z", "2026-03-27T23:59:59Z", "2026-03-23T00:00:00Z", "2026-03-22T23:59:59Z"],
      today: ["2026-03-29T00:00:00Z"],
      yesterday: ["2026-03-28T23:59:59Z", "2026-03-28T00:00:00Z"],
      week: ["2026-03-29T00:00:00Z", "2026-03-28T23:59:59Z", "2026-03-28T00:00:00Z", "2026-03-27T23:59:59Z", "2026-03-23T00:00:00Z"],
    },
    {
      name: "Monday 26 Oct 2026 (the day after the 25-hour day): yesterday starts at 23:00Z on the 24th",
      now: "2026-10-26T12:00:00Z",
      posts: ["2026-10-26T00:00:00Z", "2026-10-25T23:59:59Z", "2026-10-24T23:00:00Z", "2026-10-24T22:59:59Z"],
      today: ["2026-10-26T00:00:00Z"],
      yesterday: ["2026-10-25T23:59:59Z", "2026-10-24T23:00:00Z"],
      week: ["2026-10-26T00:00:00Z"],
    },
    {
      name: "Wednesday 28 Oct 2026 (GMT): this week starts at Monday 26 Oct 00:00",
      now: "2026-10-28T12:00:00Z",
      posts: ["2026-10-28T00:00:00Z", "2026-10-27T23:59:59Z", "2026-10-26T00:00:00Z", "2026-10-25T23:59:59Z"],
      today: ["2026-10-28T00:00:00Z"],
      yesterday: ["2026-10-27T23:59:59Z"],
      week: ["2026-10-28T00:00:00Z", "2026-10-27T23:59:59Z", "2026-10-26T00:00:00Z"],
    },
    {
      name: "Sunday 25 Oct 2026 (the 25-hour clock-change day itself)",
      now: "2026-10-25T12:00:00Z",
      posts: ["2026-10-24T23:00:00Z", "2026-10-24T22:59:59Z", "2026-10-18T23:00:00Z", "2026-10-18T22:59:59Z"],
      today: ["2026-10-24T23:00:00Z"],
      yesterday: ["2026-10-24T22:59:59Z"],
      // Monday 19 Oct is still BST, so its London midnight is 2026-10-18T23:00:00Z; one second earlier is still Sunday
      week: ["2026-10-24T23:00:00Z", "2026-10-24T22:59:59Z", "2026-10-18T23:00:00Z"],
    },
  ];

  const feedAt = async (now: string, over: Partial<CommunityFeedFilters> = {}) => {
    const page = await findCommunityFeed({ filters: { ...base, ...over }, base: visibleToStaff(), now: new Date(now) });
    return { ...page, facets: page.facets as CommunityFacets, summary: page.summary as CommunitySummary };
  };
  const seed = async (instants: string[]) => {
    for (const [i, at] of instants.entries()) {
      await makePost({ external_id: `t-${i}`, title: at, country: "Spain", created_at: new Date(at) });
    }
  };
  const sorted = (list: string[]) => [...list].sort();

  it.each(cases)("$name", async ({ now, posts, today, yesterday, week }) => {
    await seed(posts);
    const { facets, summary } = await feedAt(now);
    expect(facets.when).toEqual({ today: today.length, yesterday: yesterday.length, week: week.length, all: posts.length });
    expect(titles((await feedAt(now, { when: "today" })).rows)).toEqual(sorted(today));
    expect(titles((await feedAt(now, { when: "yesterday" })).rows)).toEqual(sorted(yesterday));
    const weekPage = await feedAt(now, { when: "week" });
    expect(titles(weekPage.rows)).toEqual(sorted(week));
    expect(weekPage.total).toBe(week.length);
    // "New" = received today on the pinned clock
    const all = await feedAt(now);
    expect(all.rows.filter((r) => r.is_new).map((r) => r.title).sort()).toEqual(sorted(today));
    expect(summary).toEqual({ all: posts.length, newToday: today.length });
  });

  it("the tab counts ignore the tab filter but follow the others", async () => {
    await seed(cases[3].posts);
    const page = await feedAt(cases[3].now, { when: "today", regions: ["car"] });
    expect(page.rows).toHaveLength(0);
    expect(page.facets.when).toEqual({ today: 0, yesterday: 0, week: 0, all: 0 });
    expect((await feedAt(cases[3].now, { when: "today", regions: ["med"] })).facets.when.all).toBe(cases[3].posts.length);
  });
});

describe("paging and the page-1-only facets", () => {
  it("pages with tied prices (and tied travel dates) are disjoint and complete, in a stable order", async () => {
    for (let i = 0; i < 7; i += 1) await makePost({ title: `Tie ${i}`, price: "500.00", travel_date: "2099-05-01" });
    await makePost({ title: "Cheap", price: "100.00", travel_date: "2099-04-01" });
    for (const sort of ["price", "soon", "new"] as const) {
      const seen: string[] = [];
      for (let page = 1; page <= 3; page += 1) {
        const result = await feedRaw({ sort, page, pageSize: 3 });
        expect(result.total).toBe(8);
        seen.push(...result.rows.map((r) => r.id));
      }
      expect(new Set(seen).size).toBe(8);
      const again: string[] = [];
      for (let page = 1; page <= 3; page += 1) again.push(...(await feedRaw({ sort, page, pageSize: 3 })).rows.map((r) => r.id));
      expect(again).toEqual(seen);
    }
    expect((await feedRaw({ sort: "price", page: 1, pageSize: 3 })).rows[0].title).toBe("Cheap");
  });

  it("facets and the summary come with page 1 only; page 2 returns the rows and the filtered total with null facets and summary", async () => {
    await makePost({ title: "a" });
    await makePost({ title: "b" });
    await makePost({ title: "c", country: "Jamaica" });
    const first = await feedRaw({ regions: ["med"], page: 1, pageSize: 1 });
    expect(first.facets).not.toBeNull();
    expect(first.summary).toEqual({ all: 3, newToday: 3 });
    expect(first.total).toBe(2);
    const second = await feedRaw({ regions: ["med"], page: 2, pageSize: 1 });
    expect(second.facets).toBeNull();
    expect(second.summary).toBeNull();
    expect(second.total).toBe(2);
    expect(second.rows).toHaveLength(1);
    expect((await feedRaw({ regions: ["med"], page: 3, pageSize: 1 })).rows).toHaveLength(0);
  });

  it("groups the destination facet without regard to case or surrounding spaces, with one representative spelling", async () => {
    await makePost({ title: "1", destination: "Majorca, Alcudia" });
    await makePost({ title: "2", destination: "majorca, alcudia " });
    await makePost({ title: "3", destination: "Crete" });
    const f = (await feed()).facets;
    expect(f.dests).toHaveLength(2);
    expect(f.dests[0].count).toBe(2);
    expect(f.dests[0].value.trim().toLowerCase()).toBe("majorca, alcudia");
    // a destination with a comma filters like any other (the client escapes the comma in the query)
    expect(titles((await feed({ dests: ["Majorca, Alcudia"] })).rows)).toEqual(["1", "2"]);
    expect(titles((await feed({ dests: ["MAJORCA, ALCUDIA"] })).rows)).toEqual(["1", "2"]);
  });

  it("a post inserted without a tile gets 'other' (NOT NULL default) and counts as Other", async () => {
    const [row] = await db.insert(community_posts).values({ external_id: "no-region", title: "No tile" }).returning();
    expect(row.region).toBe("other");
    expect(regionMap((await feed({ regions: ["other"] })).facets.regions).other).toBe(1);
  });
});

describe("who sees what (scope and visibility rules are unchanged)", () => {
  it("hidden, withdrawn and past-travel posts stay out of the rows, every facet and the summary", async () => {
    await makePost({ title: "live", destination: "Majorca" });
    await makePost({ title: "hidden", status: "hidden", destination: "Hiddenville" });
    await makePost({ title: "withdrawn", status: "withdrawn", destination: "Gone" });
    await makePost({ title: "past", travel_date: "2000-01-01", destination: "Past" });
    const page = await feed();
    expect(titles(page.rows)).toEqual(["live"]);
    expect(facetMap(page.facets.dests)).toEqual({ Majorca: 1 });
    expect(page.facets.when.all).toBe(1);
    expect(page.summary.all).toBe(1);
  });

  it("the added filter narrows the rows AND the facets per shop, while the summary stays the whole feed; copies are per shop", async () => {
    const one = await makePost({ title: "one", destination: "Majorca" });
    await makePost({ title: "two", destination: "Crete" });
    await socialPostRepository.createGeneral({ title: "c", post: "", orgId: orgA, branchId: shop1, createdBy: userId, communityPostId: one.id, communitySourceContentAt: one.content_updated_at });

    const notAdded = await communityPostRepository.findVisiblePaginated({ ...base, added: "not_added" }, agent1());
    expect(titles(notAdded.rows)).toEqual(["two"]);
    expect(facetMap(notAdded.facets.dests)).toEqual({ Crete: 1 });
    expect(notAdded.summary.all).toBe(2);

    const added = await communityPostRepository.findVisiblePaginated({ ...base, added: "added" }, agent1());
    expect(titles(added.rows)).toEqual(["one"]);
    expect(added.rows[0].added_post_id).not.toBeNull();

    // another shop of the same agency has added nothing
    const other = await communityPostRepository.findVisiblePaginated({ ...base, added: "added" }, agent2());
    expect(other.rows).toHaveLength(0);
    expect((await feed({}, agent2())).rows.every((r) => r.added_post_id === null)).toBe(true);
  });
});

describe("the Deal finder feed (same query): all / mine with facets", () => {
  let me: string;
  let other: string;
  const df = (owner: "all" | "mine", over: Partial<CommunityFeedFilters> = {}) => dealFinderRepository.findFeedPaginated({ ...base, ...over, owner }, me);

  beforeEach(async () => {
    me = (await makeUser({ name: "Mina Finder" })).id;
    other = (await makeUser({ name: "Omar Finder" })).id;
    await makePost({ title: "mine live", source: "deal-finder", created_by: me, country: "Spain", destination: "Majorca" });
    await makePost({ title: "mine hidden", source: "deal-finder", created_by: me, status: "hidden", country: "Spain", destination: "Crete" });
    await makePost({ title: "mine past", source: "deal-finder", created_by: me, travel_date: "2000-01-01", country: "Jamaica", destination: "Negril" });
    await makePost({ title: "mine removed", source: "deal-finder", created_by: me, status: "withdrawn", withdrawn_at: new Date(), destination: "Removed" });
    await makePost({ title: "other live", source: "deal-finder", created_by: other, country: "Spain", destination: "Majorca" });
    await makePost({ title: "other hidden", source: "deal-finder", created_by: other, status: "hidden", destination: "Secret" });
    await makePost({ title: "scraper", country: "Jamaica", destination: "Montego Bay" });
  });

  it("all = what staff see plus my own live posts (hidden and past included); mine = my live posts only", async () => {
    expect(titles((await df("all")).rows)).toEqual(["mine hidden", "mine live", "mine past", "other live", "scraper"]);
    expect(titles((await df("mine")).rows)).toEqual(["mine hidden", "mine live", "mine past"]);
  });

  it("facets and the summary follow the same visibility", async () => {
    const all = await df("all");
    expect(facetMap(all.facets.dests)).toEqual({ Majorca: 2, Crete: 1, Negril: 1, "Montego Bay": 1 });
    expect(all.summary.all).toBe(5);
    const mine = await df("mine");
    expect(facetMap(mine.facets.dests)).toEqual({ Majorca: 1, Crete: 1, Negril: 1 });
    expect(regionMap(mine.facets.regions)).toMatchObject({ med: 2, car: 1 });
    expect(mine.summary.all).toBe(3);
    const filtered = await df("mine", { regions: ["car"] });
    expect(titles(filtered.rows)).toEqual(["mine past"]);
    expect(regionMap(filtered.facets.regions)).toMatchObject({ med: 2, car: 1 });
    expect(facetMap(filtered.facets.dests)).toEqual({ Negril: 1 });
  });

  it("each row carries the poster's name (null for scraper posts), owner and status; search finds the poster", async () => {
    const rows = (await df("all")).rows;
    const byTitle = Object.fromEntries(rows.map((r) => [r.title, r]));
    expect(byTitle["mine live"]).toMatchObject({ poster_name: "Mina Finder", created_by: me, status: "active" });
    expect(byTitle["other live"]).toMatchObject({ poster_name: "Omar Finder", created_by: other });
    expect(byTitle["scraper"].poster_name).toBeNull();
    expect(titles((await df("all", { q: "omar" })).rows)).toEqual(["other live"]);
  });
});
