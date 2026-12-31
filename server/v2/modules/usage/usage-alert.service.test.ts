import { describe, it, expect, vi, beforeEach } from "vitest";

const send = vi.fn();
vi.mock("../../../services/email-provider", () => ({ getEmailProvider: () => ({ name: "test", send }) }));
vi.mock("../../utils/public-url", () => ({ getPublicBaseUrl: () => "https://app.example.test" }));
vi.mock("../isell-settings/isell-settings.repository", () => ({ isellSettingsRepository: { listOwnerUserIds: vi.fn() } }));
vi.mock("../user/user.repository", () => ({ userRepository: { findById: vi.fn() } }));
vi.mock("./usage-report.service", () => ({
  usageReportService: { getCurrentUsage: vi.fn() },
  extraPence: (used: number, allowance: number, price: number) => Math.max(0, used - allowance) * price,
}));
vi.mock("./usage-event.repository", () => ({ usageEventRepository: { listOrgIds: vi.fn() } }));
vi.mock("./usage-alert-settings.repository", () => ({ usageAlertSettingsRepository: { findByOrgIds: vi.fn() } }));
vi.mock("./usage-alert.repository", () => ({ usageAlertRepository: { claim: vi.fn(), release: vi.fn() } }));

import { isellSettingsRepository } from "../isell-settings/isell-settings.repository";
import { userRepository } from "../user/user.repository";
import { usageReportService } from "./usage-report.service";
import { usageEventRepository } from "./usage-event.repository";
import { usageAlertSettingsRepository } from "./usage-alert-settings.repository";
import { usageAlertRepository } from "./usage-alert.repository";
import { buildUsageAlertEmail, crossedThresholds, usageAlertService } from "./usage-alert.service";

const mock = (fn: unknown) => vi.mocked(fn as (...args: unknown[]) => unknown);

// 20 December 2026, midday London.
const NOW = new Date("2026-12-20T12:00:00Z");

const figures = (used: number, allowance: number | null = 100, pricePence: number | null = 4) => {
  const none = { used: 0, allowance: null, pricePence: null };
  return { month: "2026-12", day: 20, daysInMonth: 31, metrics: { whatsapp: { used, allowance, pricePence }, sms: none, social: none, scrape: none } };
};

const claimOf = (kind: "warn80" | "over") => ({ orgId: "o1", metric: "whatsapp", periodStart: "2026-12-01", kind });
const subjects = () => send.mock.calls.map((c) => (c[0] as { subject: string }).subject);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mock(usageEventRepository.listOrgIds).mockResolvedValue(["o1"]);
  mock(usageAlertSettingsRepository.findByOrgIds).mockResolvedValue([]);
  mock(usageAlertRepository.claim).mockResolvedValue(true);
  mock(isellSettingsRepository.listOwnerUserIds).mockResolvedValue(["u1"]);
  mock(userRepository.findById).mockResolvedValue({ email: "owner@agency.test" });
  send.mockResolvedValue(undefined);
});

describe("crossedThresholds", () => {
  it("counts exactly 80% as reached and exactly the allowance as not over", () => {
    expect(crossedThresholds(79, 100)).toEqual({ warn80: false, over: false });
    expect(crossedThresholds(80, 100)).toEqual({ warn80: true, over: false });
    expect(crossedThresholds(100, 100)).toEqual({ warn80: true, over: false });
    expect(crossedThresholds(101, 100)).toEqual({ warn80: true, over: true });
    expect(crossedThresholds(4, 5)).toEqual({ warn80: true, over: false });
  });

  it("is never reached without an allowance", () => {
    expect(crossedThresholds(500, null)).toEqual({ warn80: false, over: false });
  });

  it("is over, with no 80% step, on any use of a zero allowance", () => {
    expect(crossedThresholds(0, 0)).toEqual({ warn80: false, over: false });
    expect(crossedThresholds(1, 0)).toEqual({ warn80: false, over: true });
  });
});

