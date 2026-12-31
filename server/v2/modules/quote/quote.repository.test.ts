import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../config/database", async () => {
  const m = await import("../../test/capture-db");
  return { db: m.captureDb };
});

import { newQuoteRepository } from "./quote.repository";
import { resetCapture, renderWhere, renderHaving, havingCalls, selectCalls, setRows, whereCalls } from "../../test/capture-db";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import type { FreeQuoteBoardFilters, FreeQuoteBoardQuery } from "./quote.types";
import type { SocialStatus } from "./quote.types";
import type { Scope } from "../../utils/scope";

const TRUSTED = { orgId: null } as const;

beforeEach(() => resetCapture());

describe("newQuoteRepository.findFreeQuotesPaginated - socialStatus filter", () => {
  async function whereFor(socialStatus?: SocialStatus): Promise<string> {
    await newQuoteRepository.findFreeQuotesPaginated(0, 12, false, "none", "", "", "", TRUSTED, false, false, "all", [], socialStatus);
    return renderWhere(0).text;
  }

  it("draft renders an onlySocialsId IS NULL check against travel_deal", async () => {
    const text = await whereFor("draft");
    expect(text).toContain('"onlySocialsId" IS NULL');
    expect(text).toContain("EXISTS");
  });

  it("posted renders a < comparison on postSchedule (or NULL)", async () => {
    const text = await whereFor("posted");
    expect(text).toContain('"postSchedule" < now()');
    expect(text).toContain('"postSchedule" IS NULL');
    expect(text).toContain('"onlySocialsId" IS NOT NULL');
  });

  it("scheduled renders a >= comparison on postSchedule", async () => {
    expect(await whereFor("scheduled")).toContain('"postSchedule" >= now()');
  });

  it("not_generated renders NOT EXISTS over travel_deal", async () => {
    expect(await whereFor("not_generated")).toContain("NOT EXISTS");
  });

  it("adds no status predicate when socialStatus is omitted", async () => {
    const text = await whereFor(undefined);
    expect(text).not.toContain('"onlySocialsId" IS NULL');
    expect(text).not.toContain('"postSchedule" <');
  });
});

describe("newQuoteRepository.countFreeQuotesBySocialStatus", () => {
  it("uses the free-list base conditions and applies the search filter", async () => {
    await newQuoteRepository.countFreeQuotesBySocialStatus("Rome", [], TRUSTED);
    const { text, params } = renderWhere(0);
    expect(text).toContain('"isFreeQuote"');
    expect(text).toContain('"not_for_social"');
    expect(params).toContain("%rome%");
  });

  it("returns zeroed counts when the query yields no row", async () => {
    const counts = await newQuoteRepository.countFreeQuotesBySocialStatus("", [], TRUSTED);
    expect(counts).toEqual({ total: 0, not_generated: 0, draft: 0, scheduled: 0, posted: 0 });
  });
});

describe("free-quote scoping with a real Scope", () => {
  const SCOPE: Scope = {
    orgId: "org1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"],
    userId: "u1", branchType: "shop", ownsHomeworkerBranch: false,
  };

  it("countFreeQuotesBySocialStatus filters by org and branch partition", async () => {
    await newQuoteRepository.countFreeQuotesBySocialStatus("", [], SCOPE);
    const { text, params } = renderWhere(0);
    expect(text).toContain("org_id");
    expect(text).toContain("branch_id");
    expect(params).toContain("org1");
  });

  it("findFreeQuotesPaginated with socialStatus draft filters by org and branch partition", async () => {
    await newQuoteRepository.findFreeQuotesPaginated(0, 12, false, "none", "", "", "", SCOPE, false, false, "all", [], "draft");
    const { text, params } = renderWhere(0);
    expect(text).toContain('"onlySocialsId" IS NULL');
    expect(text).toContain("org_id");
    expect(text).toContain("branch_id");
    expect(params).toContain("org1");
  });
});

