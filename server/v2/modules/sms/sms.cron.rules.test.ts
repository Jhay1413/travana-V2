import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("node-cron", () => ({ default: { schedule: vi.fn() } }));
vi.mock("./sms.repository", () => ({
  smsRepository: { runWithAdvisoryLock: vi.fn(), findAllActiveTemplatesByTrigger: vi.fn(), findActiveBookingsByTravelDate: vi.fn() },
}));
vi.mock("./sms.service", () => ({ fireAutoTriggerForClient: vi.fn() }));
const gate = vi.hoisted(() => ({ listRuleTargetDays: vi.fn(), recordReminderSends: vi.fn() }));
vi.mock("../auto-messages/auto-messages-gate.service", () => ({ autoMessagesGate: gate }));

import { runDaysBeforeDepartureSweep } from "./sms.cron";
import { smsRepository as repo } from "./sms.repository";
import { fireAutoTriggerForClient } from "./sms.service";

const NOW = new Date("2026-11-02T09:00:00Z");

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(repo.runWithAdvisoryLock).mockImplementation((async (_k: number, work: (l: { isHeld(): boolean }) => Promise<unknown>) => ({
    acquired: true,
    result: await work({ isHeld: () => true }),
  })) as never);
  vi.mocked(fireAutoTriggerForClient).mockResolvedValue({ sent: 1, skipped: 0, failed: 0 });
  gate.listRuleTargetDays.mockResolvedValue([]);
  gate.recordReminderSends.mockResolvedValue(undefined);
});

describe("sweep targets from Messages-page rules", () => {
  it("adds rule days to the SMS rows' days (a union), never replacing them", async () => {
    vi.mocked(repo.findAllActiveTemplatesByTrigger).mockResolvedValue([{ triggerDaysBefore: 7 }] as never);
    gate.listRuleTargetDays.mockResolvedValue([14, 7]);
    vi.mocked(repo.findActiveBookingsByTravelDate).mockResolvedValue([]);
    await runDaysBeforeDepartureSweep(NOW);
    expect(vi.mocked(repo.findActiveBookingsByTravelDate).mock.calls.map((c) => c[0])).toEqual(["2026-11-09", "2026-11-16"]);
  });

  it("scans rule days even when no SMS row is active", async () => {
    vi.mocked(repo.findAllActiveTemplatesByTrigger).mockResolvedValue([]);
    gate.listRuleTargetDays.mockResolvedValue([3]);
    vi.mocked(repo.findActiveBookingsByTravelDate).mockResolvedValue([{ bookingId: "b1", clientId: "c1" }] as never);
    const summary = await runDaysBeforeDepartureSweep(NOW);
    expect(fireAutoTriggerForClient).toHaveBeenCalledWith(expect.objectContaining({ clientId: "c1", bookingId: "b1", triggerDaysBefore: 3 }));
    expect(summary).toMatchObject({ templatesChecked: 0, sent: 1 });
  });

  it("does nothing with neither SMS rows nor rule days (no rules switched on = no change)", async () => {
    vi.mocked(repo.findAllActiveTemplatesByTrigger).mockResolvedValue([]);
    await runDaysBeforeDepartureSweep(NOW);
    expect(repo.findActiveBookingsByTravelDate).not.toHaveBeenCalled();
    expect(fireAutoTriggerForClient).not.toHaveBeenCalled();
  });

  it("records a rule-driven reminder as sent for its booking, and not for SMS-row-only days or failed sends", async () => {
    vi.mocked(repo.findAllActiveTemplatesByTrigger).mockResolvedValue([{ triggerDaysBefore: 7 }] as never);
    gate.listRuleTargetDays.mockResolvedValue([3]);
    vi.mocked(repo.findActiveBookingsByTravelDate).mockImplementation((async (d: string) =>
      d === "2026-11-05" ? [{ bookingId: "rule-b", clientId: "c1" }] : [{ bookingId: "legacy-b", clientId: "c2" }]) as never);
    await runDaysBeforeDepartureSweep(NOW);
    expect(gate.recordReminderSends).toHaveBeenCalledTimes(1);
    expect(gate.recordReminderSends).toHaveBeenCalledWith("rule-b", new Date("2026-11-02T00:00:00.000Z"));

    gate.recordReminderSends.mockClear();
    vi.mocked(fireAutoTriggerForClient).mockResolvedValue({ sent: 0, skipped: 1, failed: 0 });
    await runDaysBeforeDepartureSweep(NOW);
    expect(gate.recordReminderSends).not.toHaveBeenCalled();
  });
});
