import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./balances.repository", () => ({
  balancesRepository: {
    withTransaction: vi.fn(async (fn: () => Promise<unknown>) => fn()),
    lockState: vi.fn(),
    findCore: vi.fn(),
    findUserName: vi.fn(),
    listBulkEligible: vi.fn(),
  },
}));
vi.mock("./balance-reminders.repository", () => ({
  balanceRemindersRepository: { countHeldInCycle: vi.fn(), reserve: vi.fn(), settle: vi.fn(), releaseAbandoned: vi.fn() },
}));
vi.mock("../customer-messaging/customer-messaging-balance-send.service", () => ({
  customerMessagingBalanceSendService: { send: vi.fn() },
  notSent: (channel: string, reason: string) => ({ status: "not_sent", channel, reason, message: reason }),
}));
vi.mock("../departures/departures.service", () => ({
  resolveAccessFor: vi.fn(async (scope: { orgId: string; branchId: string | null }) => ({ orgId: scope.orgId, branchId: scope.branchId })),
}));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: vi.fn() } }));

import { balanceRemindersService as svc } from "./balance-reminders.service";
import { balancesRepository as repo } from "./balances.repository";
import { balanceRemindersRepository as remRepo } from "./balance-reminders.repository";
import { customerMessagingBalanceSendService as sender } from "../customer-messaging/customer-messaging-balance-send.service";
import type { CoreRow } from "./balances.types";

const NOW = new Date("2026-12-17T10:00:00Z");
const scope = { orgId: "o1", branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId: "u1" } as never;
const OPTS = { batchId: null, allowHandOver: true, userName: "Staff" };

function core(over: Partial<CoreRow> = {}): CoreRow {
  return {
    bookingId: "bk1", transactionId: "t1", clientId: "c1", orgId: "o1", branchId: "b1", isLive: true,
    firstName: "Ann", surename: "Lee", destination: "Crete", haysRef: "HAY-1", passengers: 2, agentId: null, agentName: null,
    travelDate: "2027-03-01", createdDay: "2026-11-01", defaultDue: "2026-11-23", overrideDue: null, effectiveDue: "2026-11-23",
    daysToDue: -24, daysToTravel: 74, totalPence: 100000, paidPence: 25000, walletPence: 0, legacyTick: false, legacyTickByName: null,
    legacyTickAt: null, cycle: 2, sentInCycle: 0, shopPhone: "0123", orgName: "Agency", ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repo.withTransaction).mockImplementation(async (fn: () => Promise<unknown>) => fn() as never);
  vi.mocked(repo.findCore).mockResolvedValue(core());
  vi.mocked(repo.findUserName).mockResolvedValue("Staff");
  vi.mocked(remRepo.countHeldInCycle).mockResolvedValue(0);
  vi.mocked(remRepo.reserve).mockResolvedValue("res1");
  vi.mocked(sender.send).mockResolvedValue({ status: "sent", channel: "whatsapp" });
});

