import { describe, it, expect, beforeEach } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { COMMUNITY_POST_SOURCE_DEAL_FINDER, community_posts } from "@shared/schema";
import { dealFinderRepository } from "./deal-finder.repository";
import { dealFinderAdminRepository } from "./deal-finder-admin.repository";
import { communityPostRepository } from "../community-post/community-post.repository";
import { socialPostRepository } from "../social-post/social-post.repository";
import { truncateAll, makeOrg, makeBranch, makeUser } from "../../test/factories";
import type { Scope } from "../../utils/scope";
import type { DealFinderPostColumns } from "./deal-finder.types";

// DB-backed: the Deal finder feed (all vs mine), own hidden posts, the ownership guards on edit and remove, the
// content_updated_at rule, and what an agency's copy shows afterwards ("changed" / "withdrawn").

let me: string;
let other: string;
let orgA: string;
let shop1: string;
let staff: string;

const feedDefaults = { when: "all" as const, sort: "new" as const, regions: [], dests: [], price: [], board: [], who: [], from: [] };
const feedFilters = (owner: "all" | "mine", over: Record<string, unknown> = {}) => ({ page: 1, pageSize: 50, ...feedDefaults, owner, ...over });
const feed = (userId: string, owner: "all" | "mine") => dealFinderRepository.findFeedPaginated(feedFilters(owner), userId);
const ids = async (userId: string, owner: "all" | "mine") => (await feed(userId, owner)).rows.map((r) => r.id).sort();

function agentScope(): Scope {
  return { orgId: orgA, branchId: shop1, orgRole: "agent", orgRoles: ["agent"], userId: staff, branchType: "shop", ownsHomeworkerBranch: false };
}

async function makePost(over: Partial<typeof community_posts.$inferInsert> = {}) {
  const [row] = await db
    .insert(community_posts)
    .values({ external_id: `e-${Math.random()}`, title: "Costa", images: [{ url: "/u", sourceUrl: "https://x/a.jpg" }], ...over })
    .returning();
  return row;
}

/** A deal-finder row the way the service writes it. */
async function makeOwn(userId: string, over: Partial<typeof community_posts.$inferInsert> = {}) {
  const [row] = await db
    .insert(community_posts)
    .values({
      id: crypto.randomUUID(), source: COMMUNITY_POST_SOURCE_DEAL_FINDER, external_id: `df-${Math.random()}`, created_by: userId,
      title: "Own deal", form_values: { a: 1 }, ...over,
    })
    .returning();
  return row;
}

const columns = (over: Partial<DealFinderPostColumns> = {}): DealFinderPostColumns => ({
  title: "Own deal", subtitle: null, destination: null, country: null, hotel_name: null, tour_operator: null, departure_airport: null,
  board_basis: null, nights: null, travel_date: null, price: null, price_basis: null, currency: "GBP", deal_url: null, hashtags: [],
  hook: null, caption: null, who_for: null, region: "other",
  images: [{ url: "/u", sourceUrl: "https://x/a.jpg" }], source_image_urls: [], form_values: { a: 1 }, ...over,
});

const reload = async (id: string) => (await db.select().from(community_posts).where(eq(community_posts.id, id)))[0];

beforeEach(async () => {
  await truncateAll();
  await db.execute(sql`TRUNCATE TABLE "community_posts" CASCADE`);
  me = (await makeUser({ role: "deal_finder" })).id;
  other = (await makeUser({ role: "deal_finder" })).id;
  orgA = (await makeOrg()).id;
  shop1 = (await makeBranch(orgA, { name: "Shop 1" })).id;
  staff = (await makeUser()).id;
});

