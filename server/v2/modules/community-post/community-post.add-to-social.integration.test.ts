// Needs a live Postgres: run with `npm run test:integration` (not part of `npm test`).
// The real "Add to social posts" flow against the test database. Only the outside world is faked (OpenAI, OnlySocials, the
// vector store, destination guru, the activity log); the database, services and repositories are real.
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { accommodation_images, community_posts, lodge_images, package_type, quote, quoteImages, transaction as transactionTable, travel_deal } from "@shared/schema";

vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: vi.fn().mockResolvedValue({ choices: [{ message: { content: "Generated line" } }], usage: undefined }) } };
  },
}));
vi.mock("../../utils/only-socials", () => ({ LEGACY_DEFAULT_ACCOUNT_ID: 1 }));
vi.mock("../ai-embeddings/ai-embeddings.service", () => ({
  aiEmbeddingsService: { syncSource: vi.fn(), removeSource: vi.fn(), removeSourceById: vi.fn() },
}));
vi.mock("../destination-guru/destination-guru.service", () => ({ destinationGuruService: { generate: vi.fn() } }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: vi.fn(), record: vi.fn() } }));
vi.mock("../json-mapper/geo-inference.ai.service", () => ({ geoInferenceAiService: { inferHierarchy: vi.fn().mockResolvedValue(null) } }));

vi.mock("./community-post.images", () => ({
  copyCommunityImagesToQuote: vi.fn().mockResolvedValue({ urls: ["/api/v2/files/img?key=quote-images%2Fcopy-1.jpg"], skipped: 0 }),
  removeCopiedQuoteImages: vi.fn().mockResolvedValue(undefined),
}));

import { communityPostService } from "./community-post.service";
import { socialPostService } from "../social-post/social-post.service";
import { communityPostRepository } from "./community-post.repository";
import { dashboardRepository } from "../dashboard/dashboard.repository";
import { transactionRepository } from "../transaction/transaction.repository";
import { tripExplorerRepository } from "../trip-explorer/trip-explorer.repository";
import { opportunitiesRepository } from "../opportunities/opportunities.repository";
import { newQuoteRepository } from "../quote/quote.repository";
import { newQuoteService } from "../quote/quote.service";
import { socialPostRepository } from "../social-post/social-post.repository";
import { publicDealsRepository as v2Public } from "../website-public/public-deals.repository";
import { publicDealsRepository as v1Public } from "../../../repositories/public-deals.repository";
import { EMPTY_TRIP_FILTERS } from "@shared/trip-explorer/trip-explorer.contract";
import {
  truncateAll, makeOrg, makeBranch, makeUser, makeClient, makeTransaction, makeQuote, makeBooking, ensurePackageType,
} from "../../test/factories";
import type { Scope } from "../../utils/scope";

let orgId: string;
let shopId: string;
let adminId: string;
let agentId: string;
let postId: string;
let packageTypeId: string;
let createdPackageType = false;

// The package type table is a shared catalogue (not truncated): remove the "Package Holiday" row only if this file created it.
afterAll(async () => {
  await truncateAll();
  if (createdPackageType) await db.delete(package_type).where(eq(package_type.id, packageTypeId));
});

const adminScope = (): Scope => ({ orgId, branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId: adminId, branchType: "shop", ownsHomeworkerBranch: false });
const agentScope = (): Scope => ({ orgId, branchId: shopId, orgRole: "agent", orgRoles: ["agent"], userId: agentId, branchType: "shop", ownsHomeworkerBranch: false });
const WINDOWS = {
  todayStart: new Date("2020-01-01T00:00:00Z"),
  weekStart: new Date("2020-01-01T00:00:00Z"),
  monthStart: new Date("2020-01-01T00:00:00Z"),
  monthEnd: new Date("2100-01-01T00:00:00Z"),
};
const NO_BOUNDS = { travelFrom: null, travelTo: null, createdFrom: null, createdTo: null };

/** Every figure a free social quote must never touch, as one comparable value. */
async function figures() {
  const scope = adminScope();
  const pipeline = await Promise.all(
    (["enquiry", "quoted", "in_play"] as const).map(async (column) => {
      const page = await transactionRepository.findPipelineByStatus(scope, column, 1, 100);
      return { column, ids: page.items.map((i: { id: string }) => i.id).sort(), total: page.total, totalProfit: page.totalProfit, totalValue: page.totalValue };
    }),
  );
  const query = { filters: EMPTY_TRIP_FILTERS, bounds: NO_BOUNDS };
  const trip = await tripExplorerRepository.totals(scope, query);
  const tripRows = await tripExplorerRepository.findRows(scope, query, { sort: "created", dir: "desc", groupBy: "none" }, { offset: 0, limit: 500 });
  const opportunities = await opportunitiesRepository.findQuotes({ page: 1, limit: 100, scope });
  return {
    stats: await dashboardRepository.getStats(orgId),
    adminOverview: await dashboardRepository.getAdminOverviewStats(orgId),
    adminAgent: await dashboardRepository.getAgentStats(adminId, WINDOWS),
    agentAgent: await dashboardRepository.getAgentStats(agentId, WINDOWS),
    pipeline,
    trip,
    tripRowIds: tripRows.map((r) => r.id).sort(),
    opportunities: { total: opportunities.total, ids: opportunities.rows.map((r: { id: string }) => r.id).sort() },
  };
}

