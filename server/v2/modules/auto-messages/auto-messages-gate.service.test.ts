import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./auto-messages.repository", () => ({
  autoMessagesRepository: {
    findRulesForPurpose: vi.fn(),
    hasLedgerRow: vi.fn(),
    listEnabledReminderDays: vi.fn(),
    recordReminderSendsFromLog: vi.fn(),
    listSmsRows: vi.fn(),
    hasSentReminderInLog: vi.fn(),
    mirrorToExistingRules: vi.fn(),
  },
}));

import { autoMessagesGate } from "./auto-messages-gate.service";
import { autoMessagesRepository as repo } from "./auto-messages.repository";

const rule = (over: Record<string, unknown> = {}) => ({ id: "r1", orgId: "o1", purpose: "departure_reminder", enabled: true, daysOffset: 14, ...over });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.mocked(repo.hasLedgerRow).mockResolvedValue(false);
  vi.mocked(repo.hasSentReminderInLog).mockResolvedValue(false);
  vi.mocked(repo.listSmsRows).mockResolvedValue([]);
  vi.mocked(repo.mirrorToExistingRules).mockResolvedValue(1);
});

describe("ruleVerdict", () => {
  it("is legacy when the agency has no rule (or the table is missing, which reads as no rows)", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([]);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "booking_confirmation" })).toBe("legacy");
  });

  it("an enabled rule is on for an event message, a disabled one is off (the rule wins over the SMS row)", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule({ purpose: "booking_confirmation", enabled: true, daysOffset: null })] as never);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "booking_confirmation" })).toBe("on");
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule({ purpose: "booking_confirmation", enabled: false, daysOffset: null })] as never);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "booking_confirmation" })).toBe("off");
  });

  it("a timed reminder is on only for the rule's own days", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule()] as never);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 14 })).toBe("on");
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 7 })).toBe("off");
  });

  it("a timed rule with no days never matches", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule({ daysOffset: null })] as never);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 14 })).toBe("off");
  });

  it("a booking already reminded under this rule (ledger) is off, so changing the days never re-reminds it", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule({ daysOffset: 3 })] as never);
    vi.mocked(repo.hasLedgerRow).mockResolvedValue(true);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 3, bookingId: "b1" })).toBe("off");
    expect(repo.hasLedgerRow).toHaveBeenCalledWith({ orgId: "o1", purpose: "departure_reminder", subjectType: "booking", subjectId: "b1", periodKey: "once" });
  });

  it("does not consult the ledger without a booking or for a disabled rule", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule({ enabled: false })] as never);
    await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 14, bookingId: "b1" });
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule()] as never);
    await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 14 });
    expect(repo.hasLedgerRow).not.toHaveBeenCalled();
  });

  it("fails closed: a rules read that fails (not a missing table) sends nothing", async () => {
    vi.mocked(repo.findRulesForPurpose).mockRejectedValue(new Error("db down"));
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "booking_confirmation" })).toBe("off");
  });

  it("fails closed when the ledger read fails", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule()] as never);
    vi.mocked(repo.hasLedgerRow).mockRejectedValue(new Error("db down"));
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 14, bookingId: "b1" })).toBe("off");
  });
});

describe("ruleVerdict: off always means off", () => {
  const smsRow = (over: Record<string, unknown> = {}) => ({ id: "s1", active: true, autoTrigger: "days_before_departure", category: "reminder", triggerDaysBefore: 14, body: "x", ...over });

  it("duplicate rows that disagree: any disabled row means off", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule({ id: "a" }), rule({ id: "b", enabled: false })] as never);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 14 })).toBe("off");
  });

  it("defence: a rule that says on is off when the agency has text rows for the type and none is active", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule()] as never);
    vi.mocked(repo.listSmsRows).mockResolvedValue([smsRow({ active: false })] as never);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 14 })).toBe("off");
  });

  it("defence: stays on with one active matching row, with no text rows at all, or when only another type's rows are off", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule()] as never);
    vi.mocked(repo.listSmsRows).mockResolvedValue([smsRow({ id: "a", active: false }), smsRow({ id: "b", active: true })] as never);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 14 })).toBe("on");
    vi.mocked(repo.listSmsRows).mockResolvedValue([]);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 14 })).toBe("on");
    vi.mocked(repo.listSmsRows).mockResolvedValue([smsRow({ category: "balance_due", active: false })] as never);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 14 })).toBe("on");
  });

  it("defence also covers event types (booking confirmation)", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule({ purpose: "booking_confirmation", daysOffset: null })] as never);
    vi.mocked(repo.listSmsRows).mockResolvedValue([smsRow({ autoTrigger: "on_booking_create", category: "general", active: false })] as never);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "booking_confirmation" })).toBe("off");
  });

  it("a reminder the log already shows as sent for this booking (any date) is off, even with no ledger row", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule({ daysOffset: 3 })] as never);
    vi.mocked(repo.hasSentReminderInLog).mockResolvedValue(true);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 3, bookingId: "b1" })).toBe("off");
    expect(repo.hasSentReminderInLog).toHaveBeenCalledWith({ orgId: "o1", purpose: "departure_reminder", bookingId: "b1" });
  });

  it("without a prior send the reminder is on", async () => {
    vi.mocked(repo.findRulesForPurpose).mockResolvedValue([rule({ daysOffset: 3 })] as never);
    expect(await autoMessagesGate.ruleVerdict({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 3, bookingId: "b1" })).toBe("on");
  });
});

