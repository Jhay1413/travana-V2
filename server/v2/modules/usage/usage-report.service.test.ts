import { describe, it, expect, vi, beforeEach } from "vitest";

import { DEFAULT_MONTHLY_SMS_CREDIT_LIMIT } from "@shared/schema";

vi.mock("../plan/plan.service", () => ({ planService: { getOrgPlan: vi.fn(), list: vi.fn() } }));
vi.mock("../platform-admin/platform-admin-credits.repository", () => ({
  platformAdminCreditsRepository: { findOrgCreditConfig: vi.fn(), findUsageByOrg: vi.fn() },
}));
vi.mock("./usage.repository", () => ({ usageRepository: { getLimits: vi.fn(), getOrgHistory: vi.fn() } }));
vi.mock("./usage-event.repository", () => ({
  usageEventRepository: { earliestEventAt: vi.fn(), firstEventAt: vi.fn(), monthlyTotals: vi.fn(), dailyTotals: vi.fn(), typeTotals: vi.fn(), agentTotals: vi.fn() },
}));
vi.mock("./usage-alert-settings.repository", () => ({ usageAlertSettingsRepository: { find: vi.fn(), upsert: vi.fn() } }));

import { planService } from "../plan/plan.service";
import { platformAdminCreditsRepository as credits } from "../platform-admin/platform-admin-credits.repository";
import { usageRepository } from "./usage.repository";
import { usageEventRepository as events } from "./usage-event.repository";
import { usageAlertSettingsRepository as alerts } from "./usage-alert-settings.repository";
import { extraPence, projectUsage, resetGoLiveCache, usageReportService as service, usageStatus } from "./usage-report.service";
import { resolveAllowance } from "./usage-allowance.service";
import type { UsageMetric, UsageMonthView } from "@shared/usage/usage.contract";

const PLAN = {
  code: "agency",
  name: "Agency",
  priceCents: 10_000,
  sortOrder: 1,
  isActive: true,
  isPublic: true,
  allowances: { whatsappMonthly: 1000, smsMonthly: 500, socialMonthly: 60, scrapeMonthly: 1000 },
  extraPrices: { whatsappPence: 4, smsPence: 3, socialPence: 25, scrapePence: 2 },
};
const PRO = {
  ...PLAN,
  code: "pro",
  name: "Agency Pro",
  priceCents: 20_000,
  sortOrder: 2,
  allowances: { whatsappMonthly: 3000, smsMonthly: 1500, socialMonthly: 200, scrapeMonthly: 3000 },
};

const mock = (fn: unknown) => vi.mocked(fn as (...args: unknown[]) => unknown);

// 15 December 2026, midday London.
const NOW = new Date("2026-12-15T12:00:00Z");

const whatsappDay = (date: string, count: number) => ({ date, metric: "whatsapp" as UsageMetric, count });
const metricOf = (view: UsageMonthView, metric: UsageMetric) => view.metrics.find((m) => m.metric === metric)!;

beforeEach(() => {
  vi.resetAllMocks();
  resetGoLiveCache();
  mock(events.earliestEventAt).mockResolvedValue(new Date("2026-06-10T09:00:00Z"));
  mock(planService.getOrgPlan).mockResolvedValue(PLAN);
  mock(planService.list).mockResolvedValue([PLAN, PRO]);
  mock(usageRepository.getLimits).mockResolvedValue(null);
  mock(usageRepository.getOrgHistory).mockResolvedValue({ ai: [], sendseven: [] });
  mock(credits.findOrgCreditConfig).mockResolvedValue({ monthlySmsCreditLimit: null });
  mock(credits.findUsageByOrg).mockResolvedValue([]);
  mock(events.firstEventAt).mockResolvedValue(new Date("2026-06-10T09:00:00Z"));
  mock(events.monthlyTotals).mockResolvedValue([]);
  mock(events.dailyTotals).mockResolvedValue([]);
  mock(events.typeTotals).mockResolvedValue([]);
  mock(events.agentTotals).mockResolvedValue([]);
});

