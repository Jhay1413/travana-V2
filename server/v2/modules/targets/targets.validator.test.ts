import { describe, it, expect } from "vitest";
import { upsertShopTargetsValidator, upsertAgentTargetsValidator, branchQueryValidator } from "./targets.validator";

const shopItem = { year: 2026, month: 3, targetAmount: "100.00" };
const agentItem = { ...shopItem, userId: "u1" };

describe("upsertShopTargetsValidator", () => {
  it("accepts a valid body with optional branchId", () => {
    expect(upsertShopTargetsValidator.safeParse({ query: {}, body: { targets: [shopItem], branchId: "b1" } }).success).toBe(true);
  });
  it("rejects a missing, non-array or empty targets list", () => {
    for (const targets of [undefined, "x", []]) {
      expect(upsertShopTargetsValidator.safeParse({ query: {}, body: { targets } }).success).toBe(false);
    }
  });
  it("rejects non-numeric month and non-string amount", () => {
    expect(upsertShopTargetsValidator.safeParse({ query: {}, body: { targets: [{ ...shopItem, month: "3" }] } }).success).toBe(false);
    expect(upsertShopTargetsValidator.safeParse({ query: {}, body: { targets: [{ ...shopItem, targetAmount: 5 }] } }).success).toBe(false);
  });
});

describe("upsertAgentTargetsValidator", () => {
  it("accepts a valid body", () => {
    expect(upsertAgentTargetsValidator.safeParse({ query: {}, body: { targets: [agentItem] } }).success).toBe(true);
  });
  it("requires userId on every item", () => {
    const r = upsertAgentTargetsValidator.safeParse({ query: {}, body: { targets: [shopItem] } });
    expect(r.success).toBe(false);
  });
  it("rejects an empty list", () => {
    expect(upsertAgentTargetsValidator.safeParse({ query: {}, body: { targets: [] } }).success).toBe(false);
  });
});

describe("branchQueryValidator", () => {
  it("accepts no branchId or a non-empty one, rejects empty", () => {
    expect(branchQueryValidator.safeParse({ query: {} }).success).toBe(true);
    expect(branchQueryValidator.safeParse({ query: { branchId: "b1" } }).success).toBe(true);
    expect(branchQueryValidator.safeParse({ query: { branchId: "" } }).success).toBe(false);
  });
});

import {
  yearQueryValidator,
  monthsBodyValidator,
  overrideBodyValidator,
  revertOverrideValidator,
  allocationValidator,
  gridQueryValidator,
  gridRowBodyValidator,
  historyQueryValidator,
} from "./targets.validator";

const twelve = (v = 1000) => new Array<number>(12).fill(v);
const UUID = "6f1c1c0e-2f55-4a40-9d4e-0c5a3f2f9b11";

describe("yearQueryValidator", () => {
  it("coerces a numeric string and bounds the year", () => {
    expect(yearQueryValidator.safeParse({ query: { year: "2026" } }).success).toBe(true);
    expect(yearQueryValidator.safeParse({ query: { year: "1999" } }).success).toBe(false);
    expect(yearQueryValidator.safeParse({ query: { year: "2101" } }).success).toBe(false);
    expect(yearQueryValidator.safeParse({ query: {} }).success).toBe(false);
  });
});

describe("monthsBodyValidator", () => {
  const parse = (body: unknown) => monthsBodyValidator.safeParse({ body });
  it("accepts 12 whole non-negative pounds", () => {
    expect(parse({ year: 2026, months: twelve() }).success).toBe(true);
    expect(parse({ year: 2026, months: twelve(50_000_000) }).success).toBe(true);
  });
  it("rejects wrong length, fractions, negatives, over-cap and bad years", () => {
    expect(parse({ year: 2026, months: [1, 2] }).success).toBe(false);
    expect(parse({ year: 2026, months: [...twelve().slice(1), 10.5] }).success).toBe(false);
    expect(parse({ year: 2026, months: [...twelve().slice(1), -1] }).success).toBe(false);
    expect(parse({ year: 2026, months: [...twelve().slice(1), 50_000_001] }).success).toBe(false);
    expect(parse({ year: 1999, months: twelve() }).success).toBe(false);
    expect(parse({ year: 2101, months: twelve() }).success).toBe(false);
    expect(parse({ year: 2026, months: twelve().map(String) }).success).toBe(false);
  });
});

