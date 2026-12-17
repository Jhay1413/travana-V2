// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { community_posts, package_type, travel_deal } from "@shared/schema";
import { publicDealsRepository as v2Repo } from "./public-deals.repository";
import { publicDealsRepository as v1Repo } from "../../../repositories/public-deals.repository";
import { truncateAll, makeOrg, makeUser, makeTransaction, makeQuote, ensurePackageType } from "../../test/factories";

// The public website lists free (social) quotes with no org filter. A quote made from a Community Post belongs to one
// agency's social board and must never appear there, in either public-deals repository (the v1 server/routes path and
// the v2 website-public path). Every other social quote is unchanged.

let packageTypeId: string;
let normalQuoteId: string;
let communityQuoteId: string;

async function freeQuote(title: string) {
  const user = await makeUser();
  const org = await makeOrg();
  const txn = await makeTransaction({ user_id: user.id, org_id: org.id });
  return makeQuote({ transaction_id: txn.id, title, isFreeQuote: true, is_active: true, travel_date: "2099-06-01", holiday_type_id: packageTypeId, sales_price: "500.00" });
}

let createdPackageType = false;

// Reuse the "Package Holiday" row (the catalogue table is shared and not truncated); remove it afterwards only if this file made it.
afterAll(async () => {
  await truncateAll();
  if (createdPackageType) await db.delete(package_type).where(eq(package_type.id, packageTypeId));
});

beforeEach(async () => {
  await truncateAll();
  await db.execute(sql`TRUNCATE TABLE "community_posts" CASCADE`);
  const type = await ensurePackageType("Package Holiday");
  packageTypeId = type.id;
  createdPackageType = createdPackageType || type.created;
  const normal = await freeQuote("Normal social quote");
  const community = await freeQuote("Community copy");
  normalQuoteId = normal.id;
  communityQuoteId = community.id;
  const [post] = await db.insert(community_posts).values({ external_id: "e1", title: "Costa" }).returning();
  await db.insert(travel_deal).values({ title: "t", post: "", quote_id: communityQuoteId, community_post_id: post.id });
  // a plain (non-community) social post on the normal quote must not hide it
  await db.insert(travel_deal).values({ title: "t2", post: "", quote_id: normalQuoteId });
});

describe.each([
  ["v2 website-public", v2Repo],
  ["v1 public-deals", v1Repo],
])("%s public deals repository", (_name, repo) => {
  it("lists a normal social quote but never a community copy", async () => {
    const deals = await repo.findDeals({ limit: 50, offset: 0 });
    const ids = deals.map((d: { id: string }) => d.id);
    expect(ids).toContain(normalQuoteId);
    expect(ids).not.toContain(communityQuoteId);
  });

  it("does not open a community copy by id, but opens a normal one", async () => {
    expect(await repo.findDealById(communityQuoteId)).toBeNull();
    expect((await repo.findDealById(normalQuoteId))?.id).toBe(normalQuoteId);
  });

  it("leaves a community copy out of the category counts, representatives and totals", async () => {
    const { catRows, repRows } = await repo.findCategories();
    expect(catRows.reduce((total: number, r: { count: number }) => total + r.count, 0)).toBe(1);
    expect(repRows.map((r: { id: string }) => r.id)).not.toContain(communityQuoteId);
    expect((await repo.getStats()).totalDeals).toBe(1);
  });
});