describe("pure rules", () => {
  it("projects at the pace so far, rounded", () => {
    expect(projectUsage(100, 15, 31)).toBe(207);
    expect(projectUsage(0, 1, 30)).toBe(0);
    expect(projectUsage(42, 31, 31)).toBe(42);
  });

  it("is over only past the allowance, will_go_over only on the projection", () => {
    expect(usageStatus(100, 100, null)).toBe("on_track");
    expect(usageStatus(101, 100, null)).toBe("over");
    expect(usageStatus(100, 100, 100)).toBe("on_track");
    expect(usageStatus(100, 100, 207)).toBe("will_go_over");
    expect(usageStatus(5000, null, 9000)).toBe("on_track");
    expect(usageStatus(null, 100, null)).toBe("on_track");
  });

  it("prices whole units over in whole pence, null without a figure, allowance or price", () => {
    expect(extraPence(1007, 1000, 4)).toBe(28);
    expect(extraPence(1000, 1000, 4)).toBe(0);
    expect(extraPence(3, 1000, 4)).toBe(0);
    expect(extraPence(1007, 1000, 0)).toBe(0);
    expect(extraPence(1007, 1000, null)).toBeNull();
    expect(extraPence(1007, null, 4)).toBeNull();
    expect(extraPence(null, 1000, 4)).toBeNull();
  });

  it("takes the agency's own figure before the plan's", () => {
    const agency = { whatsappLimit: 2000, smsLimit: 200, smsGranted: 50 };
    expect(resolveAllowance("whatsapp", agency, PLAN.allowances)).toEqual({ allowance: 2000, source: "agency" });
    expect(resolveAllowance("sms", agency, PLAN.allowances)).toEqual({ allowance: 250, source: "agency" });
    expect(resolveAllowance("social", agency, PLAN.allowances)).toEqual({ allowance: 60, source: "plan" });
    const none = { whatsappLimit: null, smsLimit: null, smsGranted: 0 };
    expect(resolveAllowance("whatsapp", none, PLAN.allowances)).toEqual({ allowance: 1000, source: "plan" });
    expect(resolveAllowance("sms", none, PLAN.allowances)).toEqual({ allowance: 500, source: "plan" });
    expect(resolveAllowance("scrape", none, {})).toEqual({ allowance: null, source: null });
    expect(resolveAllowance("whatsapp", { ...none, whatsappLimit: 0 }, PLAN.allowances)).toEqual({ allowance: 0, source: "agency" });
  });
});

describe("text allowance: override, plan, default", () => {
  const sms = (smsLimit: number | null, smsGranted = 0) => ({ whatsappLimit: null, smsLimit, smsGranted });

  it("follows the plan with no override, plus granted credits", () => {
    expect(resolveAllowance("sms", sms(null), PLAN.allowances)).toEqual({ allowance: 500, source: "plan" });
    expect(resolveAllowance("sms", sms(null, 40), PLAN.allowances)).toEqual({ allowance: 540, source: "plan" });
  });

  it("lets any override win, the old default of 100 and zero included, plus granted credits", () => {
    expect(resolveAllowance("sms", sms(DEFAULT_MONTHLY_SMS_CREDIT_LIMIT), PLAN.allowances)).toEqual({ allowance: 100, source: "agency" });
    expect(resolveAllowance("sms", sms(50), PLAN.allowances)).toEqual({ allowance: 50, source: "agency" });
    expect(resolveAllowance("sms", sms(0, 10), PLAN.allowances)).toEqual({ allowance: 10, source: "agency" });
  });

  it("falls back to the default when neither sets one, and never calls it the agency's own", () => {
    expect(resolveAllowance("sms", sms(null, 25), {})).toEqual({ allowance: DEFAULT_MONTHLY_SMS_CREDIT_LIMIT + 25, source: "plan" });
    expect(resolveAllowance("whatsapp", sms(null), {})).toEqual({ allowance: null, source: null });
  });
});