describe("override validators", () => {
  it("accepts an optional or null note and requires the userId param", () => {
    const ok = (note?: string | null) =>
      overrideBodyValidator.safeParse({ params: { userId: "u1" }, body: { year: 2026, months: twelve(), note } }).success;
    expect(ok()).toBe(true);
    expect(ok(null)).toBe(true);
    expect(ok("Agreed with Sam")).toBe(true);
    expect(overrideBodyValidator.safeParse({ params: {}, body: { year: 2026, months: twelve() } }).success).toBe(false);
  });
  it("revert needs a year query", () => {
    expect(revertOverrideValidator.safeParse({ params: { userId: "u1" }, query: { year: "2026" } }).success).toBe(true);
    expect(revertOverrideValidator.safeParse({ params: { userId: "u1" }, query: {} }).success).toBe(false);
  });
});

describe("allocationValidator", () => {
  const parse = (body: unknown) => allocationValidator.safeParse({ body });
  it("accepts any non-empty combination of business, shops and agents", () => {
    expect(parse({ year: 2026, business: { months: twelve() } }).success).toBe(true);
    expect(parse({ year: 2026, shops: [{ branchId: UUID, months: twelve() }] }).success).toBe(true);
    expect(parse({ year: 2026, agents: [{ branchId: UUID, userId: "u1", months: twelve() }] }).success).toBe(true);
  });
  it("rejects an empty payload and malformed rows", () => {
    expect(parse({ year: 2026 }).success).toBe(false);
    expect(parse({ year: 2026, shops: [] }).success).toBe(false);
    expect(parse({ year: 2026, shops: [{ branchId: "nope", months: twelve() }] }).success).toBe(false);
    expect(parse({ year: 2026, agents: [{ branchId: UUID, userId: "", months: twelve() }] }).success).toBe(false);
    expect(parse({ year: 2026, agents: [{ branchId: UUID, userId: "u1", months: [1] }] }).success).toBe(false);
  });
});

describe("gridRowBodyValidator", () => {
  const BRANCH = "6f1c1e2a-8a53-4a8b-9f3e-2f4a5b6c7d8e";
  const months = (v: number) => new Array<number>(12).fill(v);
  const base = { year: 2026, metric: "profit", kind: "agent", branchId: BRANCH, userId: "u1", months: months(1000), stretchPercent: 20 };
  const parse = (body: Record<string, unknown>) => gridRowBodyValidator.safeParse({ body });

  it("accepts a valid agent row and a shop row without userId", () => {
    expect(parse(base).success).toBe(true);
    expect(parse({ ...base, kind: "shop", userId: undefined }).success).toBe(true);
  });

  it("requires exactly 12 whole, non-negative months", () => {
    expect(parse({ ...base, months: [1, 2] }).success).toBe(false);
    expect(parse({ ...base, months: months(1.5) }).success).toBe(false);
    expect(parse({ ...base, months: months(-1) }).success).toBe(false);
  });

  it("accepts a note (max 500) on a homeworker profit row only", () => {
    const hw = { ...base, kind: "homeworker" };
    expect(parse({ ...hw, note: "Raised after review" }).success).toBe(true);
    expect(parse({ ...hw, note: null }).success).toBe(true);
    expect(parse({ ...hw, note: "" }).success).toBe(true);
    expect(parse({ ...hw, note: "x".repeat(500) }).success).toBe(true);
    expect(parse({ ...hw, note: "x".repeat(501) }).success).toBe(false);
    expect(parse({ ...hw, metric: "bookings", note: "x" }).success).toBe(false);
    expect(parse({ ...base, note: "x" }).success).toBe(false);
    expect(parse({ ...base, kind: "shop", userId: undefined, note: "x" }).success).toBe(false);
  });

  it("caps profit months", () => {
    expect(parse({ ...base, months: months(50_000_000) }).success).toBe(true);
    expect(parse({ ...base, months: months(50_000_001) }).success).toBe(false);
  });

  it("rejects a bookings save: the bookings target is derived from the profit target", () => {
    const r = parse({ ...base, metric: "bookings", months: months(100) });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r)).toContain("worked out from the profit target");
    expect(parse({ ...base, kind: "homeworker", metric: "bookings", note: "x" }).success).toBe(false);
  });

  it("rejects an unknown metric or kind and a non-uuid branch", () => {
    expect(parse({ ...base, metric: "sales" }).success).toBe(false);
    expect(parse({ ...base, kind: "company" }).success).toBe(false);
    expect(parse({ ...base, branchId: "nope" }).success).toBe(false);
  });

  it("stretch must be an integer 0..200", () => {
    for (const bad of [-1, 201, 12.5]) expect(parse({ ...base, stretchPercent: bad }).success).toBe(false);
    for (const ok of [0, 200]) expect(parse({ ...base, stretchPercent: ok }).success).toBe(true);
  });

  it("year must be 2000-2100", () => {
    expect(parse({ ...base, year: 1999 }).success).toBe(false);
    expect(parse({ ...base, year: 2101 }).success).toBe(false);
  });

  it("userId is required for agent/homeworker and forbidden for shop", () => {
    expect(parse({ ...base, userId: undefined }).success).toBe(false);
    expect(parse({ ...base, kind: "homeworker", userId: undefined }).success).toBe(false);
    expect(parse({ ...base, kind: "shop" }).success).toBe(false);
  });

  it("bonus is accepted for homeworker only, 0..100 with at most 2 decimals, nullable", () => {
    const hw = { ...base, kind: "homeworker" };
    expect(parse({ ...hw, bonusAtTarget: 5, bonusAtStretch: 12.25 }).success).toBe(true);
    expect(parse({ ...hw, bonusAtTarget: null, bonusAtStretch: null }).success).toBe(true);
    expect(parse({ ...hw, bonusAtTarget: 100.01 }).success).toBe(false);
    expect(parse({ ...hw, bonusAtTarget: -1 }).success).toBe(false);
    expect(parse({ ...hw, bonusAtTarget: 1.234 }).success).toBe(false);
    expect(parse({ ...base, bonusAtTarget: 5 }).success).toBe(false);
    expect(parse({ ...base, kind: "shop", userId: undefined, bonusAtStretch: 5 }).success).toBe(false);
  });
});