describe("syncRulesFromSmsRows (SMS page -> rule)", () => {
  const smsRow = (over: Record<string, unknown> = {}) => ({ id: "s1", active: true, autoTrigger: "days_before_departure", category: "reminder", triggerDaysBefore: 14, body: "x", ...over });
  const touched = [{ autoTrigger: "days_before_departure", category: "reminder", triggerDaysBefore: 14 }];

  it("switching the only row off turns the existing rule off", async () => {
    vi.mocked(repo.listSmsRows).mockResolvedValue([smsRow({ active: false })] as never);
    await autoMessagesGate.syncRulesFromSmsRows({ orgId: "o1", userId: "u1", touched, activeChanged: true });
    expect(repo.mirrorToExistingRules).toHaveBeenCalledWith("o1", "departure_reminder", { enabled: false }, "u1");
    expect(repo.mirrorToExistingRules).toHaveBeenCalledTimes(1);
  });

  it("another active row of the type keeps the rule on", async () => {
    vi.mocked(repo.listSmsRows).mockResolvedValue([smsRow({ id: "a", active: false }), smsRow({ id: "b" })] as never);
    await autoMessagesGate.syncRulesFromSmsRows({ orgId: "o1", userId: null, touched, activeChanged: true });
    expect(repo.mirrorToExistingRules).toHaveBeenCalledWith("o1", "departure_reminder", { enabled: true }, null);
  });

  it("changed days on the row that stands for the reminder update the rule's days", async () => {
    vi.mocked(repo.listSmsRows).mockResolvedValue([smsRow({ triggerDaysBefore: 5 })] as never);
    await autoMessagesGate.syncRulesFromSmsRows({ orgId: "o1", userId: "u1", touched, activeChanged: false, daysChangedOnRowId: "s1" });
    expect(repo.mirrorToExistingRules).toHaveBeenCalledWith("o1", "departure_reminder", { daysOffset: 5 }, "u1");
  });

  it("days changed on one of several active rows are not guessed onto the rule", async () => {
    vi.mocked(repo.listSmsRows).mockResolvedValue([smsRow({ id: "a" }), smsRow({ id: "b", triggerDaysBefore: 1 })] as never);
    await autoMessagesGate.syncRulesFromSmsRows({ orgId: "o1", userId: "u1", touched, activeChanged: false, daysChangedOnRowId: "a" });
    expect(repo.mirrorToExistingRules).not.toHaveBeenCalled();
  });

  it("ignores other types, and never throws", async () => {
    vi.mocked(repo.listSmsRows).mockResolvedValue([smsRow()] as never);
    await autoMessagesGate.syncRulesFromSmsRows({ orgId: "o1", userId: null, touched: [{ autoTrigger: "on_pin_set", category: "general" }], activeChanged: true });
    expect(repo.mirrorToExistingRules).not.toHaveBeenCalled(); // no portal_ready row left: nothing to mirror from
    vi.mocked(repo.listSmsRows).mockResolvedValue([smsRow({ id: "p", autoTrigger: "on_pin_set", category: "general", active: false })] as never);
    await autoMessagesGate.syncRulesFromSmsRows({ orgId: "o1", userId: null, touched: [{ autoTrigger: "on_pin_set", category: "general" }], activeChanged: true });
    expect(repo.mirrorToExistingRules).toHaveBeenCalledTimes(1);
    expect(repo.mirrorToExistingRules).toHaveBeenCalledWith("o1", "portal_ready", { enabled: false }, null);
    vi.mocked(repo.listSmsRows).mockRejectedValue(new Error("db down"));
    await expect(autoMessagesGate.syncRulesFromSmsRows({ orgId: "o1", userId: null, touched, activeChanged: true })).resolves.toBeUndefined();
  });
});

describe("sweep helpers", () => {
  it("returns the enabled rule days", async () => {
    vi.mocked(repo.listEnabledReminderDays).mockResolvedValue([14, 3]);
    expect(await autoMessagesGate.listRuleTargetDays()).toEqual([14, 3]);
  });

  it("a failed read adds no days (the sweep keeps its SMS-row days)", async () => {
    vi.mocked(repo.listEnabledReminderDays).mockRejectedValue(new Error("db down"));
    expect(await autoMessagesGate.listRuleTargetDays()).toEqual([]);
  });

  it("recording a reminder never throws", async () => {
    vi.mocked(repo.recordReminderSendsFromLog).mockRejectedValue(new Error("db down"));
    await expect(autoMessagesGate.recordReminderSends("b1", new Date())).resolves.toBeUndefined();
  });
});
