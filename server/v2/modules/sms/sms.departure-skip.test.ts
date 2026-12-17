import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./sms.repository", () => ({
  smsRepository: {
    findClientById: vi.fn(),
    isOrgActive: vi.fn(),
    findActiveTemplatesByTrigger: vi.fn(),
    hasRecentAutoSend: vi.fn(),
    findOrgNameById: vi.fn(),
    findLatestActiveBookingForClient: vi.fn(),
    findLatestTokenedQuoteForClient: vi.fn(),
  },
}));
vi.mock("../platform-admin/platform-admin-credits.repository", () => ({
  platformAdminCreditsRepository: { consumeOneCredit: vi.fn(), attachMessageToCharge: vi.fn() },
  startOfMonthUtc: vi.fn(),
}));

import { sendAutoSmsTemplates } from "./sms.service";
import { smsRepository as repo } from "./sms.repository";

const SINCE = new Date("2026-10-20T00:00:00Z");

function template(id: string, category: string) {
  return { id, name: id, category, body: "Hi", autoTrigger: "days_before_departure" };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(repo.isOrgActive).mockResolvedValue(true);
  vi.mocked(repo.findClientById).mockResolvedValue({
    id: "c1", orgId: "o1", smsOptIn: true, phoneNumber: "07700900123", firstName: "Ann", surename: "Lee",
  } as never);
  // Every template that gets past the paid check is stopped by dedupe, so nothing is ever sent.
  vi.mocked(repo.hasRecentAutoSend).mockResolvedValue(true);
});

describe("days_before_departure sweep and the old balance reminder", () => {
  it("never fires a balance_due template (staff send balance reminders from Balances), without reaching dedupe", async () => {
    vi.mocked(repo.findActiveTemplatesByTrigger).mockResolvedValue([template("t1", "balance_due")] as never);

    const out = await sendAutoSmsTemplates({
      clientId: "c1", autoTrigger: "days_before_departure", dedupeSince: SINCE, bookingId: "bk1",
    });

    expect(out).toEqual({ sent: 0, skipped: 1, failed: 0, reason: "switched_off" });
    expect(repo.hasRecentAutoSend).not.toHaveBeenCalled();
  });

  it("keeps the other categories", async () => {
    vi.mocked(repo.findActiveTemplatesByTrigger).mockResolvedValue([
      template("t1", "tickets_ready"), template("t2", "custom"),
    ] as never);

    await sendAutoSmsTemplates({ clientId: "c1", autoTrigger: "days_before_departure", dedupeSince: SINCE, bookingId: "bk1" });

    expect(repo.hasRecentAutoSend).toHaveBeenCalledTimes(2);
  });

  it("skips only the balance_due templates in a mixed set", async () => {
    vi.mocked(repo.findActiveTemplatesByTrigger).mockResolvedValue([
      template("t1", "balance_due"), template("t2", "custom"), template("t3", "balance_due"),
    ] as never);

    const out = await sendAutoSmsTemplates({
      clientId: "c1", autoTrigger: "days_before_departure", dedupeSince: SINCE, bookingId: "bk1",
    });

    expect(out.skipped).toBe(3);
    expect(repo.hasRecentAutoSend).toHaveBeenCalledTimes(1);
    expect(repo.hasRecentAutoSend).toHaveBeenCalledWith("t2", "c1", SINCE);
  });

  it("only the departure sweep ignores balance_due: other triggers are untouched", async () => {
    vi.mocked(repo.findActiveTemplatesByTrigger).mockResolvedValue([template("t1", "balance_due")] as never);

    await sendAutoSmsTemplates({ clientId: "c1", autoTrigger: "on_booking_create", dedupeSince: SINCE, bookingId: "bk1" });

    expect(repo.hasRecentAutoSend).toHaveBeenCalledTimes(1);
  });

  it("fires only the templates configured for the days-before value being swept", async () => {
    vi.mocked(repo.findActiveTemplatesByTrigger).mockResolvedValue([
      { ...template("t14", "custom"), triggerDaysBefore: 14 },
      { ...template("t7", "custom"), triggerDaysBefore: 7 },
      { ...template("tnull", "custom"), triggerDaysBefore: null },
    ] as never);

    await sendAutoSmsTemplates({
      clientId: "c1", autoTrigger: "days_before_departure", dedupeSince: SINCE, bookingId: "bk1", triggerDaysBefore: 7,
    });

    expect(repo.hasRecentAutoSend).toHaveBeenCalledTimes(1);
    expect(repo.hasRecentAutoSend).toHaveBeenCalledWith("t7", "c1", SINCE);
  });

  it("does not filter by days when no value is given (event triggers)", async () => {
    vi.mocked(repo.findActiveTemplatesByTrigger).mockResolvedValue([
      { ...template("t14", "custom"), triggerDaysBefore: 14 },
      { ...template("t7", "custom"), triggerDaysBefore: 7 },
    ] as never);

    await sendAutoSmsTemplates({ clientId: "c1", autoTrigger: "days_before_departure", dedupeSince: SINCE });

    expect(repo.hasRecentAutoSend).toHaveBeenCalledTimes(2);
  });
});