describe("gridQueryValidator / historyQueryValidator", () => {
  it("grid needs a year in range", () => {
    expect(gridQueryValidator.safeParse({ query: { year: "2026" } }).success).toBe(true);
    expect(gridQueryValidator.safeParse({ query: {} }).success).toBe(false);
    expect(gridQueryValidator.safeParse({ query: { year: "1900" } }).success).toBe(false);
  });
  it("history limit is 1..50", () => {
    expect(historyQueryValidator.safeParse({ query: { limit: "50" } }).success).toBe(true);
    expect(historyQueryValidator.safeParse({ query: {} }).success).toBe(true);
    for (const bad of ["0", "51", "x"]) expect(historyQueryValidator.safeParse({ query: { limit: bad } }).success).toBe(false);
  });
});

import { clearHandSetValidator } from "./targets.validator";

describe("clearHandSetValidator", () => {
  const BRANCH = "6f1c1e2a-8a53-4a8b-9f3e-2f4a5b6c7d8e";
  const parse = (v: unknown) => clearHandSetValidator.safeParse(v);
  it("needs a user, a branch uuid and a year", () => {
    expect(parse({ params: { userId: "u1" }, query: { year: "2026", branchId: BRANCH } }).success).toBe(true);
    expect(parse({ params: { userId: "" }, query: { year: "2026", branchId: BRANCH } }).success).toBe(false);
    expect(parse({ params: { userId: "u1" }, query: { year: "2026", branchId: "nope" } }).success).toBe(false);
    expect(parse({ params: { userId: "u1" }, query: { branchId: BRANCH } }).success).toBe(false);
  });
});

describe("gridRowBodyValidator breakEven", () => {
  const BRANCH = "6f1c1e2a-8a53-4a8b-9f3e-2f4a5b6c7d8e";
  const shopBody = { year: 2026, metric: "profit", kind: "shop", branchId: BRANCH, months: twelve(), stretchPercent: 20 };
  const parse = (body: Record<string, unknown>) => gridRowBodyValidator.safeParse({ body });

  it("accepts 12 whole non-negative pounds on a shop row, and omitted", () => {
    expect(parse({ ...shopBody, breakEven: twelve(500) }).success).toBe(true);
    expect(parse({ ...shopBody, breakEven: twelve(0) }).success).toBe(true);
    expect(parse({ ...shopBody, breakEven: twelve(50_000_000) }).success).toBe(true);
    expect(parse(shopBody).success).toBe(true);
  });
  it("rejects it on a non-shop row", () => {
    const agent = { ...shopBody, kind: "agent", userId: "u1", breakEven: twelve(500) };
    const r = parse(agent);
    expect(r.success).toBe(false);
    expect(JSON.stringify(r)).toContain("Break-even applies to shops only");
    expect(parse({ ...agent, kind: "homeworker" }).success).toBe(false);
  });
  it("rejects 11 entries, negatives, fractions and over the max", () => {
    expect(parse({ ...shopBody, breakEven: twelve(1).slice(1) }).success).toBe(false);
    expect(parse({ ...shopBody, breakEven: [...twelve(1).slice(1), -1] }).success).toBe(false);
    expect(parse({ ...shopBody, breakEven: [...twelve(1).slice(1), 1.5] }).success).toBe(false);
    expect(parse({ ...shopBody, breakEven: [...twelve(1).slice(1), 50_000_001] }).success).toBe(false);
  });
});