describe("feed: all vs mine", () => {
  it("all = what staff see plus my own live posts; mine = only mine", async () => {
    const scraper = await makePost({ title: "scraper" });
    const theirs = await makeOwn(other, { title: "theirs" });
    const mine = await makeOwn(me, { title: "mine" });
    const minePast = await makeOwn(me, { title: "mine past", travel_date: "2000-01-01" });
    await makePost({ title: "past", travel_date: "2000-01-01" });
    await makePost({ title: "withdrawn", status: "withdrawn" });
    await makePost({ title: "hidden", status: "hidden" });
    await makeOwn(me, { title: "mine withdrawn", status: "withdrawn" });

    expect(await ids(me, "all")).toEqual([scraper.id, theirs.id, mine.id, minePast.id].sort());
    expect(await ids(me, "mine")).toEqual([mine.id, minePast.id].sort());
    expect(await ids(other, "mine")).toEqual([theirs.id]);
    expect((await feed(me, "all")).total).toBe(4);
  });

  it("my own hidden post is visible to me (all and mine) and only to me", async () => {
    const hiddenMine = await makeOwn(me, { status: "hidden" });
    expect(await ids(me, "all")).toEqual([hiddenMine.id]);
    expect(await ids(me, "mine")).toEqual([hiddenMine.id]);
    expect((await feed(me, "all")).rows[0].status).toBe("hidden");
    expect(await ids(other, "all")).toEqual([]);
    expect(await ids(other, "mine")).toEqual([]);
  });

  it("another deal finder's hidden post never shows in my feed", async () => {
    await makeOwn(other, { status: "hidden" });
    expect(await ids(me, "all")).toEqual([]);
  });

  it("filters by search and destination, newest first, paginated", async () => {
    await makeOwn(me, { title: "Sunny Spain", destination: "Majorca" });
    await makeOwn(me, { title: "Greek Isles", destination: "Crete" });
    expect((await dealFinderRepository.findFeedPaginated(feedFilters("mine", { q: "sunny" }), me)).rows).toHaveLength(1);
    expect((await dealFinderRepository.findFeedPaginated(feedFilters("mine", { destination: "CRE" }), me)).rows[0].destination).toBe("Crete");
    const page = await dealFinderRepository.findFeedPaginated(feedFilters("mine", { page: 2, pageSize: 1 }), me);
    expect(page.total).toBe(2);
    expect(page.rows).toHaveLength(1);
  });
});

describe("the staff /community-posts feed includes deal-finder rows", () => {
  it("shows an active deal-finder deal to agency staff and hides it once hidden or withdrawn", async () => {
    const own = await makeOwn(me, { title: "From a deal finder" });
    const staffIds = async () => (await communityPostRepository.findVisiblePaginated({ page: 1, pageSize: 50, ...feedDefaults, added: "all" }, agentScope())).rows.map((r) => r.id);
    expect(await staffIds()).toEqual([own.id]);
    await db.update(community_posts).set({ status: "hidden" }).where(eq(community_posts.id, own.id));
    expect(await staffIds()).toEqual([]);
    await db.update(community_posts).set({ status: "withdrawn" }).where(eq(community_posts.id, own.id));
    expect(await staffIds()).toEqual([]);
  });

  it("the Super Admin list carries the creator's name", async () => {
    await makeOwn(me, { title: "x" });
    await makePost({ title: "scraper" });
    const { rows } = await communityPostRepository.findAllPaginated({ page: 1, pageSize: 50 });
    const names = Object.fromEntries(rows.map((r) => [r.title, r.creator_name]));
    expect(names).toEqual({ x: "Test User", scraper: null });
  });
});

describe("findOwnLive", () => {
  it("returns my live post (hidden too), not someone else's, not a withdrawn one", async () => {
    const mine = await makeOwn(me);
    const hidden = await makeOwn(me, { status: "hidden" });
    const gone = await makeOwn(me, { status: "withdrawn" });
    const theirs = await makeOwn(other);
    expect((await dealFinderRepository.findOwnLive(mine.id, me))?.id).toBe(mine.id);
    expect((await dealFinderRepository.findOwnLive(hidden.id, me))?.id).toBe(hidden.id);
    expect(await dealFinderRepository.findOwnLive(gone.id, me)).toBeNull();
    expect(await dealFinderRepository.findOwnLive(theirs.id, me)).toBeNull();
  });
});