describe("source labels on the page", () => {
  it("marks only real overrides as the agency's own", async () => {
    mock(usageRepository.getLimits).mockResolvedValue({ monthlySendsevenMsgLimit: 600 });
    const view = await service.getMonth("org-1", undefined, NOW);
    expect(metricOf(view, "whatsapp")).toMatchObject({ allowance: 600, allowanceSource: "agency" });
    expect(metricOf(view, "sms")).toMatchObject({ allowance: 500, allowanceSource: "plan" });
    expect(metricOf(view, "social")).toMatchObject({ allowanceSource: "plan" });
  });
});

describe("go-live month", () => {
  const legacy = () => {
    mock(usageRepository.getOrgHistory).mockResolvedValue({ ai: [], sendseven: [{ periodStart: "2026-12-01", sentCount: 70 }, { periodStart: "2026-11-01", sentCount: 1100 }] });
  };

  it("is platform-wide: an agency with no events after it shows 0, not the older all-channel counter", async () => {
    legacy();
    mock(events.earliestEventAt).mockResolvedValue(new Date("2026-12-02T09:00:00Z"));
    mock(events.firstEventAt).mockResolvedValue(null);

    const now = await service.getMonth("org-1", undefined, NOW);
    expect(metricOf(now, "whatsapp").used).toBe(0);
    expect(now.breakdownFrom).toBeNull();

    const before = await service.getMonth("org-1", "2026-11", NOW);
    expect(metricOf(before, "whatsapp").used).toBe(1100);
  });

  it("uses the older counters for every month while nobody has any events", async () => {
    legacy();
    mock(events.earliestEventAt).mockResolvedValue(null);
    mock(events.firstEventAt).mockResolvedValue(null);
    const view = await service.getMonth("org-1", undefined, NOW);
    expect(metricOf(view, "whatsapp")).toMatchObject({ used: 70, daily: [] });
    expect(metricOf(view, "social").used).toBe(0);
  });

  it("is remembered for a few minutes once it is a past month", async () => {
    await service.getMonth("org-1", undefined, NOW);
    await service.getMonth("org-2", undefined, NOW);
    expect(events.earliestEventAt).toHaveBeenCalledTimes(1);
  });

  it("is asked again while nothing has been recorded", async () => {
    mock(events.earliestEventAt).mockResolvedValue(null);
    await service.getMonth("org-1", undefined, NOW);
    await service.getMonth("org-1", undefined, NOW);
    expect(events.earliestEventAt).toHaveBeenCalledTimes(2);
  });
});

