import { describe, it, expect, beforeEach } from "vitest";
import { socialPostRepository } from "./social-post.repository";
import { newQuoteRepository as quoteRepository } from "../quote/quote.repository";
import { socialSettingsRepository } from "../social-settings/social-settings.repository";
import { truncateAll, makeOrg, makeBranch, makeUser, makeTransaction, makeQuote } from "../../test/factories";
import type { Scope } from "../../utils/scope";

// DB-backed: general posts (travel_deal with no quote) carry their own org / shop / creator and are scoped on
// those columns. Same visibility as free quotes: agency-wide for org admins and social media managers, own shop
// for agents and branch managers, never across agencies.

let orgA: string;
let orgB: string;
let shop1: string;
let shop2: string;
let userId: string;

function scope(over: Partial<Scope>): Scope {
  return { orgId: orgA, branchId: shop1, orgRole: "agent", orgRoles: ["agent"], userId, branchType: "shop", ownsHomeworkerBranch: false, ...over };
}
const agentShop1 = () => scope({});
const agentShop2 = () => scope({ branchId: shop2 });
const bmShop1 = () => scope({ orgRole: "branch_manager", orgRoles: ["branch_manager"] });
const admin = () => scope({ orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null });
const smm = () => scope({ orgRole: "social_media_manager", orgRoles: ["social_media_manager"], branchId: shop2 });
const otherOrgAdmin = () => scope({ orgId: orgB, orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null });

const list = (s: Scope, extra: Record<string, unknown> = {}) => socialPostRepository.findGeneralPaginated({ page: 0, limit: 50, ...extra }, s);

beforeEach(async () => {
  await truncateAll();
  orgA = (await makeOrg()).id;
  orgB = (await makeOrg()).id;
  shop1 = (await makeBranch(orgA, { name: "Shop 1" })).id;
  shop2 = (await makeBranch(orgA, { name: "Shop 2" })).id;
  userId = (await makeUser()).id;
});

describe("general post scope", () => {
  it("shows a post to its own shop, org admins and social media managers, and hides it from other shops and agencies", async () => {
    const post = await socialPostRepository.createGeneral({ title: "Sale", post: "", orgId: orgA, branchId: shop1, createdBy: userId });

    for (const s of [agentShop1(), bmShop1(), admin(), smm()]) {
      expect((await list(s)).rows.map((r) => r.id)).toEqual([post.id]);
      expect(await socialPostRepository.findGeneralInScope(post.id, s)).not.toBeNull();
    }
    for (const s of [agentShop2(), scope({ branchId: shop2, orgRole: "branch_manager", orgRoles: ["branch_manager"] }), otherOrgAdmin()]) {
      expect((await list(s)).rows).toEqual([]);
      expect(await socialPostRepository.findGeneralInScope(post.id, s)).toBeNull();
    }
  });

  it("an agent or branch manager with no shop sees nothing", async () => {
    await socialPostRepository.createGeneral({ title: "x", post: "", orgId: orgA, branchId: shop1, createdBy: userId });
    expect((await list(scope({ branchId: null }))).rows).toEqual([]);
  });

  it("a trusted caller sees every agency", async () => {
    await socialPostRepository.createGeneral({ title: "a", post: "", orgId: orgA, branchId: shop1, createdBy: userId });
    await socialPostRepository.createGeneral({ title: "b", post: "", orgId: orgB, branchId: null, createdBy: userId });
    expect((await list({ orgId: null })).total).toBe(2);
  });

  it("resolves the owning org and shop from the row itself", async () => {
    const post = await socialPostRepository.createGeneral({ title: "x", post: "", orgId: orgA, branchId: shop1, createdBy: userId });
    expect(await socialPostRepository.findByIdWithOrg(post.id)).toMatchObject({ orgId: orgA, branchId: shop1, quote_id: null });
    expect(await socialSettingsRepository.findOrgIdForDeal(post.id)).toBe(orgA);
  });

  it("never appears in the free quote board", async () => {
    await socialPostRepository.createGeneral({ title: "x", post: "", orgId: orgA, branchId: shop1, createdBy: userId });
    expect(await quoteRepository.findFreeQuotesPaginated(0, 12, false, "none", "", "", "", { orgId: null })).toEqual([]);
    expect(await socialPostRepository.findScheduledDealEmbeddingRows(0, 10)).toEqual([]);
  });

  it("quote-backed posts still resolve their org through the quote", async () => {
    const txn = await makeTransaction({ user_id: userId, org_id: orgA, branch_id: shop1 });
    const q = await makeQuote({ transaction_id: txn.id, isFreeQuote: true, title: "Q" });
    const deal = await socialPostRepository.create({ title: "Deal", post: "p", nights: 7, quote_id: q.id });
    expect(await socialPostRepository.findByIdWithOrg(deal.id)).toMatchObject({ orgId: orgA, branchId: shop1 });
    expect(await socialPostRepository.findGeneralInScope(deal.id, admin())).toBeNull();
    expect((await list(admin())).rows).toEqual([]);
  });
});

describe("general post list", () => {
  it("filters by derived status, searches title and body, bounds by schedule date, newest first, and counts", async () => {
    const mk = (title: string, post: string) => socialPostRepository.createGeneral({ title, post, orgId: orgA, branchId: shop1, createdBy: userId });
    const draft = await mk("Draft one", "plain");
    const scheduled = await mk("Scheduled", "future");
    const posted = await mk("Posted", "gone");
    await socialPostRepository.update(scheduled.id, { onlySocialsId: "os-1", postSchedule: new Date(Date.now() + 5 * 86_400_000) });
    await socialPostRepository.update(posted.id, { onlySocialsId: "os-2", postSchedule: new Date(Date.now() - 5 * 86_400_000) });

    const ids = async (extra: Record<string, unknown>) => (await list(admin(), extra)).rows.map((r) => r.id);
    expect(await ids({ status: "draft" })).toEqual([draft.id]);
    expect(await ids({ status: "scheduled" })).toEqual([scheduled.id]);
    expect(await ids({ status: "posted" })).toEqual([posted.id]);
    expect(await ids({ search: "SCHEDULED" })).toEqual([scheduled.id]);
    expect(await ids({ search: "gone" })).toEqual([posted.id]);
    expect(await ids({ from: new Date(Date.now() + 86_400_000).toISOString(), to: new Date(Date.now() + 9 * 86_400_000).toISOString() })).toEqual([scheduled.id]);
    expect(await ids({})).toEqual([posted.id, scheduled.id, draft.id]);

    expect(await socialPostRepository.countGeneralByStatus({}, admin())).toEqual({ total: 3, draft: 1, scheduled: 1, posted: 1 });
    expect(await socialPostRepository.countGeneralByStatus({}, agentShop2())).toEqual({ total: 0, draft: 0, scheduled: 0, posted: 0 });
  });

  it("returns the creator and shop names for the card", async () => {
    await socialPostRepository.createGeneral({ title: "x", post: "", orgId: orgA, branchId: shop1, createdBy: userId });
    const [row] = (await list(admin())).rows;
    expect(row).toMatchObject({ creator_name: "Test User", branch_name: "Shop 1", created_by: userId, branch_id: shop1 });
  });
});
