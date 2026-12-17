import { describe, it, expect, beforeEach } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { community_posts } from "@shared/schema";
import { communityPostRepository, londonDateAt } from "./community-post.repository";
import { socialPostRepository } from "../social-post/social-post.repository";
import { truncateAll, makeOrg, makeBranch, makeUser } from "../../test/factories";
import { isUniqueViolation } from "../../utils/pg-errors";
import type { Scope } from "../../utils/scope";

// DB-backed: the staff feed, "added" resolved only inside the caller's own general-post scope, the visibility
// rules, and the once-per-shop unique index.

let orgA: string;
let orgB: string;
let shop1: string;
let shop2: string;
let shopB: string;
let userId: string;

function scope(over: Partial<Scope>): Scope {
  return { orgId: orgA, branchId: shop1, orgRole: "agent", orgRoles: ["agent"], userId, branchType: "shop", ownsHomeworkerBranch: false, ...over };
}
const agent1 = () => scope({});
const agent2 = () => scope({ branchId: shop2 });
const admin = () => scope({ orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null });
const otherOrgAgent = () => scope({ orgId: orgB, branchId: shopB });
const smm = () => scope({ orgRole: "social_media_manager", orgRoles: ["social_media_manager"], branchId: shop2 });
const bm1 = () => scope({ orgRole: "branch_manager", orgRoles: ["branch_manager"] });
const adminShop1 = () => scope({ orgRole: "org_admin", orgRoles: ["org_admin"] });
const platformNoOrg = () => scope({ orgId: "", orgRole: "platform_admin", orgRoles: ["platform_admin"], branchId: null });
const platformInside = () => scope({ orgRole: "platform_admin", orgRoles: ["platform_admin"], branchId: null, impersonating: true });
const feedDefaults = { when: "all" as const, sort: "new" as const, regions: [], dests: [], price: [], board: [], who: [], from: [] };
const filters = (added: "all" | "added" | "not_added" = "all") => ({ page: 1, pageSize: 50, ...feedDefaults, added });

async function makePost(over: Partial<typeof community_posts.$inferInsert> = {}) {
  const [row] = await db
    .insert(community_posts)
    .values({ external_id: `e-${Math.random()}`, title: "Costa", images: [{ url: "/u", sourceUrl: "https://x/a.jpg" }], ...over })
    .returning();
  return row;
}
const copy = async (communityPostId: string, orgId: string, branchId: string | null) => {
  // Like the service: the source's content_updated_at as read at copy time.
  const [source] = await db.select().from(community_posts).where(eq(community_posts.id, communityPostId));
  return socialPostRepository.createGeneral({ title: "c", post: "", orgId, branchId, createdBy: userId, communityPostId, communitySourceContentAt: source.content_updated_at });
};

beforeEach(async () => {
  await truncateAll();
  await db.execute(sql`TRUNCATE TABLE "community_posts" CASCADE`);
  orgA = (await makeOrg()).id;
  orgB = (await makeOrg()).id;
  shop1 = (await makeBranch(orgA, { name: "Shop 1" })).id;
  shop2 = (await makeBranch(orgA, { name: "Shop 2" })).id;
  shopB = (await makeBranch(orgB, { name: "Shop B" })).id;
  userId = (await makeUser()).id;
});

describe("feed visibility", () => {
  it("shows only active posts whose travel date is not past (no date = shown)", async () => {
    const future = await makePost({ title: "future", travel_date: "2099-01-01" });
    const noDate = await makePost({ title: "nodate" });
    await makePost({ title: "past", travel_date: "2000-01-01" });
    await makePost({ title: "hidden", status: "hidden" });
    await makePost({ title: "withdrawn", status: "withdrawn" });
    const { rows, total } = await communityPostRepository.findVisiblePaginated(filters(), agent1());
    expect(rows.map((r) => r.id).sort()).toEqual([future.id, noDate.id].sort());
    expect(total).toBe(2);
    expect(await communityPostRepository.findVisibleById(future.id)).not.toBeNull();
    expect(await communityPostRepository.findVisibleRowById(future.id, agent1())).not.toBeNull();
  });

  it("hides a post whose travel date is past or whose status is not active from the detail reads", async () => {
    const past = await makePost({ travel_date: "2000-01-01" });
    const hidden = await makePost({ status: "hidden" });
    for (const p of [past, hidden]) {
      expect(await communityPostRepository.findVisibleById(p.id)).toBeNull();
      expect(await communityPostRepository.findVisibleRowById(p.id, agent1())).toBeNull();
    }
  });

  it("filters by search and destination", async () => {
    await makePost({ title: "Sunny Spain", destination: "Majorca" });
    await makePost({ title: "Greek Isles", destination: "Crete" });
    expect((await communityPostRepository.findVisiblePaginated({ ...filters(), q: "sunny" }, agent1())).rows).toHaveLength(1);
    expect((await communityPostRepository.findVisiblePaginated({ ...filters(), destination: "CRE" }, agent1())).rows[0].destination).toBe("Crete");
  });
});