describe("newQuoteRepository.findRecentClientEngagement - period HAVING", () => {
  it("renders >= and < on max(viewed_at) for a bounded range", async () => {
    await newQuoteRepository.findRecentClientEngagement({
      scope: TRUSTED,
      viewedFrom: new Date("2026-10-14T23:00:00Z"),
      viewedBefore: new Date("2026-10-15T23:00:00Z"),
    });
    const { text, params } = renderHaving(0);
    expect(text).toContain("max(");
    expect(text).toContain(">=");
    expect(text).toContain("<");
    expect(params).toEqual(["2026-10-14T23:00:00.000Z", "2026-10-15T23:00:00.000Z"]);
  });

  it("adds no HAVING when no period bounds are given", async () => {
    await newQuoteRepository.findRecentClientEngagement({ scope: TRUSTED });
    expect(havingCalls).toHaveLength(1);
    expect(havingCalls[0]).toBeUndefined();
  });

  it("applies the transaction scope: org + own shop for an agent, nothing at all for a no-shop agent", async () => {
    const agent: Scope = { orgId: "org1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false };
    await newQuoteRepository.findRecentClientEngagement({ scope: agent });
    const shop = renderWhere(0);
    expect(shop.text).toContain("org_id");
    expect(shop.text).toContain("branch_id");
    expect(shop.params).toEqual(expect.arrayContaining(["org1", "b1"]));

    resetCapture();
    await newQuoteRepository.findRecentClientEngagement({ scope: { ...agent, branchId: null } });
    expect(renderWhere(0).text).toContain("false");
  });
});

const NO_BOARD: FreeQuoteBoardFilters = { types: [], dests: [], featured: false };
const COUNTRIES = [{ id: "c-spain", name: "Spain" }, { id: "c-usa", name: "USA" }, { id: "c-mars", name: "Mars" }];

describe("newQuoteRepository.findFreeQuotesPaginated - board filters", () => {
  async function whereFor(board?: FreeQuoteBoardFilters) {
    resetCapture();
    setRows(board ? COUNTRIES : []);
    // The mocked id query resolves to the same rows, so hydration runs too; only the first WHERE matters here.
    await newQuoteRepository.findFreeQuotesPaginated(0, 12, false, "none", "", "", "", TRUSTED, false, false, "all", [], undefined, board).catch(() => undefined);
    return renderWhere(0);
  }

  it("is unchanged when board is absent or empty", async () => {
    const without = await whereFor(undefined);
    const empty = await whereFor(NO_BOARD);
    expect(empty).toEqual(without);
    expect(without.text).not.toContain("quote_cruise");
    expect(without.text).not.toContain("is_featured");
  });

  it("featured adds the is_featured condition", async () => {
    expect((await whereFor({ ...NO_BOARD, featured: true })).text).toContain('"is_featured"');
  });

  it("a region type excludes cruises and lodges and matches that region's country ids only", async () => {
    const { text, params } = await whereFor({ ...NO_BOARD, types: ["med"] });
    expect(text).toContain("NOT (EXISTS");
    expect(text).toContain('"quote_cruise"');
    expect(params).toContain("c-spain");
    expect(params).not.toContain("c-usa");
  });

  it("cruise needs no country lookup", async () => {
    const { text, params } = await whereFor({ ...NO_BOARD, types: ["cruise"] });
    expect(text).toContain('"quote_cruise"');
    expect(params).toContain("%cruise%");
    expect(params).not.toContain("c-spain");
  });

  it("other is a null or unmapped country; a region with no countries matches nothing", async () => {
    const other = await whereFor({ ...NO_BOARD, types: ["other"] });
    expect(other.text).toContain("IS NULL OR");
    expect(other.text).toContain("NOT IN");
    expect(other.params).toEqual(expect.arrayContaining(["c-spain", "c-usa"]));
    expect(other.params).not.toContain("c-mars");
    expect((await whereFor({ ...NO_BOARD, types: ["uae"] })).text).toContain("(false)");
  });

  it("destinations are matched lower-cased and trimmed, falling back to the park name", async () => {
    const { text, params } = await whereFor({ ...NO_BOARD, dests: ["  Majorca ", "Cornwall"] });
    expect(params).toEqual(expect.arrayContaining(["majorca", "cornwall"]));
    expect(text).toContain('"park_table"');
    expect(text).toContain('"is_primary"');
  });
});

describe("newQuoteRepository.countFreeQuoteBoardFacets", () => {
  const query = (over: Partial<FreeQuoteBoardQuery> = {}): FreeQuoteBoardQuery => ({
    search: "", tags: [], scheduledOnly: false, scheduleFilter: "none", rangeStart: "", rangeEnd: "",
    unscheduledOnly: false, showOnPortal: false, portalStatus: "all", board: NO_BOARD, ...over,
  });
  const render = (value: unknown) => new PgDialect().sqlToQuery(value as SQL);
  const filterOf = (key: string) => {
    const fields = selectCalls.find((f) => !!f && typeof f === "object" && "total" in f) as Record<string, unknown>;
    return render(fields[key]);
  };
  const run = async (over: Partial<FreeQuoteBoardQuery>) => {
    setRows(COUNTRIES);
    return newQuoteRepository.countFreeQuoteBoardFacets(query(over), TRUSTED);
  };

  it("each dimension's counts skip its own filter and total applies all of them", async () => {
    await run({ socialStatus: "draft", board: { types: ["cruise"], dests: ["Majorca"], featured: false } });
    const has = (key: string) => {
      const { sql: text, params } = filterOf(key);
      return { status: text.includes('"onlySocialsId" IS NULL'), types: params.includes("%cruise%"), dests: params.includes("majorca") };
    };
    expect(has("total")).toEqual({ status: true, types: true, dests: true });
    expect(has("all")).toEqual({ status: false, types: true, dests: true });
    expect(has("posted")).toEqual({ status: false, types: true, dests: true });
    expect(has("type_med")).toMatchObject({ status: true, dests: true });
    // The med column carries only its own type condition (NOT cruise), never the picked types OR'd in.
    expect(filterOf("type_med").sql).toContain("NOT (EXISTS");
    const destWhere = renderWhere(1);
    expect(destWhere.text).toContain('"onlySocialsId" IS NULL');
    expect(destWhere.params).toContain("%cruise%");
    expect(destWhere.params).not.toContain("majorca");
  });

  it("applies the scheduled date range to both queries as one EXISTS on travel_deal", async () => {
    await run({ scheduledOnly: true, rangeStart: "2026-10-01T00:00:00.000Z", rangeEnd: "2026-10-31T00:00:00.000Z" });
    for (const index of [0, 1]) {
      const { text, params } = renderWhere(index);
      expect(text).toContain('EXISTS (SELECT 1 FROM "travel_deal"');
      expect(text).toContain('"onlySocialsId" is not null');
      expect(params).toEqual(expect.arrayContaining(["2026-10-01T00:00:00.000Z", "2026-10-31T00:00:00.000Z"]));
    }
    expect(whereCalls).toHaveLength(2);
  });

  it("keeps the free-list base conditions and scope", async () => {
    setRows(COUNTRIES);
    await newQuoteRepository.countFreeQuoteBoardFacets(query(), { orgId: "org1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false });
    const { text, params } = renderWhere(0);
    expect(text).toContain('"isFreeQuote"');
    expect(text).toContain('"not_for_social"');
    expect(text).toContain("is_test");
    expect(params).toEqual(expect.arrayContaining(["org1", "b1"]));
  });
});