describe("sendOne", () => {
  it("sends the next stage with the computed amount and date, and writes the outcome with the cycle", async () => {
    const out = await svc.sendOne(scope, "bk1", 1, OPTS, NOW);
    expect(out.outcome).toEqual({ status: "sent", channel: "whatsapp" });
    expect(sender.send).toHaveBeenCalledWith(expect.objectContaining({
      purpose: "balance_chase_1", clientId: "c1", allowHandOver: true,
      facts: expect.objectContaining({ balanceAmount: "£750", balanceDueDate: "23 November 2026", departureDate: "1 March 2027", bookingReference: "HAY-1" }),
    }));
    expect(remRepo.reserve).toHaveBeenCalledWith(expect.objectContaining({ stage: 1, cycle: 2, amountPence: 75000, dueDate: "2026-11-23", orgId: "o1" }));
    expect(remRepo.settle).toHaveBeenCalledWith("o1", "res1", { channel: "whatsapp", status: "sent", reason: null });
  });

  it("reserves the stage BEFORE sending, inside the lock (so a second press cannot also send)", async () => {
    const order: string[] = [];
    vi.mocked(repo.lockState).mockImplementation(async () => { order.push("lock"); return { reminderCycle: 2, dueDateOverride: null }; });
    vi.mocked(remRepo.reserve).mockImplementation(async () => { order.push("reserve"); return "res1"; });
    vi.mocked(sender.send).mockImplementation(async () => { order.push("send"); return { status: "sent", channel: "whatsapp" }; });
    vi.mocked(remRepo.settle).mockImplementation(async () => { order.push("settle"); });
    await svc.sendOne(scope, "bk1", 1, OPTS, NOW);
    expect(order).toEqual(["lock", "reserve", "send", "settle"]);
  });

  it("a second press on a stage someone else holds (reserve refused by the unique index) is 409 and sends nothing", async () => {
    vi.mocked(remRepo.reserve).mockResolvedValue(null);
    await expect(svc.sendOne(scope, "bk1", 1, OPTS, NOW)).rejects.toMatchObject({ statusCode: 409 });
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("two presses at the same moment send once", async () => {
    let held = 0;
    vi.mocked(remRepo.countHeldInCycle).mockImplementation(async () => held);
    vi.mocked(remRepo.reserve).mockImplementation(async () => { held += 1; return `res${held}`; });
    // The lock serialises them: the second one only starts after the first reserved.
    let chain: Promise<unknown> = Promise.resolve();
    vi.mocked(repo.withTransaction).mockImplementation(((fn: () => Promise<unknown>) => {
      const run = chain.then(fn);
      chain = run.catch(() => undefined);
      return run;
    }) as never);
    const results = await Promise.allSettled([svc.sendOne(scope, "bk1", 1, OPTS, NOW), svc.sendOne(scope, "bk1", 1, OPTS, NOW)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(sender.send).toHaveBeenCalledTimes(1);
  });

  it("a send that throws frees the stage again (settled as not sent) and the error goes on", async () => {
    vi.mocked(sender.send).mockRejectedValue(new Error("provider down"));
    await expect(svc.sendOne(scope, "bk1", 1, OPTS, NOW)).rejects.toThrow("provider down");
    expect(remRepo.settle).toHaveBeenCalledWith("o1", "res1", { channel: "whatsapp", status: "not_sent", reason: "send_failed" });
  });

  it("releases an old abandoned reservation before counting", async () => {
    await svc.sendOne(scope, "bk1", 1, OPTS, NOW);
    expect(remRepo.releaseAbandoned).toHaveBeenCalledWith("o1", "bk1", new Date(NOW.getTime() - 10 * 60_000));
  });

  it("locks the booking and re-reads the money before deciding", async () => {
    await svc.sendOne(scope, "bk1", 1, OPTS, NOW);
    expect(repo.lockState).toHaveBeenCalledWith("o1", "bk1");
  });

  it("a stale screen (stage is not the next one) is 409 and sends nothing", async () => {
    vi.mocked(remRepo.countHeldInCycle).mockResolvedValue(1);
    await expect(svc.sendOne(scope, "bk1", 1, OPTS, NOW)).rejects.toMatchObject({ statusCode: 409 });
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("nothing after the third reminder in a cycle", async () => {
    vi.mocked(remRepo.countHeldInCycle).mockResolvedValue(3);
    await expect(svc.sendOne(scope, "bk1", 3, OPTS, NOW)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("a booking that is not owing (paid, or no price) gets no reminder (409)", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ paidPence: 100000 }));
    await expect(svc.sendOne(scope, "bk1", 1, OPTS, NOW)).rejects.toMatchObject({ statusCode: 409 });
    vi.mocked(repo.findCore).mockResolvedValue(core({ totalPence: 0, paidPence: 0 }));
    await expect(svc.sendOne(scope, "bk1", 1, OPTS, NOW)).rejects.toMatchObject({ statusCode: 409 });
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("another organisation's booking is 404", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(null);
    await expect(svc.sendOne(scope, "bkX", 1, OPTS, NOW)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("a wa.me hand-over is written as wa_link / fallback (it counts as sent)", async () => {
    vi.mocked(sender.send).mockResolvedValue({ status: "fallback", channel: "whatsapp", text: "t", waLink: "https://wa.me/1" });
    await svc.sendOne(scope, "bk1", 1, OPTS, NOW);
    expect(remRepo.settle).toHaveBeenCalledWith("o1", "res1", { channel: "wa_link", status: "fallback", reason: null });
  });

  it("not sent is written with its reason, and the same stage can be pressed again", async () => {
    vi.mocked(sender.send).mockResolvedValue({ status: "not_sent", channel: "whatsapp", reason: "opted_out", message: "x" });
    await svc.sendOne(scope, "bk1", 1, OPTS, NOW);
    expect(remRepo.settle).toHaveBeenCalledWith("o1", "res1", { channel: "whatsapp", status: "not_sent", reason: "opted_out" });
    await expect(svc.sendOne(scope, "bk1", 1, OPTS, NOW)).resolves.toBeDefined();
  });

  it("the staff channel choice is passed on", async () => {
    await svc.sendOne(scope, "bk1", 1, { ...OPTS, channel: "sms" }, NOW);
    expect(sender.send).toHaveBeenCalledWith(expect.objectContaining({ channel: "sms" }));
  });
});

describe("bulk", () => {
  const eligible = (n: number) => Array.from({ length: n }, (_, i) => core({ bookingId: `b${i}`, sentInCycle: i % 3 }));

  it("refuses when the count is not the one the confirm step showed (409) and sends nothing", async () => {
    vi.mocked(repo.listBulkEligible).mockResolvedValue({ rows: eligible(3), total: 3 });
    await expect(svc.bulk(scope, { expectedCount: 2 }, NOW)).rejects.toMatchObject({ statusCode: 409 });
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("sends each customer their own next stage, never hands a wa.me link over, and reports the counts", async () => {
    vi.mocked(repo.listBulkEligible).mockResolvedValue({ rows: eligible(2), total: 2 });
    vi.mocked(repo.findCore).mockImplementation(async (_o: string, id: string) => core({ bookingId: id, sentInCycle: id === "b1" ? 1 : 0 }));
    vi.mocked(remRepo.countHeldInCycle).mockImplementation(async (_o: string, id: string) => (id === "b1" ? 1 : 0));
    vi.mocked(sender.send)
      .mockResolvedValueOnce({ status: "sent", channel: "whatsapp" })
      .mockResolvedValueOnce({ status: "not_sent", channel: "whatsapp", reason: "opted_out", message: "x" });
    const out = await svc.bulk(scope, { expectedCount: 2 }, new Date("2026-12-17T11:00:00Z"));
    expect(out).toMatchObject({ sent: 1, notSent: 1 });
    expect(out.results.map((r) => [r.bookingId, r.stage])).toEqual([["b0", 1], ["b1", 2]]);
    for (const call of vi.mocked(sender.send).mock.calls) expect(call[0].allowHandOver).toBe(false);
    expect(remRepo.reserve).toHaveBeenCalledWith(expect.objectContaining({ batchId: out.batchId }));
    expect(out.remaining).toBe(0);
  });

  it("a second bulk within a minute is refused once the first has sent something", async () => {
    vi.mocked(repo.listBulkEligible).mockResolvedValue({ rows: [core({ bookingId: "only" })], total: 1 });
    await svc.bulk({ ...(scope as object), orgId: "o-guard" } as never, { expectedCount: 1 }, NOW);
    await expect(svc.bulk({ ...(scope as object), orgId: "o-guard" } as never, { expectedCount: 1 }, NOW)).rejects.toMatchObject({ statusCode: 429 });
  });

  it("asks only for the capped set", async () => {
    vi.mocked(repo.listBulkEligible).mockResolvedValue({ rows: [], total: 0 });
    await svc.bulk({ ...(scope as object), orgId: "o-cap" } as never, { expectedCount: 0 }, NOW);
    expect(repo.listBulkEligible).toHaveBeenCalledWith({ orgId: "o-cap", branchId: null }, "2026-12-17", 200);
  });
});