describe("updateOwn", () => {
  it("is guarded by ownership: another deal finder changes nothing", async () => {
    const mine = await makeOwn(me, { title: "Mine" });
    expect(await dealFinderRepository.updateOwn(mine.id, other, columns({ title: "Hijacked" }), true)).toBeNull();
    expect((await reload(mine.id)).title).toBe("Mine");
  });

  it("does not touch a withdrawn post", async () => {
    const gone = await makeOwn(me, { status: "withdrawn" });
    expect(await dealFinderRepository.updateOwn(gone.id, me, columns({ title: "Back" }), true)).toBeNull();
    expect((await reload(gone.id)).status).toBe("withdrawn");
  });

  it("content_updated_at moves only on a real content change; form values alone never move it", async () => {
    const mine = await makeOwn(me);
    const before = (await reload(mine.id)).content_updated_at.getTime();
    await new Promise((r) => setTimeout(r, 20));

    await dealFinderRepository.updateOwn(mine.id, me, columns({ form_values: { a: 2 } }), false);
    const formOnly = await reload(mine.id);
    expect(formOnly.form_values).toEqual({ a: 2 });
    expect(formOnly.content_updated_at.getTime()).toBe(before);
    expect(formOnly.updated_at.getTime()).toBeGreaterThan(before);

    await dealFinderRepository.updateOwn(mine.id, me, columns({ price: "599.00", price_basis: "pp" }), true);
    const changed = await reload(mine.id);
    expect(changed.price).toBe("599.00");
    expect(changed.content_updated_at.getTime()).toBeGreaterThan(before);
  });

  it("never changes the status: a hidden post stays hidden", async () => {
    const hidden = await makeOwn(me, { status: "hidden" });
    await dealFinderRepository.updateOwn(hidden.id, me, columns({ title: "Edited" }), true);
    const row = await reload(hidden.id);
    expect(row.title).toBe("Edited");
    expect(row.status).toBe("hidden");
  });
});

describe("withdrawOwn", () => {
  it("withdraws my post and records when; withdrawing twice keeps the first time and says nothing changed", async () => {
    const mine = await makeOwn(me);
    const first = await dealFinderRepository.withdrawOwn(mine.id, me);
    expect(first?.changed).toBe(true);
    expect(first?.post.status).toBe("withdrawn");
    expect(first?.post.withdrawn_at).toBeInstanceOf(Date);
    await new Promise((r) => setTimeout(r, 20));
    const second = await dealFinderRepository.withdrawOwn(mine.id, me);
    expect(second?.changed).toBe(false);
    expect(second?.post.status).toBe("withdrawn");
    expect(second?.post.withdrawn_at?.getTime()).toBe(first?.post.withdrawn_at?.getTime());
  });

  it("is guarded by ownership and by source", async () => {
    const theirs = await makeOwn(other);
    expect(await dealFinderRepository.withdrawOwn(theirs.id, me)).toBeNull();
    expect((await reload(theirs.id)).status).toBe("active");
    // A scraper post can never be removed through here, even with a matching created_by.
    const scraper = await makePost({ created_by: me });
    expect(await dealFinderRepository.withdrawOwn(scraper.id, me)).toBeNull();
    expect((await reload(scraper.id)).status).toBe("active");
    expect(await dealFinderRepository.withdrawOwn(crypto.randomUUID(), me)).toBeNull();
  });

  it("a hidden post stays hidden, but once removed it is gone for its owner everywhere", async () => {
    const hidden = await makeOwn(me, { status: "hidden" });
    const removed = await dealFinderRepository.withdrawOwn(hidden.id, me);
    expect(removed?.changed).toBe(true);
    expect(removed?.post.status).toBe("hidden");
    expect(removed?.post.withdrawn_at).toBeInstanceOf(Date);
    // Gone: not in either feed, not readable, not editable.
    expect(await ids(me, "all")).toEqual([]);
    expect(await ids(me, "mine")).toEqual([]);
    expect(await dealFinderRepository.findOwnLive(hidden.id, me)).toBeNull();
    expect(await dealFinderRepository.updateOwn(hidden.id, me, columns({ title: "Edited" }), true)).toBeNull();
    expect((await reload(hidden.id)).title).toBe("Own deal");
    // A repeat remove is idempotent and reports no change (so nothing is logged twice).
    const again = await dealFinderRepository.withdrawOwn(hidden.id, me);
    expect(again?.changed).toBe(false);
    expect(again?.post.withdrawn_at?.getTime()).toBe(removed?.post.withdrawn_at?.getTime());
  });

  it("removed posts leave both feeds", async () => {
    const mine = await makeOwn(me);
    await dealFinderRepository.withdrawOwn(mine.id, me);
    expect(await ids(me, "all")).toEqual([]);
    expect(await ids(me, "mine")).toEqual([]);
  });
});

