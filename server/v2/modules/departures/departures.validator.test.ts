import { describe, it, expect } from "vitest";
import {
  balancesPageValidator,
  facetsValidator,
  listValidator,
  patchCheckValidator,
  summaryValidator,
  ticketsPageValidator,
} from "./departures.validator";

const ID = "0b9f1c52-6a1e-4c1c-9d55-1d6a3f0a2b10";

describe("ticketsPageValidator", () => {
  const ok = (query: Record<string, unknown>) => ticketsPageValidator.safeParse({ query }).success;

  it("accepts no query, and every known field", () => {
    expect(ok({})).toBe(true);
    expect(ok({ show: "done", q: "rhodes", operator: "TUI", branchId: ID, page: "2", pageSize: "100" })).toBe(true);
  });

  it("only knows todo, done and all", () => {
    for (const show of ["todo", "done", "all"]) expect(ok({ show })).toBe(true);
    expect(ok({ show: "unpaid" })).toBe(false);
  });

  it("page is a whole number from 1; pageSize from 1 to 100", () => {
    expect(ok({ page: "1" })).toBe(true);
    expect(ok({ page: "0" })).toBe(false);
    expect(ok({ page: "-1" })).toBe(false);
    expect(ok({ page: "1.5" })).toBe(false);
    expect(ok({ page: "abc" })).toBe(false);
    expect(ok({ page: "100001" })).toBe(false);
    expect(ok({ pageSize: "1" })).toBe(true);
    expect(ok({ pageSize: "100" })).toBe(true);
    expect(ok({ pageSize: "101" })).toBe(false);
    expect(ok({ pageSize: "0" })).toBe(false);
  });

  it("q may be 80 characters after trimming, no more; arrays are refused", () => {
    expect(ok({ q: "x".repeat(80) })).toBe(true);
    expect(ok({ q: `  ${"x".repeat(80)}  ` })).toBe(true);
    expect(ok({ q: "x".repeat(81) })).toBe(false);
    expect(ok({ q: ["a", "b"] })).toBe(false);
  });

  it("branchId must be a uuid, operator a non-empty name, and unknown keys are refused", () => {
    expect(ok({ branchId: "nope" })).toBe(false);
    expect(ok({ operator: "" })).toBe(false);
    expect(ok({ operator: "x".repeat(201) })).toBe(false);
    expect(ok({ supplier: "TUI" })).toBe(false);
    expect(ok({ limit: "5" })).toBe(false);
  });
});

describe("balancesPageValidator", () => {
  const ok = (query: Record<string, unknown>) => balancesPageValidator.safeParse({ query }).success;

  it("accepts unpaid, paid and all, with a supplier", () => {
    for (const show of ["unpaid", "paid", "all"]) expect(ok({ show, supplier: "Jet2", page: "1", pageSize: "25", q: "S1" })).toBe(true);
    expect(ok({ show: "todo" })).toBe(false);
  });

  it("uses supplier, not operator", () => {
    expect(ok({ operator: "TUI" })).toBe(false);
  });
});

describe("facetsValidator", () => {
  it("takes only an optional shop", () => {
    expect(facetsValidator.safeParse({ query: {} }).success).toBe(true);
    expect(facetsValidator.safeParse({ query: { branchId: ID } }).success).toBe(true);
    expect(facetsValidator.safeParse({ query: { branchId: "nope" } }).success).toBe(false);
    expect(facetsValidator.safeParse({ query: { show: "all" } }).success).toBe(false);
  });
});

describe("listValidator", () => {
  const ok = (query: Record<string, string>) => listValidator.safeParse({ query }).success;

  it("accepts no dates, one date, or a window", () => {
    expect(ok({})).toBe(true);
    expect(ok({ from: "2026-10-20" })).toBe(true);
    expect(ok({ to: "2026-10-27" })).toBe(true);
    expect(ok({ from: "2026-10-20", to: "2026-10-27" })).toBe(true);
  });

  it("rejects bad dates, from >= to and spans over 400 days", () => {
    expect(ok({ from: "20-10-2026" })).toBe(false);
    expect(ok({ from: "2026-02-30" })).toBe(false);
    expect(ok({ from: "2026-10-20", to: "2026-10-20" })).toBe(false);
    expect(ok({ from: "2026-10-21", to: "2026-10-20" })).toBe(false);
    expect(ok({ from: "2025-01-01", to: "2026-03-01" })).toBe(false);
  });

  it("allows exactly 400 days", () => {
    expect(ok({ from: "2025-01-01", to: "2026-02-05" })).toBe(true);
  });
});

describe("branchId", () => {
  it("is optional on list and summary and must be a uuid", () => {
    expect(listValidator.safeParse({ query: { branchId: ID } }).success).toBe(true);
    expect(listValidator.safeParse({ query: { branchId: "nope" } }).success).toBe(false);
    expect(summaryValidator.safeParse({ query: { days: "14", branchId: ID } }).success).toBe(true);
    expect(summaryValidator.safeParse({ query: { branchId: "nope" } }).success).toBe(false);
  });
});

describe("list limit", () => {
  const ok = (limit: string) => listValidator.safeParse({ query: { limit } }).success;

  it("is optional and 1..50", () => {
    expect(listValidator.safeParse({ query: {} }).success).toBe(true);
    expect(ok("6")).toBe(true);
    expect(ok("50")).toBe(true);
    expect(ok("0")).toBe(false);
    expect(ok("51")).toBe(false);
    expect(ok("six")).toBe(false);
  });
});

describe("summaryValidator", () => {
  const ok = (days?: string) => summaryValidator.safeParse({ query: days === undefined ? {} : { days } }).success;

  it("days is optional and 1..400", () => {
    expect(ok()).toBe(true);
    expect(ok("7")).toBe(true);
    expect(ok("400")).toBe(true);
    expect(ok("0")).toBe(false);
    expect(ok("401")).toBe(false);
    expect(ok("seven")).toBe(false);
  });
});

describe("patchCheckValidator", () => {
  const run = (params: unknown, body: unknown) => patchCheckValidator.safeParse({ params, body }).success;

  it("accepts each known key with a boolean", () => {
    for (const key of ["checkIn", "ticketsInHouse", "passportInfo", "ticketsPickUp", "completed", "fullyPaid"]) {
      expect(run({ bookingId: ID }, { key, value: true })).toBe(true);
    }
  });

  it("rejects unknown keys, non-boolean values, extra fields and bad ids", () => {
    expect(run({ bookingId: ID }, { key: "paid", value: true })).toBe(false);
    expect(run({ bookingId: ID }, { key: "checkIn", value: "yes" })).toBe(false);
    expect(run({ bookingId: ID }, { key: "checkIn" })).toBe(false);
    expect(run({ bookingId: ID }, { key: "checkIn", value: true, orgId: "x" })).toBe(false);
    expect(run({ bookingId: "nope" }, { key: "checkIn", value: true })).toBe(false);
  });
});

describe("listValidator lone bounds and strictness", () => {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const ok = (query: Record<string, string>) => listValidator.safeParse({ query }).success;

  it("a lone from may reach back at most 400 days, a lone to ahead at most 400 days", () => {
    expect(ok({ from: day(-390) })).toBe(true);
    expect(ok({ from: day(-420) })).toBe(false);
    expect(ok({ to: day(390) })).toBe(true);
    expect(ok({ to: day(420) })).toBe(false);
  });

  it("rejects unknown query keys", () => {
    expect(ok({ from: day(0), org: "x" })).toBe(false);
  });
});
