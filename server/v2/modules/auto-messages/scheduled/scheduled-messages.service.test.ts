import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AutoMessageRule } from "@shared/schema";

vi.mock("./scheduled-messages.repository", () => ({
  scheduledMessagesRepository: {
    listEnabledRules: vi.fn(),
    hasLedgerRow: vi.fn(),
    insertLedgerRow: vi.fn(),
    findQuoteFollowUpCandidates: vi.fn(),
    findWelcomeHomeCandidates: vi.fn(),
    findBirthdayCandidates: vi.fn(),
  },
}));
vi.mock("./scheduled-messages-readiness.service", () => ({ resolveSendPlan: vi.fn(), checkDetailsReady: vi.fn() }));
vi.mock("../auto-messages.repository", () => ({
  isUndefinedTable: (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "42P01",
}));
vi.mock("../../customer-messaging/customer-messaging-whatsapp.service", () => ({ sendScheduledWhatsapp: vi.fn() }));
vi.mock("../../customer-messaging/customer-messaging.repository", () => ({
  customerMessagingRepository: { hasHomeworkerOwner: vi.fn(), finalizeLog: vi.fn() },
}));
vi.mock("../../customer-messaging/customer-messaging.service", () => ({ customerMessagingService: { recordOutcome: vi.fn() } }));
vi.mock("../../sms/sms.service", () => ({
  buildPortalLink: () => "https://p/portal/login",
  buildPublicQuoteUrl: (t: string) => `https://p/view-quote/${t}`,
}));

import { scheduledMessagesRepository as repo } from "./scheduled-messages.repository";
import { resolveSendPlan } from "./scheduled-messages-readiness.service";
import { sendScheduledWhatsapp } from "../../customer-messaging/customer-messaging-whatsapp.service";
import { customerMessagingRepository } from "../../customer-messaging/customer-messaging.repository";
import { customerMessagingService } from "../../customer-messaging/customer-messaging.service";
import { effectiveDays, periodKeyFor, runScheduledSweep, upcomingFor } from "./scheduled-messages.service";
import type { BirthdayCandidate, BookingCandidate, QuoteCandidate } from "./scheduled-messages.types";

// 09:00 UK on 2026-03-30 (BST, the day after the spring clock change).
const NOW = new Date("2026-03-30T08:00:00Z");

const rule = (purpose: string, over: Partial<AutoMessageRule> = {}): AutoMessageRule =>
  ({ id: `r-${purpose}`, orgId: "org-a", purpose, enabled: true, daysOffset: null, sendAs: "shop", smsBody: null, templateName: "tpl", templateChannelId: "ch1", templateLanguage: "en", updatedBy: null, createdAt: new Date(), updatedAt: new Date(), ...over }) as AutoMessageRule;

const plan = { templateName: "tpl", language: "en", channelId: "ch1", variables: { "1": { source: "client_first_name" as const } } };

const base = { orgId: "org-a", clientId: "c1", firstName: "Ann", surename: "Lee", clientStatus: "active" };
const quote = (over: Partial<QuoteCandidate> = {}): QuoteCandidate => ({ kind: "quote", ...base, quoteId: "q1", transactionId: "t1", destination: "Rome", travelDate: "2026-09-01", token: "tok1", sentAt: new Date("2026-03-28T10:00:00Z"), linkValidUntil: null, ownerUserId: "u1", ownerBranchId: "b1", ...over });
const bookingC = (over: Partial<BookingCandidate> = {}): BookingCandidate => ({ kind: "booking", ...base, bookingId: "b1", transactionId: "t1", destination: "Rome", travelDate: "2026-03-23", nights: 7, haysRef: "HAY-1", supplierRef: "S-1", ownerUserId: "u1", ownerBranchId: null, ...over });
const birthdayC = (over: Partial<BirthdayCandidate> = {}): BirthdayCandidate => ({ kind: "client", ...base, dob: "1980-03-30", ...over });

const sentOutcome = { status: "sent" as const, templateName: "tpl", providerMessageId: "m1", reservationId: "res1" };

function rules(map: Record<string, AutoMessageRule[]>) {
  vi.mocked(repo.listEnabledRules).mockImplementation(async (p) => map[p] ?? []);
}

beforeEach(() => {
  vi.resetAllMocks();
  rules({ quote_follow_up: [rule("quote_follow_up", { daysOffset: 2 })] });
  vi.mocked(resolveSendPlan).mockResolvedValue({ ok: true, plan });
  vi.mocked(repo.findQuoteFollowUpCandidates).mockResolvedValue([quote()]);
  vi.mocked(repo.findWelcomeHomeCandidates).mockResolvedValue([]);
  vi.mocked(repo.findBirthdayCandidates).mockResolvedValue([]);
  vi.mocked(repo.hasLedgerRow).mockResolvedValue(false);
  vi.mocked(repo.insertLedgerRow).mockResolvedValue(undefined);
  vi.mocked(customerMessagingRepository.hasHomeworkerOwner).mockResolvedValue(false);
  vi.mocked(sendScheduledWhatsapp).mockResolvedValue(sentOutcome);
});

const nothingSent = () => expect(sendScheduledWhatsapp).not.toHaveBeenCalled();

describe("no env gate", () => {
  it("always runs, with no environment variable needed", async () => {
    const s = await runScheduledSweep(NOW);
    expect(s).toMatchObject({ sent: 1 });
    expect(repo.listEnabledRules).toHaveBeenCalled();
  });
});

describe("gate: the agency's rule", () => {
  it("no enabled rule means nothing is selected or sent", async () => {
    rules({});
    const s = await runScheduledSweep(NOW);
    expect(s.rulesChecked).toBe(0);
    expect(repo.findQuoteFollowUpCandidates).not.toHaveBeenCalled();
    nothingSent();
  });

  it("an unreadable rules table sends nothing", async () => {
    vi.mocked(repo.listEnabledRules).mockRejectedValue(new Error("db down"));
    const s = await runScheduledSweep(NOW);
    expect(s.sent).toBe(0);
    nothingSent();
  });

  it("a saved number of days outside the page's range sends nothing", async () => {
    rules({ quote_follow_up: [rule("quote_follow_up", { daysOffset: 99 })] });
    await runScheduledSweep(NOW);
    expect(repo.findQuoteFollowUpCandidates).not.toHaveBeenCalled();
    nothingSent();
  });
});

describe("gate: an approved template on a connected number", () => {
  it.each(["pick_template", "template_not_approved", "template_missing", "not_connected", "needs_reconnect", "mapping_mismatch"] as const)("%s: no selection, no send", async (reason) => {
    vi.mocked(resolveSendPlan).mockResolvedValue({ ok: false, reason });
    const s = await runScheduledSweep(NOW);
    expect(s).toMatchObject({ rulesBlocked: 1, sent: 0, candidates: 0 });
    expect(repo.findQuoteFollowUpCandidates).not.toHaveBeenCalled();
    nothingSent();
  });
});

describe("gate: the dedupe ledger", () => {
  it("a subject already in the ledger is not sent again", async () => {
    vi.mocked(repo.hasLedgerRow).mockResolvedValue(true);
    const s = await runScheduledSweep(NOW);
    expect(s).toMatchObject({ sent: 0, skipped: 1 });
    nothingSent();
  });

  it("an unreadable ledger sends nothing", async () => {
    vi.mocked(repo.hasLedgerRow).mockRejectedValue(Object.assign(new Error("relation does not exist"), { code: "42P01" }));
    const s = await runScheduledSweep(NOW);
    expect(s).toMatchObject({ sent: 0, failed: 1 });
    nothingSent();
  });

  it("a successful send writes the ledger row (quote: once)", async () => {
    await runScheduledSweep(NOW);
    expect(repo.insertLedgerRow).toHaveBeenCalledWith({ orgId: "org-a", purpose: "quote_follow_up", subjectType: "quote", subjectId: "q1", periodKey: "once" });
  });

  it("a booking is ledgered as booking/once, a birthday as client/<year>", async () => {
    rules({ welcome_home: [rule("welcome_home", { daysOffset: 1 })], birthday: [rule("birthday")] });
    vi.mocked(repo.findQuoteFollowUpCandidates).mockResolvedValue([]);
    vi.mocked(repo.findWelcomeHomeCandidates).mockResolvedValue([bookingC()]);
    vi.mocked(repo.findBirthdayCandidates).mockResolvedValue([birthdayC()]);
    await runScheduledSweep(NOW);
    expect(repo.insertLedgerRow).toHaveBeenCalledWith({ orgId: "org-a", purpose: "welcome_home", subjectType: "booking", subjectId: "b1", periodKey: "once" });
    expect(repo.insertLedgerRow).toHaveBeenCalledWith({ orgId: "org-a", purpose: "birthday", subjectType: "client", subjectId: "c1", periodKey: "2026" });
  });

  it("a skipped or failed send writes no ledger row", async () => {
    vi.mocked(sendScheduledWhatsapp).mockResolvedValue({ status: "skipped", reason: "opted_out" });
    await runScheduledSweep(NOW);
    vi.mocked(sendScheduledWhatsapp).mockResolvedValue({ status: "skipped", reason: "send_failed", reservationId: "r" });
    const s = await runScheduledSweep(NOW);
    expect(s.failed).toBe(1);
    expect(repo.insertLedgerRow).not.toHaveBeenCalled();
  });

  it("a second run the same day sends nothing more (the ledger now has the row)", async () => {
    const ledger = new Set<string>();
    vi.mocked(repo.hasLedgerRow).mockImplementation(async (i) => ledger.has(`${i.purpose}:${i.subjectId}:${i.periodKey}`));
    vi.mocked(repo.insertLedgerRow).mockImplementation(async (i) => void ledger.add(`${i.purpose}:${i.subjectId}:${i.periodKey}`));
    expect((await runScheduledSweep(NOW)).sent).toBe(1);
    expect((await runScheduledSweep(NOW)).sent).toBe(0);
    expect(sendScheduledWhatsapp).toHaveBeenCalledTimes(1);
  });

  it("a ledger write that fails after a send is still counted as sent and does not throw", async () => {
    vi.mocked(repo.insertLedgerRow).mockRejectedValue(new Error("db"));
    expect((await runScheduledSweep(NOW)).sent).toBe(1);
  });
});

describe("gate: people who must not be messaged", () => {
  it("a merged client is never messaged", async () => {
    vi.mocked(repo.findQuoteFollowUpCandidates).mockResolvedValue([quote({ clientStatus: "merged" })]);
    const s = await runScheduledSweep(NOW);
    expect(s.skipped).toBe(1);
    nothingSent();
  });

  it("a quote on a deal handled by a homeworker is not followed up", async () => {
    vi.mocked(customerMessagingRepository.hasHomeworkerOwner).mockResolvedValue(true);
    const s = await runScheduledSweep(NOW);
    expect(s.skipped).toBe(1);
    expect(customerMessagingRepository.hasHomeworkerOwner).toHaveBeenCalledWith({ orgId: "org-a", branchIds: ["b1"], userIds: ["u1"] });
    nothingSent();
  });

  it("opted out / no phone / suspended / homeworker client / deleted client: skipped by the send path, no ledger row", async () => {
    for (const reason of ["opted_out", "no_phone", "org_suspended", "homeworker", "client_not_found", "switched_off", "not_connected", "duplicate"] as const) {
      vi.mocked(sendScheduledWhatsapp).mockResolvedValue({ status: "skipped", reason });
      const s = await runScheduledSweep(NOW);
      expect(s).toMatchObject({ sent: 0, skipped: 1 });
    }
    expect(repo.insertLedgerRow).not.toHaveBeenCalled();
  });
});

describe("org isolation", () => {
  it("each agency's rule selects only its own people and sends with its own template", async () => {
    const planB = { ...plan, templateName: "b_tpl", channelId: "chB" };
    rules({ quote_follow_up: [rule("quote_follow_up", { orgId: "org-a", daysOffset: 2 }), rule("quote_follow_up", { id: "rb", orgId: "org-b", daysOffset: 3 })] });
    vi.mocked(resolveSendPlan).mockImplementation(async (_k, r) => ({ ok: true, plan: r.orgId === "org-b" ? planB : plan }));
    vi.mocked(repo.findQuoteFollowUpCandidates).mockImplementation(async (q) => [quote({ orgId: q.orgId, clientId: `client-of-${q.orgId}`, quoteId: `quote-of-${q.orgId}` })]);
    await runScheduledSweep(NOW);

    const selectedOrgs = vi.mocked(repo.findQuoteFollowUpCandidates).mock.calls.map((c) => [c[0].orgId, c[0].fromDay]);
    expect(selectedOrgs).toEqual([["org-a", "2026-03-28"], ["org-b", "2026-03-27"]]);
    const calls = vi.mocked(sendScheduledWhatsapp).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0]![0]).toMatchObject({ orgId: "org-a", clientId: "client-of-org-a" });
    expect(calls[0]![1]).toMatchObject({ templateName: "tpl", channelId: "ch1" });
    expect(calls[1]![0]).toMatchObject({ orgId: "org-b", clientId: "client-of-org-b" });
    expect(calls[1]![1]).toMatchObject({ templateName: "b_tpl", channelId: "chB" });
  });

  it("a candidate that belongs to another agency than the rule is never sent", async () => {
    vi.mocked(repo.findQuoteFollowUpCandidates).mockResolvedValue([quote({ orgId: "org-b" })]);
    const s = await runScheduledSweep(NOW);
    expect(s.skipped).toBe(1);
    nothingSent();
  });

  it("one agency's blocked template does not stop another agency's sends", async () => {
    rules({ quote_follow_up: [rule("quote_follow_up", { orgId: "org-a", daysOffset: 2 }), rule("quote_follow_up", { id: "rb", orgId: "org-b", daysOffset: 2 })] });
    vi.mocked(resolveSendPlan).mockImplementation(async (_k, r) => (r.orgId === "org-a" ? { ok: false, reason: "template_not_approved" } : { ok: true, plan }));
    vi.mocked(repo.findQuoteFollowUpCandidates).mockImplementation(async (q) => [quote({ orgId: q.orgId })]);
    const s = await runScheduledSweep(NOW);
    expect(s).toMatchObject({ rulesBlocked: 1, sent: 1 });
    expect(vi.mocked(sendScheduledWhatsapp).mock.calls[0]![0].orgId).toBe("org-b");
  });
});