// Creating a quote starts best-effort background reads (embedding sync); let them finish before the next test truncates the
// tables, or the TRUNCATE can deadlock against them.
afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 250));
});

beforeEach(async () => {
  await truncateAll();
  await db.execute(sql`TRUNCATE TABLE "community_posts" CASCADE`);
  orgId = (await makeOrg()).id;
  shopId = (await makeBranch(orgId, { name: "Shop 1" })).id;
  adminId = (await makeUser()).id;
  agentId = (await makeUser()).id;
  // The shared catalogue table is not truncated: reuse "Package Holiday" and pass it to every factory (which would otherwise
  // insert a fresh "Package" type on each call and leave duplicates behind).
  const type = await ensurePackageType("Package Holiday");
  packageTypeId = type.id;
  createdPackageType = createdPackageType || type.created;
  // Real deal data, so the figures are not all zero: a quoted deal, and a booked one.
  const client = await makeClient({ orgId, branchId: shopId } as never);
  const quoted = await makeTransaction({ user_id: agentId, org_id: orgId, branch_id: shopId, client_id: client.id, status: "on_quote" });
  await makeQuote({ transaction_id: quoted.id, holiday_type_id: packageTypeId, isFreeQuote: false, sales_price: "1200.00", package_commission: "150", adult: 2 });
  const booked = await makeTransaction({ user_id: agentId, org_id: orgId, branch_id: shopId, client_id: client.id, status: "on_booking" });
  await makeQuote({ transaction_id: booked.id, holiday_type_id: packageTypeId, isFreeQuote: false, sales_price: "900.00", package_commission: "90", adult: 2 });
  await makeBooking({ transaction_id: booked.id, holiday_type_id: packageTypeId, booking_status: "BOOKED" });
  const [post] = await db
    .insert(community_posts)
    .values({
      external_id: "e1", title: "Costa Escape", destination: "Majorca", country: "Spain", hotel_name: "Hotel Sol", tour_operator: "Test Operator",
      departure_airport: "Manchester", board_basis: "All Inclusive", nights: 7, travel_date: "2099-06-01", price: "499.00", price_basis: "pp",
      currency: "GBP", deal_url: "https://example.test/deal", images: [],
    })
    .returning();
  postId = post.id;
});

