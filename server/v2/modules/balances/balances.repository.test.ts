import { beforeEach, describe, expect, it, vi } from "vitest";

// The real query builder over a driver that only records the SQL: nothing is connected to.
const sent = vi.hoisted(() => [] as { text: string; params: unknown[] }[]);
vi.mock("../../config/database", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return {
    db: drizzle(async (text, params) => {
      sent.push({ text, params });
      return { rows: [] };
    }),
    withDbTransaction: <T>(fn: () => Promise<T>) => fn(),
  };
});

import { balancesRepository } from "./balances.repository";
import type { BalanceAccess } from "./balances.types";

const access = { orgId: "org-1", branchId: null } as BalanceAccess;
const TODAY = "2026-12-30";

/**
 * A LIMIT on the derived table stops Postgres flattening it. Flattened, each outer aggregate repeats the money
 * subqueries and JIT compiles them for tens of seconds.
 */
describe("balancesRepository: the derived table is never flattened into the outer query", () => {
  beforeEach(() => {
    sent.length = 0;
  });

  it.each([
    ["summary", () => balancesRepository.summary(access, TODAY), 1],
    ["listPage", () => balancesRepository.listPage(access, TODAY, { filter: "all", page: 1, pageSize: 25, q: "" }), 2],
    ["listAgents", () => balancesRepository.listAgents(access, TODAY), 1],
    ["listBulkEligible", () => balancesRepository.listBulkEligible(access, TODAY, 50), 2],
    ["listOwingForIsell", () => balancesRepository.listOwingForIsell(access, TODAY), 1],
  ])("%s reads from a limited subquery that cuts nothing off", async (_name, run, queries) => {
    await run();
    expect(sent).toHaveLength(queries);
    for (const q of sent) {
      const match = /limit \$(\d+)\) "core"/.exec(q.text);
      expect(match).not.toBeNull();
      expect(q.params[Number(match?.[1]) - 1]).toBe(2_147_483_647);
    }
  });
});

describe("balancesRepository.listPage: the list filters", () => {
  beforeEach(() => {
    sent.length = 0;
  });
  const input = { agentId: null, q: null, page: 1, pageSize: 25 };

  it("'due' is owing with the due date within a month and no lower limit", async () => {
    await balancesRepository.listPage(access, TODAY, { ...input, filter: "due" });
    for (const q of sent) {
      expect(q.text).toContain('"days_to_due" <= 31');
      expect(q.text).not.toContain("BETWEEN");
    }
  });

  it("filters the effective due date in both the page and the count", async () => {
    await balancesRepository.listPage(access, TODAY, { ...input, filter: "all", dueFrom: "2027-03-01", dueTo: "2027-03-31" });
    expect(sent).toHaveLength(2);
    for (const q of sent) {
      const from = /"effective_due"::date >= \$(\d+)::date/.exec(q.text);
      const to = /"effective_due"::date <= \$(\d+)::date/.exec(q.text);
      expect(q.params[Number(from?.[1]) - 1]).toBe("2027-03-01");
      expect(q.params[Number(to?.[1]) - 1]).toBe("2027-03-31");
    }
  });

  it("leaves an open end out", async () => {
    await balancesRepository.listPage(access, TODAY, { ...input, filter: "all", dueFrom: null, dueTo: "2027-03-31" });
    for (const q of sent) {
      expect(q.text).not.toContain('"effective_due"::date >=');
      expect(q.text).toContain('"effective_due"::date <=');
    }
  });
});