describe("selectors are asked for the right UK day", () => {
  it("quote follow-up: sent day = today - N (default 2 when the rule has no days)", async () => {
    rules({ quote_follow_up: [rule("quote_follow_up", { daysOffset: null })] });
    await runScheduledSweep(NOW);
    expect(repo.findQuoteFollowUpCandidates).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-a", fromDay: "2026-03-28", toDay: "2026-03-28" }));
  });

  it("welcome home: return day = today - N; 0 means today", async () => {
    rules({ welcome_home: [rule("welcome_home", { daysOffset: 0 })] });
    await runScheduledSweep(NOW);
    expect(repo.findWelcomeHomeCandidates).toHaveBeenCalledWith(expect.objectContaining({ fromDay: "2026-03-30", toDay: "2026-03-30" }));
  });

  it("birthday: today only, ledger period = the UK year", async () => {
    rules({ birthday: [rule("birthday")] });
    await runScheduledSweep(NOW);
    expect(repo.findBirthdayCandidates).toHaveBeenCalledWith({ orgId: "org-a", days: ["2026-03-30"], periodKey: "2026" });
  });

  it("the UK day, not the UTC day, decides 'today' (00:30 BST is still the previous UTC day)", async () => {
    rules({ birthday: [rule("birthday")] });
    await runScheduledSweep(new Date("2026-07-09T23:30:00Z"));
    expect(repo.findBirthdayCandidates).toHaveBeenCalledWith(expect.objectContaining({ days: ["2026-07-10"] }));
  });
});

