import { describe, expect, it } from "vitest";
import {
  bookingParamsValidator,
  bulkRemindersValidator,
  editPaymentValidator,
  listValidator,
  moveDueDateValidator,
  recordPaymentValidator,
  sendReminderValidator,
  summaryValidator,
} from "./balances.validator";

const ID = "0b9f1c52-6a1e-4c1c-9d55-1d6a3f0a2b10";

describe("listValidator", () => {
  const ok = (query: Record<string, unknown>) => listValidator.safeParse({ query }).success;
  it("accepts no query and every known field", () => {
    expect(ok({})).toBe(true);
    expect(ok({ filter: "overdue", agentId: ID, q: "lee", branchId: ID, page: "2", pageSize: "100" })).toBe(true);
  });
  it("rejects unknown filters, extra fields, bad ids and silly paging", () => {
    expect(ok({ filter: "weekly" })).toBe(false);
    expect(ok({ orgId: ID })).toBe(false);
    expect(ok({ agentId: "" })).toBe(false);
    expect(ok({ agentId: "x".repeat(65) })).toBe(false);
    expect(ok({ agentId: "user_2abc" })).toBe(true);
    expect(ok({ page: "0" })).toBe(false);
    expect(ok({ pageSize: "101" })).toBe(false);
    expect(ok({ q: "a".repeat(400) })).toBe(false);
  });
  it("takes real due dates, either end open, From on or before To", () => {
    expect(ok({ filter: "due" })).toBe(true);
    expect(ok({ filter: "later" })).toBe(false);
    expect(ok({ dueFrom: "2027-03-01" })).toBe(true);
    expect(ok({ dueTo: "2027-03-31" })).toBe(true);
    expect(ok({ dueFrom: "2027-03-01", dueTo: "2027-03-01" })).toBe(true);
    expect(ok({ dueFrom: "2027-03-02", dueTo: "2027-03-01" })).toBe(false);
    expect(ok({ dueFrom: "2027-02-30" })).toBe(false);
    expect(ok({ dueTo: "31/03/2027" })).toBe(false);
    expect(ok({ dueTo: "" })).toBe(false);
  });
  it("the summary takes only a branch", () => {
    expect(summaryValidator.safeParse({ query: { branchId: ID } }).success).toBe(true);
    expect(summaryValidator.safeParse({ query: { filter: "all" } }).success).toBe(false);
  });
});

describe("recordPaymentValidator", () => {
  const run = (body: unknown, params: unknown = { bookingId: ID }) => recordPaymentValidator.safeParse({ params, body });
  const good = { amountPence: 12050, method: "bank_transfer", paidAt: "2026-12-10" };
  it("accepts whole pence, a method and a real date", () => {
    expect(run(good).success).toBe(true);
    expect(run({ ...good, note: "  deposit " }).success).toBe(true);
  });
  it("refuses zero, negative, fractional, huge and non-number amounts with the plain message", () => {
    for (const amountPence of [0, -1, 10.5, 100_000_000, "100", null]) expect(run({ ...good, amountPence }).success).toBe(false);
    const r = run({ ...good, amountPence: 0 });
    if (!r.success) expect(r.error.errors[0]?.message).toBe("Enter an amount of at least 1p, in pounds and pence.");
  });
  it("refuses unknown methods, fake dates, long notes, extra fields and bad ids", () => {
    expect(run({ ...good, method: "cheque" }).success).toBe(false);
    expect(run({ ...good, paidAt: "2026-02-30" }).success).toBe(false);
    expect(run({ ...good, note: "x".repeat(201) }).success).toBe(false);
    expect(run({ ...good, orgId: "o" }).success).toBe(false);
    expect(run(good, { bookingId: "nope" }).success).toBe(false);
  });
});

describe("editPaymentValidator", () => {
  const run = (body: unknown) => editPaymentValidator.safeParse({ params: { bookingId: ID, paymentId: ID }, body });
  it("needs at least one field, and lets the note be cleared", () => {
    expect(run({}).success).toBe(false);
    expect(run({ amountPence: 5 }).success).toBe(true);
    expect(run({ note: null }).success).toBe(true);
    expect(run({ amountPence: 0 }).success).toBe(false);
  });
});

describe("moveDueDateValidator", () => {
  const run = (body: unknown) => moveDueDateValidator.safeParse({ params: { bookingId: ID }, body });
  it("takes a real date, two flags, an optional reason and channel", () => {
    expect(run({ dueDate: "2027-01-10", restartReminders: true, tellClient: false }).success).toBe(true);
    expect(run({ dueDate: "2027-01-10", restartReminders: true, tellClient: true, channel: "sms", reason: "Holiday" }).success).toBe(true);
    expect(run({ dueDate: "2027-13-10", restartReminders: true, tellClient: false }).success).toBe(false);
    expect(run({ dueDate: "2027-01-10", tellClient: false }).success).toBe(false);
    expect(run({ dueDate: "2027-01-10", restartReminders: true, tellClient: false, channel: "email" }).success).toBe(false);
  });
});

describe("reminder validators", () => {
  it("stage is 1, 2 or 3", () => {
    const run = (body: unknown) => sendReminderValidator.safeParse({ params: { bookingId: ID }, body }).success;
    expect(run({ stage: 1 })).toBe(true);
    expect(run({ stage: 3, channel: "whatsapp" })).toBe(true);
    expect(run({ stage: 4 })).toBe(false);
    expect(run({ stage: "1" })).toBe(false);
  });
  it("bulk needs the count the confirm step showed", () => {
    const run = (body: unknown) => bulkRemindersValidator.safeParse({ body }).success;
    expect(run({ expectedCount: 12 })).toBe(true);
    expect(run({ expectedCount: 12, branchId: ID })).toBe(true);
    expect(run({})).toBe(false);
    expect(run({ expectedCount: -1 })).toBe(false);
    expect(run({ expectedCount: 1.5 })).toBe(false);
  });
  it("booking params need a uuid", () => {
    expect(bookingParamsValidator.safeParse({ params: { bookingId: ID } }).success).toBe(true);
    expect(bookingParamsValidator.safeParse({ params: { bookingId: "reminders" } }).success).toBe(false);
  });
});