describe("Super Admin: unhide never brings a removed post back", () => {
  it("updateStatus('active') leaves a hidden post that has a withdrawal time hidden, while a plain hidden post can be unhidden", async () => {
    const plain = await makeOwn(me, { status: "hidden" });
    const removed = await makeOwn(me, { status: "hidden" });
    await dealFinderRepository.withdrawOwn(removed.id, me);

    expect(await communityPostRepository.updateStatus(removed.id, "active")).toBeNull();
    expect((await reload(removed.id)).status).toBe("hidden");
    expect((await communityPostRepository.updateStatus(plain.id, "active"))?.status).toBe("active");
    // Hiding still works on any post that is not withdrawn.
    expect((await communityPostRepository.updateStatus(plain.id, "hidden"))?.status).toBe("hidden");
  });
});

describe("Super Admin list of deal finders", () => {
  it("lists only deal finders with their post count (withdrawn and removed-while-hidden excluded)", async () => {
    await makeUser({ role: "Agent" });
    await makeOwn(me, { title: "a" });
    await makeOwn(me, { title: "b", status: "hidden" });
    await makeOwn(me, { title: "gone", status: "withdrawn" });
    const hiddenRemoved = await makeOwn(me, { title: "hidden removed", status: "hidden" });
    await dealFinderRepository.withdrawOwn(hiddenRemoved.id, me);
    await makeOwn(other, { title: "theirs" });

    const rows = await dealFinderAdminRepository.list();
    expect(rows.map((r) => r.id).sort()).toEqual([me, other].sort());
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId[me].postCount).toBe(2);
    expect(byId[other].postCount).toBe(1);
    expect(byId[me].banned).toBe(false);
  });

  it("works with no posts at all", async () => {
    const rows = await dealFinderAdminRepository.list();
    expect(rows.map((r) => r.postCount)).toEqual([0, 0]);
  });
});

describe("what an agency's copy shows", () => {
  const copyOf = async (communityPostId: string) => {
    const [source] = await db.select().from(community_posts).where(eq(community_posts.id, communityPostId));
    const deal = await socialPostRepository.createGeneral({
      title: "c", post: "", orgId: orgA, branchId: shop1, createdBy: staff, communityPostId, communitySourceContentAt: source.content_updated_at,
    });
    return deal.id;
  };
  const warning = async (dealId: string) => (await socialPostRepository.findGeneralRowInScope(dealId, agentScope()))?.communitySourceWarning ?? null;

  it("is 'changed' only after a real content edit, and 'withdrawn' after remove", async () => {
    const mine = await makeOwn(me);
    const dealId = await copyOf(mine.id);
    expect(await warning(dealId)).toBeNull();
    await new Promise((r) => setTimeout(r, 20));

    // Only the form values changed: no warning.
    await dealFinderRepository.updateOwn(mine.id, me, columns({ form_values: { a: 99 } }), false);
    expect(await warning(dealId)).toBeNull();

    // A real edit: the copy is told the deal changed.
    await dealFinderRepository.updateOwn(mine.id, me, columns({ price: "699.00" }), true);
    expect(await warning(dealId)).toBe("changed");

    await dealFinderRepository.withdrawOwn(mine.id, me);
    expect(await warning(dealId)).toBe("withdrawn");
  });
});