describe("addedPostId = added by MY shop (agency + shop slot, every role)", () => {
  it("resolves only the caller's own shop copy, never another shop's or agency's, for every role", async () => {
    const post = await makePost();
    const mine = await copy(post.id, orgA, shop1);
    const added = async (s: Scope) => (await communityPostRepository.findVisiblePaginated(filters(), s)).rows[0].added_post_id;
    const detail = async (s: Scope) => (await communityPostRepository.findVisibleRowById(post.id, s))?.added_post_id;

    for (const s of [agent1(), bm1(), adminShop1()]) {
      expect(await added(s)).toBe(mine.id);
      expect(await detail(s)).toBe(mine.id);
    }
    // another shop of the same agency (agent, social media manager, an org admin with no shop), another agency, no agency
    for (const s of [agent2(), smm(), admin(), otherOrgAgent(), platformNoOrg(), platformInside()]) {
      expect(await added(s)).toBeNull();
      expect(await detail(s)).toBeNull();
    }
  });

  it("a shop-less owner has a slot of their own, separate from the shops", async () => {
    const post = await makePost();
    const shopless = await copy(post.id, orgA, null);
    expect((await communityPostRepository.findVisibleRowById(post.id, admin()))?.added_post_id).toBe(shopless.id);
    expect((await communityPostRepository.findVisibleRowById(post.id, agent1()))?.added_post_id).toBeNull();
  });

  it("an owner in shop 1 can still add when shop 2 already did", async () => {
    const post = await makePost();
    await copy(post.id, orgA, shop2);
    expect((await communityPostRepository.findVisibleRowById(post.id, adminShop1()))?.added_post_id).toBeNull();
    expect(await socialPostRepository.findCommunityCopyForSlot(post.id, adminShop1())).toBeNull();
    const mine = await copy(post.id, orgA, shop1);
    expect((await socialPostRepository.findCommunityCopyForSlot(post.id, adminShop1()))?.id).toBe(mine.id);
  });

  it("the added filter means added by MY shop", async () => {
    const a = await makePost({ title: "a" });
    const b = await makePost({ title: "b" });
    await copy(a.id, orgA, shop1);
    const ids = async (s: Scope, f: "added" | "not_added") => (await communityPostRepository.findVisiblePaginated(filters(f), s)).rows.map((r) => r.id);
    expect(await ids(agent1(), "added")).toEqual([a.id]);
    expect(await ids(agent1(), "not_added")).toEqual([b.id]);
    expect(await ids(adminShop1(), "added")).toEqual([a.id]);
    for (const s of [agent2(), smm(), admin(), otherOrgAgent(), platformNoOrg()]) {
      expect(await ids(s, "added")).toEqual([]);
      expect((await ids(s, "not_added")).sort()).toEqual([a.id, b.id].sort());
    }
  });
});

describe("London travel-date day", () => {
  const londonDay = async (iso: string) => {
    const r = await db.execute(sql`SELECT ${londonDateAt(sql`${iso}::timestamptz`)}::text AS d`);
    return (r.rows[0] as { d: string }).d;
  };
  it("is already tomorrow at 23:30 UTC in summer (BST) and the same day in winter (GMT)", async () => {
    expect(await londonDay("2027-06-15T23:30:00Z")).toBe("2027-06-16");
    expect(await londonDay("2027-06-15T22:59:00Z")).toBe("2027-06-15");
    expect(await londonDay("2027-01-15T23:30:00Z")).toBe("2027-01-15");
    expect(await londonDay("2027-01-16T00:00:00Z")).toBe("2027-01-16");
  });
  it("a post dated today (London) is still in the feed, yesterday's is not", async () => {
    const today = (await db.execute(sql`SELECT ${londonDateAt()}::text AS d`)).rows[0] as { d: string };
    const yesterday = (await db.execute(sql`SELECT (${londonDateAt()} - 1)::text AS d`)).rows[0] as { d: string };
    const t = await makePost({ title: "today", travel_date: today.d });
    await makePost({ title: "yesterday", travel_date: yesterday.d });
    expect((await communityPostRepository.findVisiblePaginated(filters(), agent1())).rows.map((r) => r.id)).toEqual([t.id]);
  });
});