describe("usageAlertService.run", () => {
  const run = (used: number, allowance: number | null = 100) => {
    mock(usageReportService.getCurrentUsage).mockResolvedValue(figures(used, allowance));
    return usageAlertService.run(NOW);
  };

  it("sends nothing for a metric with no allowance (an unlimited agency)", async () => {
    await run(5000, null);
    expect(send).not.toHaveBeenCalled();
    expect(usageAlertRepository.claim).not.toHaveBeenCalled();
  });

  it("asks for orgs with usage in the current London month", async () => {
    await run(10);
    expect(usageEventRepository.listOrgIds).toHaveBeenCalledWith({ from: new Date("2026-12-01T00:00:00Z"), to: new Date("2027-01-01T00:00:00Z") });
  });

  it("sends the 80% email at exactly 80%, once it has claimed it", async () => {
    await expect(run(80)).resolves.toEqual({ orgsChecked: 1, sent: 1, failed: 0 });
    expect(usageAlertRepository.claim).toHaveBeenCalledTimes(1);
    expect(usageAlertRepository.claim).toHaveBeenCalledWith(claimOf("warn80"));
    expect(subjects()).toEqual(["You've used 80% of your WhatsApp messages this month"]);
    expect(send.mock.calls[0]![0]).toMatchObject({ to: "owner@agency.test" });
  });

  it("is still only the 80% email at exactly the allowance", async () => {
    await run(100);
    expect(usageAlertRepository.claim).toHaveBeenCalledTimes(1);
    expect(subjects()).toEqual(["You've used 80% of your WhatsApp messages this month"]);
  });

  it("sends only the over email when both are newly crossed, and claims warn80 too", async () => {
    await run(130);
    expect(mock(usageAlertRepository.claim).mock.calls.map((c) => c[0])).toEqual([claimOf("over"), claimOf("warn80")]);
    expect(subjects()).toEqual(["You've gone over your WhatsApp messages allowance"]);
  });

  it("sends nothing when the claim is already taken", async () => {
    mock(usageAlertRepository.claim).mockResolvedValue(false);
    await expect(run(130)).resolves.toMatchObject({ sent: 0, failed: 0 });
    expect(usageAlertRepository.claim).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    await run(90);
    expect(send).not.toHaveBeenCalled();
    expect(usageAlertRepository.release).not.toHaveBeenCalled();
  });

  it.each([
    ["both off", { emailAt80: false, emailWhenOver: false }, 130, []],
    ["80% off, under the allowance", { emailAt80: false, emailWhenOver: true }, 90, []],
    ["80% off, over", { emailAt80: false, emailWhenOver: true }, 130, ["You've gone over your WhatsApp messages allowance"]],
    ["over off, over", { emailAt80: true, emailWhenOver: false }, 130, ["You've used over 80% of your WhatsApp messages this month"]],
  ])("respects the switches (%s)", async (_name, settings, used, expected) => {
    mock(usageAlertSettingsRepository.findByOrgIds).mockResolvedValue([{ orgId: "o1", ...settings }]);
    await run(used);
    expect(subjects()).toEqual(expected);
  });

  it("sends nothing without an allowance, or with a zero one that is unused", async () => {
    await run(500, null);
    await run(0, 0);
    expect(usageAlertRepository.claim).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("sends the over email once a zero allowance is used", async () => {
    await run(2, 0);
    expect(subjects()).toEqual(["You've gone over your WhatsApp messages allowance"]);
    expect(mock(usageAlertRepository.claim).mock.calls.map((c) => c[0])).toEqual([claimOf("over"), claimOf("warn80")]);
  });

  it("sends nothing for a used zero allowance with the over switch off", async () => {
    mock(usageAlertSettingsRepository.findByOrgIds).mockResolvedValue([{ orgId: "o1", emailAt80: true, emailWhenOver: false }]);
    await run(2, 0);
    expect(send).not.toHaveBeenCalled();
  });

  it("logs and counts a failure when the claim cannot be given back", async () => {
    send.mockRejectedValue(new Error("provider down"));
    mock(usageAlertRepository.release).mockRejectedValue(new Error("db down"));
    await expect(run(130)).resolves.toEqual({ orgsChecked: 1, sent: 0, failed: 1 });
    expect(console.error).toHaveBeenCalledWith("[usage-alerts] org o1 failed:", expect.objectContaining({ message: "db down" }));
  });

  it("claims nothing when the agency has no owner to tell", async () => {
    mock(isellSettingsRepository.listOwnerUserIds).mockResolvedValue([]);
    await run(130);
    expect(usageAlertRepository.claim).not.toHaveBeenCalled();
  });

  it("gives both claims back when the send fails", async () => {
    send.mockRejectedValue(new Error("provider down"));
    await expect(run(130)).resolves.toMatchObject({ sent: 0, failed: 1 });
    expect(mock(usageAlertRepository.release).mock.calls.map((c) => c[0])).toEqual([claimOf("over"), claimOf("warn80")]);
  });

  it("keeps the claim when at least one owner got the email", async () => {
    mock(isellSettingsRepository.listOwnerUserIds).mockResolvedValue(["u1", "u2"]);
    mock(userRepository.findById).mockImplementation(async (id) => ({ email: `${String(id)}@agency.test` }));
    send.mockRejectedValueOnce(new Error("bad address"));
    await expect(run(90)).resolves.toMatchObject({ sent: 1, failed: 0 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(usageAlertRepository.release).not.toHaveBeenCalled();
  });

  it("carries on with the next agency when one fails", async () => {
    mock(usageEventRepository.listOrgIds).mockResolvedValue(["bad", "o1"]);
    mock(usageReportService.getCurrentUsage).mockImplementation(async (orgId) => {
      if (orgId === "bad") throw new Error("boom");
      return figures(90);
    });
    await expect(usageAlertService.run(NOW)).resolves.toEqual({ orgsChecked: 2, sent: 1, failed: 1 });
  });
});

describe("buildUsageAlertEmail", () => {
  const input = { metric: "sms" as const, daysLeft: 11, monthName: "December", url: "https://app.example.test/agency/usage" };

  it("says used, allowance, days left and that the extra is an estimate that is not billed", () => {
    const email = buildUsageAlertEmail({ ...input, kind: "over", figure: { used: 130, allowance: 100, pricePence: 5 } });
    expect(email.text).toContain("130 of 100 text messages");
    expect(email.text).toContain("11 days left in December.");
    expect(email.text).toContain("Estimated extra so far: £1.50 (30 over at 5p each). This is an estimate only, not billed.");
    expect(email.html).toContain('href="https://app.example.test/agency/usage"');
    expect(email.html).toContain("You&#39;ve gone over");
  });

  it("leaves the money out when no price is set", () => {
    const email = buildUsageAlertEmail({ ...input, daysLeft: 0, kind: "warn80", figure: { used: 80, allowance: 100, pricePence: null } });
    expect(email.text).not.toContain("estimate");
    expect(email.text).toContain("Today is the last day of December.");
    expect(email.text).toContain("Nothing is billed for this and nothing is stopped.");
  });
});
