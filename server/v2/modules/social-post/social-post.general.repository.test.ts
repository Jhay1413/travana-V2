import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});

import { socialPostRepository } from "./social-post.repository";
import { resetCapture, renderWhere, renderOrderBy, valuesCalls, setRows } from "../../test/capture-db";
import type { Scope } from "../../utils/scope";

function scope(over: Partial<Scope>): Scope {
  return { orgId: "org1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false, ...over };
}
const AGENT = scope({});
const BM = scope({ orgRole: "branch_manager", orgRoles: ["branch_manager"] });
const ADMIN = scope({ orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null });
const SMM = scope({ orgRole: "social_media_manager", orgRoles: ["social_media_manager"] });

beforeEach(() => resetCapture());

describe("general post visibility (findGeneralInScope)", () => {
  it("always restricts to quote-less posts of the caller's agency", async () => {
    await socialPostRepository.findGeneralInScope("g1", SMM);
    const { text, params } = renderWhere(0);
    expect(text).toContain('"travel_deal"."quote_id" is null');
    expect(text).toContain('"travel_deal"."org_id" = $');
    expect(params).toContain("org1");
  });

  it.each([["agent", AGENT], ["branch manager", BM]])("pins an %s to their own shop", async (_n, s) => {
    await socialPostRepository.findGeneralInScope("g1", s);
    const { text, params } = renderWhere(0);
    expect(text).toContain('"travel_deal"."branch_id" = $');
    expect(params).toContain("b1");
  });

  it("fails closed for an agent with no shop", async () => {
    await socialPostRepository.findGeneralInScope("g1", scope({ branchId: null }));
    expect(renderWhere(0).text).toContain("false");
  });

  it.each([["org admin", ADMIN], ["social media manager", SMM]])("does not shop-pin an %s", async (_n, s) => {
    await socialPostRepository.findGeneralInScope("g1", s);
    expect(renderWhere(0).text).not.toContain('"travel_deal"."branch_id" = $');
  });

  it("keeps shop staff out of homeworker branches (partition on the travel_deal column)", async () => {
    await socialPostRepository.findGeneralInScope("g1", SMM);
    expect(renderWhere(0).text).toContain('"travel_deal"."branch_id" NOT IN (SELECT');
  });

  it("a trusted caller is unrestricted apart from quote-less", async () => {
    await socialPostRepository.findGeneralInScope("g1", { orgId: null });
    const { text } = renderWhere(0);
    expect(text).toContain('"travel_deal"."quote_id" is null');
    expect(text).not.toContain("org_id");
  });
});

describe("general post list filters", () => {
  const base = { page: 0, limit: 24 };

  it.each([
    ["draft", '"travel_deal"."onlySocialsId" IS NULL'],
    ["scheduled", '"travel_deal"."postSchedule" >= now()'],
    ["posted", '"travel_deal"."postSchedule" < now()'],
  ] as const)("status %s becomes its derived condition", async (status, fragment) => {
    await socialPostRepository.findGeneralPaginated({ ...base, status }, SMM);
    expect(renderWhere(0).text).toContain(fragment);
  });

  it("no status adds no derived condition", async () => {
    await socialPostRepository.findGeneralPaginated(base, SMM);
    expect(renderWhere(0).text).not.toContain("now()");
  });

  it("searches title and post body, escaping LIKE wildcards", async () => {
    await socialPostRepository.findGeneralPaginated({ ...base, search: " 50%_Off " }, SMM);
    const { text, params } = renderWhere(0);
    expect(text).toContain('LOWER("travel_deal"."title") LIKE');
    expect(text).toContain('LOWER("travel_deal"."post") LIKE');
    expect(params).toContain(String.raw`%50\%\_off%`);
  });

  it("bounds postSchedule by from/to for the calendar", async () => {
    await socialPostRepository.findGeneralPaginated({ ...base, from: "2027-01-01T00:00:00.000Z", to: "2027-01-31T23:59:59.000Z" }, SMM);
    const { text } = renderWhere(0);
    expect(text).toContain('"travel_deal"."postSchedule" >= $');
    expect(text).toContain('"travel_deal"."postSchedule" <= $');
  });

  it("orders newest first", async () => {
    await socialPostRepository.findGeneralPaginated(base, SMM);
    expect(renderOrderBy(0)).toContain("created_at");
    expect(renderOrderBy(0)).toContain("desc");
  });

  it("returns the rows and a numeric total", async () => {
    setRows([{ id: "g1", total: 7 }]);
    const out = await socialPostRepository.findGeneralPaginated(base, SMM);
    expect(out.rows).toEqual([{ id: "g1", total: 7 }]);
    expect(out.total).toBe(7);
  });
});

describe("general post counts", () => {
  it("applies the same scope as the list and honours search", async () => {
    setRows([{ total: 3, draft: 1, scheduled: 1, posted: 1 }]);
    const counts = await socialPostRepository.countGeneralByStatus({ search: "sale" }, BM);
    expect(counts).toEqual({ total: 3, draft: 1, scheduled: 1, posted: 1 });
    const { text, params } = renderWhere(0);
    expect(text).toContain('"travel_deal"."quote_id" is null');
    expect(params).toContain("b1");
    expect(text).toContain("LIKE");
  });

  it("zero-fills an empty result", async () => {
    setRows([]);
    await expect(socialPostRepository.countGeneralByStatus({}, SMM)).resolves.toEqual({ total: 0, draft: 0, scheduled: 0, posted: 0 });
  });
});

describe("createGeneral", () => {
  it("inserts a quote-less row carrying org, shop and creator", async () => {
    await socialPostRepository.createGeneral({ title: "", post: "", orgId: "org1", branchId: "b1", createdBy: "u1" });
    expect(valuesCalls[0]).toMatchObject({ quote_id: null, title: "", post: "", org_id: "org1", branch_id: "b1", created_by: "u1" });
  });
});