describe("once per shop", () => {
  it("allows one copy per shop and refuses a second in the same shop", async () => {
    const post = await makePost();
    await copy(post.id, orgA, shop1);
    await copy(post.id, orgA, shop2);
    await copy(post.id, orgB, shopB);
    const err = await copy(post.id, orgA, shop1).catch((e: unknown) => e);
    expect(isUniqueViolation(err)).toBe(true);
    expect((await socialPostRepository.findCommunityCopyForSlot(post.id, agent1()))?.community_post_id).toBe(post.id);
    expect(await socialPostRepository.findCommunityCopyForSlot(post.id, admin())).toBeNull();
  });

  it("treats a shop-less caller as one slot of its own", async () => {
    const post = await makePost();
    await copy(post.id, orgA, null);
    expect(isUniqueViolation(await copy(post.id, orgA, null).catch((e: unknown) => e))).toBe(true);
    expect(await socialPostRepository.findCommunityCopyForSlot(post.id, admin())).not.toBeNull();
  });

  it("does not limit ordinary posts with no community post", async () => {
    await socialPostRepository.createGeneral({ title: "a", post: "", orgId: orgA, branchId: shop1, createdBy: userId });
    await socialPostRepository.createGeneral({ title: "b", post: "", orgId: orgA, branchId: shop1, createdBy: userId });
  });
});

describe("copy warning on the social-post board", () => {
  it("a change that lands after the source was read for the copy warns, even when the copy row is created later", async () => {
    const post = await makePost({ content_updated_at: new Date("2020-01-01T00:00:00.123Z") });
    const [source] = await db.select().from(community_posts).where(eq(community_posts.id, post.id));
    // the scraper changes the post after the service read it, but before the copy row exists
    await db.execute(sql`UPDATE community_posts SET content_updated_at = now() WHERE id = ${post.id}`);
    const mine = await socialPostRepository.createGeneral({ title: "c", post: "", orgId: orgA, branchId: shop1, createdBy: userId, communityPostId: post.id, communitySourceContentAt: source.content_updated_at });
    expect((await socialPostRepository.findGeneralRowInScope(mine.id, agent1()))?.communitySourceWarning).toBe("changed");
  });

  it("does not warn for sub-millisecond noise (the copy stores the source time read in JS)", async () => {
    const post = await makePost();
    await db.execute(sql`UPDATE community_posts SET content_updated_at = now() WHERE id = ${post.id}`);
    const mine = await copy(post.id, orgA, shop1);
    expect((await socialPostRepository.findGeneralRowInScope(mine.id, agent1()))?.communitySourceWarning).toBeNull();
  });

  it("is null, 'changed' or 'withdrawn' from the source's state", async () => {
    const post = await makePost({ content_updated_at: new Date("2020-01-01") });
    const mine = await copy(post.id, orgA, shop1);
    const read = async () => (await socialPostRepository.findGeneralRowInScope(mine.id, agent1()))?.communitySourceWarning;
    expect(await read()).toBeNull();
    await db.execute(sql`UPDATE community_posts SET content_updated_at = now() + interval '1 hour' WHERE id = ${post.id}`);
    expect(await read()).toBe("changed");
    await communityPostRepository.updateStatus(post.id, "hidden");
    expect(await read()).toBe("withdrawn");
    await communityPostRepository.updateStatus(post.id, "withdrawn");
    expect(await read()).toBe("withdrawn");
    const listed = await socialPostRepository.findGeneralPaginated({ page: 0, limit: 10 }, agent1());
    expect(listed.rows[0].communitySourceWarning).toBe("withdrawn");
    // other shop cannot read it at all
    expect(await socialPostRepository.findGeneralRowInScope(mine.id, agent2())).toBeNull();
  });

  it("a plain general post has no warning and no community id", async () => {
    const g = await socialPostRepository.createGeneral({ title: "a", post: "", orgId: orgA, branchId: shop1, createdBy: userId });
    const row = await socialPostRepository.findGeneralRowInScope(g.id, agent1());
    expect(row).toMatchObject({ communitySourceWarning: null, community_post_id: null });
  });

  it("keeps the copy when the source row is deleted (set null)", async () => {
    const post = await makePost();
    const mine = await copy(post.id, orgA, shop1);
    await db.execute(sql`DELETE FROM community_posts WHERE id = ${post.id}`);
    expect((await socialPostRepository.findGeneralRowInScope(mine.id, agent1()))?.community_post_id).toBeNull();
  });
});