describe("what the template is filled with", () => {
  it("quote follow-up: the quote's own trip, public link and end date; agent only when sent as the agent", async () => {
    vi.mocked(repo.findQuoteFollowUpCandidates).mockResolvedValue([quote({ linkValidUntil: new Date("2026-04-05T10:00:00Z") })]);
    await runScheduledSweep(NOW);
    const t = vi.mocked(sendScheduledWhatsapp).mock.calls[0]![1];
    expect(t.values).toMatchObject({ destination: "Rome", quoteUrl: "https://p/view-quote/tok1", quoteValidUntil: "5 April 2026", userId: null });
    expect(t.dedupeKey).toBe("quote_follow_up:q1");
    const input = vi.mocked(sendScheduledWhatsapp).mock.calls[0]![0];
    expect(input.context.dedupeSince?.getTime()).toBe(0);
    expect(input.context.bookingId).toBeUndefined();

    vi.resetAllMocks();
    rules({ quote_follow_up: [rule("quote_follow_up", { daysOffset: 2, sendAs: "agent" })] });
    vi.mocked(resolveSendPlan).mockResolvedValue({ ok: true, plan });
    vi.mocked(repo.findQuoteFollowUpCandidates).mockResolvedValue([quote()]);
    vi.mocked(repo.hasLedgerRow).mockResolvedValue(false);
    vi.mocked(customerMessagingRepository.hasHomeworkerOwner).mockResolvedValue(false);
    vi.mocked(sendScheduledWhatsapp).mockResolvedValue(sentOutcome);
    await runScheduledSweep(NOW);
    expect(vi.mocked(sendScheduledWhatsapp).mock.calls[0]![1].values.userId).toBe("u1");
  });

  it("welcome home passes the booking so the booking-level homeworker check applies", async () => {
    rules({ welcome_home: [rule("welcome_home", { daysOffset: 1 })] });
    vi.mocked(repo.findQuoteFollowUpCandidates).mockResolvedValue([]);
    vi.mocked(repo.findWelcomeHomeCandidates).mockResolvedValue([bookingC()]);
    await runScheduledSweep(NOW);
    const [input, t] = vi.mocked(sendScheduledWhatsapp).mock.calls[0]!;
    expect(input).toMatchObject({ purpose: "welcome_home", context: { bookingId: "b1" } });
    expect(t.values).toMatchObject({ bookingReference: "HAY-1", destination: "Rome", portalLink: "https://p/portal/login" });
    expect(t.dedupeKey).toBe("welcome_home:b1");
  });

  it("birthday dedupes per client per year", async () => {
    rules({ birthday: [rule("birthday")] });
    vi.mocked(repo.findQuoteFollowUpCandidates).mockResolvedValue([]);
    vi.mocked(repo.findBirthdayCandidates).mockResolvedValue([birthdayC()]);
    await runScheduledSweep(NOW);
    expect(vi.mocked(sendScheduledWhatsapp).mock.calls[0]![1].dedupeKey).toBe("birthday:c1:2026");
  });
});