describe("getMonth", () => {
  it("builds the cards, days and breakdowns for the current month", async () => {
    mock(usageRepository.getLimits).mockResolvedValue({ monthlySendsevenMsgLimit: 600 });
    mock(credits.findUsageByOrg).mockResolvedValue([{ periodStart: "2026-12-01", creditsUsed: 9, creditsGranted: 40 }]);
    mock(events.dailyTotals).mockResolvedValue([whatsappDay("2026-12-01", 200), whatsappDay("2026-12-15", 200)]);
    mock(events.typeTotals).mockResolvedValue([
      { metric: "whatsapp", type: "quote_link", count: 100 },
      { metric: "whatsapp", type: "inbox_reply", count: 300 },
      { metric: "scrape", type: "TUI", count: 2 },
    ]);
    mock(events.agentTotals).mockResolvedValue([
      { metric: "whatsapp", userId: null, userName: null, source: "auto", count: 30 },
      { metric: "whatsapp", userId: null, userName: null, source: "manual", count: 20 },
      { metric: "whatsapp", userId: null, userName: null, source: "ai", count: 100 },
      { metric: "whatsapp", userId: "u1", userName: "Tina Hay", source: "manual", count: 200 },
      { metric: "whatsapp", userId: "u1", userName: "Tina Hay", source: "auto", count: 50 },
    ]);

    const view = await service.getMonth("org-1", undefined, NOW);

    expect(view).toMatchObject({ month: "2026-12", isCurrentMonth: true, todayDay: 15, daysInMonth: 31, planName: "Agency", breakdownFrom: "2026-06-10" });
    const wa = metricOf(view, "whatsapp");
    expect(wa).toMatchObject({
      used: 400, allowance: 600, allowanceSource: "agency", pricePence: 4, projection: 827,
      extraSoFarPence: 0, projectedExtraPence: 908, status: "will_go_over",
    });
    expect(wa.daily).toHaveLength(31);
    expect(wa.daily[0]).toEqual({ date: "2026-12-01", day: 1, count: 200, total: 200 });
    expect(wa.daily[30]).toEqual({ date: "2026-12-31", day: 31, count: 0, total: 400 });
    expect(wa.byType).toEqual([
      { type: "inbox_reply", label: "Two-way chats with clients", count: 300 },
      { type: "quote_link", label: "Quote links", count: 100 },
    ]);
    expect(wa.byAgent).toEqual([
      { userId: "u1", name: "Tina Hay", count: 250 },
      { userId: null, name: "AI assistant", count: 100 },
      { userId: null, name: "Automatic", count: 50 },
    ]);
    expect(metricOf(view, "sms")).toMatchObject({ used: 0, allowance: 540, allowanceSource: "plan" });
    expect(metricOf(view, "scrape").byType).toEqual([{ type: "TUI", label: "TUI", count: 2 }]);
  });

  it("has no projection for a past month and marks it over", async () => {
    mock(events.dailyTotals).mockResolvedValue([whatsappDay("2026-11-30", 1010)]);
    const view = await service.getMonth("org-1", "2026-11", NOW);
    expect(view).toMatchObject({ isCurrentMonth: false, todayDay: 30, daysInMonth: 30 });
    expect(metricOf(view, "whatsapp")).toMatchObject({ projection: null, projectedExtraPence: null, extraSoFarPence: 40, status: "over" });
  });

  it.each(["2027-01", "2026-05"])("refuses %s", async (month) => {
    await expect(service.getMonth("org-1", month, NOW)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("allows six months back", async () => {
    await expect(service.getMonth("org-1", "2026-06", NOW)).resolves.toMatchObject({ month: "2026-06" });
  });

  it("asks for the London month across the spring clock change", async () => {
    await service.getMonth("org-1", "2027-03", new Date("2027-03-20T12:00:00Z"));
    expect(events.dailyTotals).toHaveBeenCalledWith("org-1", {
      from: new Date("2027-03-01T00:00:00Z"),
      to: new Date("2027-03-31T23:00:00Z"),
    });
  });

  it("asks for the London month across the autumn clock change", async () => {
    await service.getMonth("org-1", "2026-10", NOW);
    expect(events.dailyTotals).toHaveBeenCalledWith("org-1", {
      from: new Date("2026-09-30T23:00:00Z"),
      to: new Date("2026-11-01T00:00:00Z"),
    });
  });

  it("is still the same month at 23:30 UK on its last day, and the next one once London is past midnight", async () => {
    await expect(service.getMonth("org-1", undefined, new Date("2026-12-31T23:30:00Z"))).resolves.toMatchObject({ month: "2026-12", todayDay: 31 });
    await expect(service.getMonth("org-1", undefined, new Date("2026-08-31T22:30:00Z"))).resolves.toMatchObject({ month: "2026-08", todayDay: 31 });
    await expect(service.getMonth("org-1", undefined, new Date("2026-08-31T23:30:00Z"))).resolves.toMatchObject({ month: "2026-09", todayDay: 1 });
  });

  it("uses the older counters before tracking began, with social and scrapes unknown", async () => {
    mock(events.earliestEventAt).mockResolvedValue(new Date("2026-12-02T09:00:00Z"));
    mock(events.firstEventAt).mockResolvedValue(new Date("2026-12-02T09:00:00Z"));
    mock(usageRepository.getOrgHistory).mockResolvedValue({ ai: [], sendseven: [{ periodStart: "2026-11-01", sentCount: 1100 }] });
    mock(credits.findUsageByOrg).mockResolvedValue([{ periodStart: "2026-11-01", creditsUsed: 80, creditsGranted: 0 }]);

    const view = await service.getMonth("org-1", "2026-11", NOW);

    expect(metricOf(view, "whatsapp")).toMatchObject({ used: 1100, status: "over", daily: [], byType: [], byAgent: [] });
    expect(metricOf(view, "sms").used).toBe(80);
    expect(metricOf(view, "social")).toMatchObject({ used: null, extraSoFarPence: null, status: "on_track" });
    expect(metricOf(view, "scrape").used).toBeNull();
    expect(events.dailyTotals).not.toHaveBeenCalled();
  });

  it("shows zero social posts and scrapes this month when nothing has been recorded yet", async () => {
    mock(events.earliestEventAt).mockResolvedValue(null);
    mock(events.firstEventAt).mockResolvedValue(null);
    const view = await service.getMonth("org-1", undefined, NOW);
    expect(view.breakdownFrom).toBeNull();
    expect(metricOf(view, "social").used).toBe(0);
  });

  it("fails closed without an org", async () => {
    await expect(service.getMonth("", undefined, NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(planService.getOrgPlan).not.toHaveBeenCalled();
  });
});

describe("getMonths", () => {
  it("lists the months before this one, newest first, with that month's granted texts", async () => {
    mock(credits.findOrgCreditConfig).mockResolvedValue({ monthlySmsCreditLimit: 120 });
    mock(events.earliestEventAt).mockResolvedValue(new Date("2026-11-01T09:00:00Z"));
    mock(events.firstEventAt).mockResolvedValue(new Date("2026-11-01T09:00:00Z"));
    mock(events.monthlyTotals).mockResolvedValue([
      { month: "2026-11", metric: "whatsapp", count: 1005 },
      { month: "2026-11", metric: "social", count: 62 },
    ]);
    mock(usageRepository.getOrgHistory).mockResolvedValue({ ai: [], sendseven: [{ periodStart: "2026-10-01", sentCount: 900 }] });
    mock(credits.findUsageByOrg).mockResolvedValue([{ periodStart: "2026-10-01", creditsUsed: 130, creditsGranted: 20 }]);

    const { months } = await service.getMonths("org-1", 2, NOW);

    expect(months.map((m) => m.month)).toEqual(["2026-11", "2026-10"]);
    expect(months[0]!.metrics.whatsapp).toEqual({ used: 1005, allowance: 1000, over: true });
    expect(months[0]!.extraPence).toBe(5 * 4 + 2 * 25);
    expect(months[1]!.metrics.sms).toEqual({ used: 130, allowance: 140, over: false });
    expect(months[1]!.metrics.social).toEqual({ used: null, allowance: 60, over: false });
    expect(months[1]!.extraPence).toBe(0);
  });
});

describe("getCurrentUsage", () => {
  it("gives this London month's used, allowance and price per metric", async () => {
    mock(usageRepository.getLimits).mockResolvedValue({ monthlySendsevenMsgLimit: 600 });
    mock(events.monthlyTotals).mockResolvedValue([{ month: "2026-12", metric: "whatsapp", count: 400 }]);
    const usage = await service.getCurrentUsage("org-1", NOW);
    expect(usage).toMatchObject({ month: "2026-12", day: 15, daysInMonth: 31 });
    expect(usage.metrics.whatsapp).toEqual({ used: 400, allowance: 600, pricePence: 4 });
    expect(usage.metrics.sms).toEqual({ used: 0, allowance: 500, pricePence: 3 });
  });

  it("uses the older counters when nothing has been recorded", async () => {
    mock(events.earliestEventAt).mockResolvedValue(null);
    mock(events.firstEventAt).mockResolvedValue(null);
    mock(usageRepository.getOrgHistory).mockResolvedValue({ ai: [], sendseven: [{ periodStart: "2026-12-01", sentCount: 7 }] });
    mock(credits.findUsageByOrg).mockResolvedValue([{ periodStart: "2026-12-01", creditsUsed: 3, creditsGranted: 10 }]);
    const usage = await service.getCurrentUsage("org-1", NOW);
    expect(usage.metrics.whatsapp.used).toBe(7);
    expect(usage.metrics.sms).toMatchObject({ used: 3, allowance: 510 });
    expect(usage.metrics.social.used).toBe(0);
  });
});

describe("getPlanFit", () => {
  const thisMonth = (count: number) => mock(events.monthlyTotals).mockResolvedValue([{ month: "2026-12", metric: "whatsapp", count }]);

  it("stays when the bigger plan costs more than the extras", async () => {
    thisMonth(1500);
    const fit = await service.getPlanFit("org-1", NOW);
    // 1500 in 15 days = 3100 by month end: 2100 over at 4p, and still 100 over on Pro.
    expect(fit.extraThisMonthAtPacePence).toBe(8400);
    expect(fit.nextPlan).toEqual({ code: "pro", name: "Agency Pro", monthlyPricePence: 20_000, extraAtPacePence: 400 });
    expect(fit.verdict).toEqual({ kind: "stay", text: "Agency Pro costs £100.00 more a month, so staying on Agency is estimated to cost less." });
  });

  it("keeps the agency's override on the bigger plan, as everywhere else", async () => {
    thisMonth(1500);
    mock(usageRepository.getLimits).mockResolvedValue({ monthlySendsevenMsgLimit: 600 });
    const fit = await service.getPlanFit("org-1", NOW);
    // 3100 at pace against the agency's 600 on either plan.
    expect(fit.extraThisMonthAtPacePence).toBe(2500 * 4);
    expect(fit.nextPlan?.extraAtPacePence).toBe(2500 * 4);
    expect(fit.verdict.kind).toBe("stay");
  });

  it("gives an agency with no text override the bigger plan's own text figure", async () => {
    mock(events.monthlyTotals).mockResolvedValue([{ month: "2026-12", metric: "sms", count: 600 }]);
    const fit = await service.getPlanFit("org-1", NOW);
    // 1240 at pace: 740 over Agency's 500, none over Pro's 1500.
    expect(fit.extraThisMonthAtPacePence).toBe(740 * 3);
    expect(fit.nextPlan?.extraAtPacePence).toBe(0);
  });

  it("suggests upgrading when the extras cost more", async () => {
    thisMonth(2400);
    mock(planService.list).mockResolvedValue([PLAN, { ...PRO, priceCents: 15_000 }]);
    const fit = await service.getPlanFit("org-1", NOW);
    expect(fit.extraThisMonthAtPacePence).toBe(15_840);
    expect(fit.verdict.kind).toBe("consider_upgrade");
  });

  it("averages the last six months' extras", async () => {
    mock(events.monthlyTotals).mockResolvedValue([{ month: "2026-11", metric: "whatsapp", count: 1150 }]);
    await expect(service.getPlanFit("org-1", NOW)).resolves.toMatchObject({ averageExtraLast6Pence: 100 });
  });

  it("averages only over the past months that have figures", async () => {
    mock(events.earliestEventAt).mockResolvedValue(new Date("2026-11-03T09:00:00Z"));
    mock(events.firstEventAt).mockResolvedValue(new Date("2026-11-03T09:00:00Z"));
    mock(events.monthlyTotals).mockResolvedValue([{ month: "2026-11", metric: "whatsapp", count: 1150 }]);
    // November from events, September from the older counter; the other four months have nothing.
    mock(usageRepository.getOrgHistory).mockResolvedValue({ ai: [], sendseven: [{ periodStart: "2026-09-01", sentCount: 1050 }] });
    await expect(service.getPlanFit("org-1", NOW)).resolves.toMatchObject({ averageExtraLast6Pence: (600 + 200) / 2 });
  });

  it("averages to 0 when no past month has figures", async () => {
    mock(events.earliestEventAt).mockResolvedValue(null);
    mock(events.firstEventAt).mockResolvedValue(null);
    await expect(service.getPlanFit("org-1", NOW)).resolves.toMatchObject({ averageExtraLast6Pence: 0 });
  });

  it("picks the cheapest active public plan above the current price", async () => {
    mock(planService.list).mockResolvedValue([
      { ...PRO, code: "huge", priceCents: 50_000 },
      { ...PRO, code: "hidden", priceCents: 11_000, isPublic: false },
      { ...PRO, code: "old", priceCents: 12_000, isActive: false },
      { ...PRO, code: "same", priceCents: 10_000 },
      PRO,
    ]);
    await expect(service.getPlanFit("org-1", NOW)).resolves.toMatchObject({ nextPlan: { code: "pro" } });
  });

  it("says when this is already the top plan", async () => {
    mock(planService.list).mockResolvedValue([PLAN]);
    const fit = await service.getPlanFit("org-1", NOW);
    expect(fit.nextPlan).toBeNull();
    expect(fit.verdict.kind).toBe("top_plan");
  });
});

describe("alert settings", () => {
  it("defaults to both on", async () => {
    mock(alerts.find).mockResolvedValue(null);
    await expect(service.getAlertSettings("org-1")).resolves.toEqual({ emailAt80: true, emailWhenOver: true, viewOnly: false });
    await expect(service.getAlertSettings("org-1", true)).resolves.toMatchObject({ viewOnly: true });
  });

  it("saves with who changed them", async () => {
    mock(alerts.upsert).mockResolvedValue({ emailAt80: false, emailWhenOver: true });
    await expect(service.saveAlertSettings("org-1", { emailAt80: false, emailWhenOver: true }, "u1")).resolves.toEqual({ emailAt80: false, emailWhenOver: true });
    expect(alerts.upsert).toHaveBeenCalledWith("org-1", { emailAt80: false, emailWhenOver: true }, "u1");
  });

  it("fails closed without an org", async () => {
    await expect(service.getAlertSettings("")).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.saveAlertSettings("", { emailAt80: true, emailWhenOver: true }, "u1")).rejects.toMatchObject({ statusCode: 403 });
    expect(alerts.upsert).not.toHaveBeenCalled();
  });
});

describe("an unlimited agency", () => {
  beforeEach(() => {
    mock(usageRepository.getLimits).mockResolvedValue({ whatsappUnlimited: true, smsUnlimited: true, monthlySendsevenMsgLimit: 5 });
    mock(events.monthlyTotals).mockResolvedValue([{ month: "2026-12", metric: "whatsapp", count: 5000 }]);
    mock(events.dailyTotals).mockResolvedValue([whatsappDay("2026-12-01", 5000)]);
  });

  it("still counts usage but shows no WhatsApp or text allowance, extra or over status", async () => {
    const view = await service.getMonth("org-1", undefined, NOW);
    expect(metricOf(view, "whatsapp")).toMatchObject({ used: 5000, allowance: null, allowanceSource: "unlimited", status: "on_track", extraSoFarPence: null });
    expect(metricOf(view, "sms")).toMatchObject({ allowance: null, allowanceSource: "unlimited" });
    expect(metricOf(view, "social").allowance).toBe(60);
  });

  it("gives the alert emails no allowance to cross", async () => {
    const usage = await service.getCurrentUsage("org-1", NOW);
    expect(usage.metrics.whatsapp).toMatchObject({ used: 5000, allowance: null });
    expect(usage.metrics.sms.allowance).toBeNull();
  });
});