describe("Add to social posts makes a free social quote", () => {
  it("leaves every money figure, the pipeline, Trip Explorer and opportunities exactly as they were", async () => {
    const before = await figures();
    const result = await communityPostService.addToSocial(postId, adminScope());
    expect(result.alreadyAdded).toBe(false);
    expect(result.quoteId).toBeTruthy();
    expect(await figures()).toEqual(before);
  });

  it("creates a client-less free quote with a travel deal stamped with the agency, shop-slot, creator and community post", async () => {
    const result = await communityPostService.addToSocial(postId, adminScope());
    const [q] = await db.select().from(quote).where(eq(quote.id, result.quoteId as string));
    expect(q).toMatchObject({ isFreeQuote: true, not_for_social: false, adult: 2, sales_price: "998.00", package_commission: "0.00", quote_ref: "https://example.test/deal" });
    // "Test Operator" has no seed commission, so the auto-linked agency rate is unset: commission stays 0 and the add warns.
    const [txn] = await db.select().from(transactionTable).where(eq(transactionTable.id, q.transaction_id as string));
    expect(txn.client_id).toBeNull();
    expect(txn.org_id).toBe(orgId);
    const [deal] = await db.select().from(travel_deal).where(eq(travel_deal.id, result.postId));
    expect(deal).toMatchObject({ quote_id: q.id, org_id: orgId, branch_id: null, created_by: adminId, community_post_id: postId });
    expect(deal.community_source_content_at).toBeInstanceOf(Date);
  });

  it("keeps its photos on the quote only: nothing is written to the shared accommodation or lodge image libraries", async () => {
    // (the catalogue image tables are global, so compare before and after rather than against empty)
    const accommodationBefore = (await db.select().from(accommodation_images)).length;
    const lodgeBefore = (await db.select().from(lodge_images)).length;
    const result = await communityPostService.addToSocial(postId, adminScope());
    const own = await db.select().from(quoteImages).where(eq(quoteImages.quoteId, result.quoteId as string));
    expect(own.map((r) => r.url)).toEqual(["/api/v2/files/img?key=quote-images%2Fcopy-1.jpg"]);
    expect(await db.select().from(accommodation_images)).toHaveLength(accommodationBefore);
    expect(await db.select().from(lodge_images)).toHaveLength(lodgeBefore);
  });

  it("is live (active) only once its stamped post exists, and never public before that", async () => {
    // A copy created inactive is invisible to the board and the public website.
    const inactive = await newQuoteService.createSocialQuote(adminId, {
      holiday_type_id: packageTypeId,
      travel_date: "2099-06-01", quote_type: "manual", is_active: false,
    } as never, adminScope(), { linkImagesToInventory: false });
    expect(await newQuoteRepository.findFreeQuoteCardById(inactive.id, adminScope())).toBeNull();
    expect(await newQuoteRepository.findFreeQuoteCardById(inactive.id, adminScope(), { includeInactive: true })).not.toBeNull();
    for (const repo of [v2Public, v1Public]) {
      expect((await repo.findDeals({ limit: 100, offset: 0 })).map((d: { id: string }) => d.id)).not.toContain(inactive.id);
    }
    // After a successful add it is active and has its stamped post.
    const result = await communityPostService.addToSocial(postId, adminScope());
    const [q] = await db.select().from(quote).where(eq(quote.id, result.quoteId as string));
    expect(q.is_active).toBe(true);
  });

  it("leaves nothing live when the post cannot be made: the inactive copy is discarded and the slot stays free", async () => {
    const spy = vi.spyOn(socialPostService, "generateCommunityQuotePost").mockRejectedValueOnce(new Error("insert failed"));
    await expect(communityPostService.addToSocial(postId, adminScope())).rejects.toThrow("insert failed");
    spy.mockRestore();
    expect(await db.select().from(travel_deal).where(eq(travel_deal.community_post_id, postId))).toHaveLength(0);
    const quotes = await db.select().from(quote).where(eq(quote.isFreeQuote, true));
    expect(quotes.every((q) => q.is_active === false && q.deleted_at !== null)).toBe(true);
    for (const repo of [v2Public, v1Public]) {
      expect((await repo.findDeals({ limit: 100, offset: 0 })).map((d: { id: string }) => d.id)).toEqual([]);
    }
    // and a retry works
    expect((await communityPostService.addToSocial(postId, adminScope())).alreadyAdded).toBe(false);
  });

  it("shows on the Social Posts board with its community fields, and opens by id inside the caller's scope only", async () => {
    const result = await communityPostService.addToSocial(postId, adminScope());
    const card = await newQuoteRepository.findFreeQuoteCardById(result.quoteId as string, adminScope());
    expect(card).toMatchObject({ id: result.quoteId, community_post_id: postId, communitySourceWarning: null });
    const board = await newQuoteRepository.findFreeQuotesPaginated(0, 50, false, "none", "", "", "", adminScope());
    expect(board.map((r) => r.id)).toContain(result.quoteId);
    // another shop's agent does not see an admin's shop-less copy, an unknown id is null
    expect(await newQuoteRepository.findFreeQuoteCardById(result.quoteId as string, { ...agentScope(), branchId: null })).toBeNull();
    expect(await newQuoteRepository.findFreeQuoteCardById("00000000-0000-0000-0000-000000000000", adminScope())).toBeNull();
  });

  it("is once per shop: a repeat answers with the same quote, and the feed and the Super Admin count agree", async () => {
    const first = await communityPostService.addToSocial(postId, adminScope());
    const second = await communityPostService.addToSocial(postId, adminScope());
    expect(second).toMatchObject({ alreadyAdded: true, quoteId: first.quoteId, postId: first.postId });
    const item = await communityPostService.getById(postId, adminScope());
    expect(item).toMatchObject({ addedPostId: first.postId, addedQuoteId: first.quoteId });
    expect((await communityPostRepository.findAllPaginated({ page: 1, pageSize: 10 })).rows[0].added_count).toBe(1);
    // a different shop of the same agency still can add
    const other = await communityPostService.addToSocial(postId, agentScope());
    expect(other.alreadyAdded).toBe(false);
    expect(other.quoteId).not.toBe(first.quoteId);
  });

  it("deleting the copy's quote frees the slot: it counts as not added and can be added again", async () => {
    const first = await communityPostService.addToSocial(postId, adminScope());
    await newQuoteService.deleteQuote(first.quoteId as string, adminScope());
    expect((await communityPostService.getById(postId, adminScope())).addedQuoteId).toBeNull();
    expect((await communityPostRepository.findAllPaginated({ page: 1, pageSize: 10 })).rows[0].added_count).toBe(0);
    const again = await communityPostService.addToSocial(postId, adminScope());
    expect(again.alreadyAdded).toBe(false);
    expect(again.quoteId).not.toBe(first.quoteId);
    // the old deal no longer points at the community post
    const [oldDeal] = await db.select().from(travel_deal).where(eq(travel_deal.id, first.postId));
    expect(oldDeal.community_post_id).toBeNull();
    expect(await db.select().from(travel_deal).where(and(eq(travel_deal.community_post_id, postId), isNotNull(travel_deal.quote_id)))).toHaveLength(1);
  });

  it("self-heals a copy that never went live: after 10 minutes inactive it is soft-deleted and the slot is free again", async () => {
    const first = await communityPostService.addToSocial(postId, adminScope());
    // another shop's copy of the same post must be left alone
    const otherShop = await communityPostService.addToSocial(postId, agentScope());
    const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
    // a crash between the stamped insert and the activation: inactive, but only 2 minutes old -> still holds the slot
    await db.update(quote).set({ is_active: false, date_created: minutesAgo(2) }).where(eq(quote.id, first.quoteId as string));
    expect(await communityPostService.addToSocial(postId, adminScope())).toMatchObject({ alreadyAdded: true, quoteId: first.quoteId });
    // 20 minutes old -> stale
    await db.update(quote).set({ date_created: minutesAgo(20) }).where(eq(quote.id, first.quoteId as string));
    expect((await communityPostService.getById(postId, adminScope())).addedQuoteId).toBeNull();
    const retry = await communityPostService.addToSocial(postId, adminScope());
    expect(retry.alreadyAdded).toBe(false);
    expect(retry.quoteId).not.toBe(first.quoteId);
    const [stale] = await db.select().from(quote).where(eq(quote.id, first.quoteId as string));
    expect(stale.deleted_at).not.toBeNull();
    const [staleDeal] = await db.select().from(travel_deal).where(eq(travel_deal.id, first.postId));
    expect(staleDeal.community_post_id).toBeNull();
    // the other shop's copy is untouched
    const [other] = await db.select().from(quote).where(eq(quote.id, otherShop.quoteId as string));
    expect(other.deleted_at).toBeNull();
    expect(await communityPostService.addToSocial(postId, agentScope())).toMatchObject({ alreadyAdded: true, quoteId: otherShop.quoteId });
  });

  it("does not treat an old but ACTIVE copy as stale", async () => {
    const first = await communityPostService.addToSocial(postId, adminScope());
    await db.update(quote).set({ date_created: new Date(Date.now() - 60 * 60_000) }).where(eq(quote.id, first.quoteId as string));
    expect(await communityPostService.addToSocial(postId, adminScope())).toMatchObject({ alreadyAdded: true, quoteId: first.quoteId });
  });

  it("is a 422 with no travel date or a non-GBP price, and creates nothing", async () => {
    await db.update(community_posts).set({ travel_date: null }).where(eq(community_posts.id, postId));
    await expect(communityPostService.addToSocial(postId, adminScope())).rejects.toMatchObject({ statusCode: 422 });
    await db.update(community_posts).set({ travel_date: "2099-06-01", currency: "EUR" }).where(eq(community_posts.id, postId));
    await expect(communityPostService.addToSocial(postId, adminScope())).rejects.toMatchObject({ statusCode: 422 });
    expect(await db.select().from(travel_deal).where(eq(travel_deal.community_post_id, postId))).toHaveLength(0);
  });

  it("never reaches the public website deals list (either repository)", async () => {
    const result = await communityPostService.addToSocial(postId, adminScope());
    for (const repo of [v2Public, v1Public]) {
      const ids = (await repo.findDeals({ limit: 100, offset: 0 })).map((d: { id: string }) => d.id);
      expect(ids).not.toContain(result.quoteId);
    }
  });

  it("an agent who is not an operator writer gets a blank operator and a warning, never an error", async () => {
    const result = await communityPostService.addToSocial(postId, agentScope());
    expect(result.warnings.some((w) => w.includes("Test Operator"))).toBe(true);
    const [q] = await db.select().from(quote).where(eq(quote.id, result.quoteId as string));
    expect(q.main_tour_operator_id).toBeNull();
  });

  it("keeps a legacy general-post copy readable and reports it as already added with no quote", async () => {
    const legacy = await socialPostRepository.createGeneral({
      title: "old", post: "", orgId, branchId: null, createdBy: adminId, communityPostId: postId, communitySourceContentAt: new Date(),
    });
    const result = await communityPostService.addToSocial(postId, adminScope());
    expect(result).toMatchObject({ alreadyAdded: true, postId: legacy.id, quoteId: null });
    expect((await communityPostService.getById(postId, adminScope())).addedPostId).toBe(legacy.id);
  });
});