describe("the message log", () => {
  it("settles the reservation the send made", async () => {
    await runScheduledSweep(NOW);
    expect(customerMessagingRepository.finalizeLog).toHaveBeenCalledWith("res1", { status: "sent", reason: null, templateName: "tpl", providerMessageId: "m1" });
  });

  it("logs a skip that had no reservation, under the new purpose", async () => {
    vi.mocked(sendScheduledWhatsapp).mockResolvedValue({ status: "skipped", reason: "opted_out" });
    await runScheduledSweep(NOW);
    expect(customerMessagingService.recordOutcome).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-a", clientId: "c1", purpose: "quote_follow_up", channel: "whatsapp", outcome: { status: "skipped", reason: "opted_out" } }));
  });
});

describe("helpers", () => {
  it("effectiveDays enforces each message's range and default", () => {
    expect(effectiveDays("quote_follow_up", { daysOffset: null })).toBe(2);
    expect(effectiveDays("quote_follow_up", { daysOffset: 30 })).toBe(30);
    expect(effectiveDays("quote_follow_up", { daysOffset: 0 })).toBeNull();
    expect(effectiveDays("quote_follow_up", { daysOffset: 31 })).toBeNull();
    expect(effectiveDays("welcome_home", { daysOffset: null })).toBe(1);
    expect(effectiveDays("welcome_home", { daysOffset: 0 })).toBe(0);
    expect(effectiveDays("welcome_home", { daysOffset: 15 })).toBeNull();
    expect(effectiveDays("welcome_home", { daysOffset: 1.5 })).toBeNull();
    expect(effectiveDays("birthday", { daysOffset: 3 })).toBeNull();
  });

  it("periodKeyFor", () => {
    expect(periodKeyFor("birthday", "2026-12-31")).toBe("2026");
    expect(periodKeyFor("quote_follow_up", "2026-12-31")).toBe("once");
    expect(periodKeyFor("welcome_home", "2026-12-31")).toBe("once");
  });
});

describe("upcomingFor (Coming up, same selectors over the next 7 days)", () => {
  const ctx = (days: number | null) => ({ orgId: "org-a", days, now: NOW, windowEnd: new Date(NOW.getTime() + 7 * 86_400_000), limit: 3 });

  it("quote follow-up: asks for quotes sent today-N .. today, lists them at 09:00 UK on sent day + N", async () => {
    vi.mocked(repo.findQuoteFollowUpCandidates).mockResolvedValue([quote({ sentAt: new Date("2026-03-29T10:00:00Z") })]);
    const out = await upcomingFor("quote_follow_up", ctx(2));
    expect(repo.findQuoteFollowUpCandidates).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-a", fromDay: "2026-03-28", toDay: "2026-03-30" }));
    expect(out).toEqual([{ who: "Ann Lee", destination: "Rome", sendAt: new Date("2026-03-31T08:00:00Z") }]);
  });

  it("welcome home: return days from today-N to today+7-N", async () => {
    vi.mocked(repo.findWelcomeHomeCandidates).mockResolvedValue([bookingC({ travelDate: "2026-03-30", nights: 7 })]);
    const out = await upcomingFor("welcome_home", ctx(1));
    expect(repo.findWelcomeHomeCandidates).toHaveBeenCalledWith(expect.objectContaining({ fromDay: "2026-03-29", toDay: "2026-04-05" }));
    expect(out[0]).toMatchObject({ who: "Ann Lee", sendAt: new Date("2026-04-07T08:00:00Z") });
  });

  it("birthday: today plus the next 7 days; 29 Feb births show on 28 Feb in a non-leap year", async () => {
    vi.mocked(repo.findBirthdayCandidates).mockResolvedValue([birthdayC({ dob: "1992-02-29", firstName: "Leap", surename: "Year" })]);
    const out = await upcomingFor("birthday", { ...ctx(null), now: new Date("2026-02-25T08:00:00Z") });
    expect(vi.mocked(repo.findBirthdayCandidates).mock.calls[0]![0].days).toHaveLength(8);
    expect(out).toEqual([{ who: "Leap Year", destination: null, sendAt: new Date("2026-02-28T09:00:00Z") }]);
  });

  it("a missing table means nothing is due; any other failure is raised", async () => {
    vi.mocked(repo.findBirthdayCandidates).mockRejectedValue(Object.assign(new Error("x"), { code: "42P01" }));
    expect(await upcomingFor("birthday", ctx(null))).toEqual([]);
    vi.mocked(repo.findBirthdayCandidates).mockRejectedValue(new Error("db down"));
    await expect(upcomingFor("birthday", ctx(null))).rejects.toThrow("db down");
  });

  it("an out-of-range days value lists nothing", async () => {
    expect(await upcomingFor("quote_follow_up", ctx(0))).toEqual([]);
    expect(repo.findQuoteFollowUpCandidates).not.toHaveBeenCalled();
  });
});
