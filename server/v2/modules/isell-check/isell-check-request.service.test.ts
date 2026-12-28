import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  checks: { findLiveInOrg: vi.fn() },
  requests: { latestManualRequestAt: vi.fn(), upsertManual: vi.fn(), checkedTodayBookingIds: vi.fn(), recentManualRequestBookingIds: vi.fn(), upsertManualMany: vi.fn() },
  balances: { listOwingForIsell: vi.fn() },
  settings: { requestState: vi.fn() },
  poke: vi.fn(),
  assertBookingReadable: vi.fn(),
  recordEntity: vi.fn(),
}));
vi.mock("./isell-check.repository", () => ({ isellCheckRepository: mocks.checks }));
vi.mock("./isell-check-request.repository", () => ({ isellCheckRequestRepository: mocks.requests }));
vi.mock("../isell-reader/isell-reader.worker", () => ({ pokeIsellReader: mocks.poke }));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: mocks.settings }));
vi.mock("../balances/balances.service", () => ({ balancesService: mocks.balances }));
vi.mock("../booking/booking-access", () => ({ assertBookingReadable: mocks.assertBookingReadable }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: mocks.recordEntity } }));

import type { Scope } from "../../utils/scope";
import { isellCheckRequestService } from "./isell-check-request.service";

const scope = (over: Partial<Scope> = {}): Scope => ({ orgId: "org-1", userId: "u1", orgRole: "agent", orgRoles: ["agent"], branchId: null, branchType: null, ownsHomeworkerBranch: false, ...over }) as Scope;
// 10:00 London on 18 Dec 2026 (GMT).
const NOW = new Date("2026-12-18T10:00:00Z");
const row = { id: "r1", targetDate: "2026-12-18", createdAt: NOW };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.assertBookingReadable.mockResolvedValue(undefined);
  mocks.checks.findLiveInOrg.mockResolvedValue([{ bookingId: "b1", haysRef: "HAY-6765189", partySize: 2 }]);
  mocks.settings.requestState.mockResolvedValue({ mode: "reader", block: null });
  mocks.requests.latestManualRequestAt.mockResolvedValue(null);
  mocks.requests.upsertManual.mockResolvedValue(row);
  mocks.poke.mockReturnValue(true);
});

describe("requestNow: refusals", () => {
  it("fails closed without an agency and is read-gated like the booking", async () => {
    await expect(isellCheckRequestService.requestNow(scope({ orgId: "" }), "b1", NOW)).rejects.toMatchObject({ statusCode: 403 });
    mocks.assertBookingReadable.mockRejectedValue(Object.assign(new Error("Booking not found"), { statusCode: 404 }));
    await expect(isellCheckRequestService.requestNow(scope(), "b1", NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.requests.upsertManual).not.toHaveBeenCalled();
  });

  it("a booking that is not live (lost, test, switched off) is a 409 not_live", async () => {
    mocks.checks.findLiveInOrg.mockResolvedValue([]);
    await expect(isellCheckRequestService.requestNow(scope(), "b1", NOW)).rejects.toMatchObject({ statusCode: 409, code: "ISELL_NOT_CHECKABLE", details: { reason: "not_live" } });
  });

  it("no canonical HAY reference is a 409 no_hays_ref", async () => {
    for (const ref of ["HAYS-1", "hay-6765189", "", "HAY-123"]) {
      mocks.checks.findLiveInOrg.mockResolvedValue([{ bookingId: "b1", haysRef: ref, partySize: 2 }]);
      await expect(isellCheckRequestService.requestNow(scope(), "b1", NOW)).rejects.toMatchObject({ statusCode: 409, code: "ISELL_NOT_CHECKABLE", details: { reason: "no_hays_ref" } });
    }
    expect(mocks.requests.upsertManual).not.toHaveBeenCalled();
  });

  it("an agency with no login saved, awaiting confirmation, paused or off is refused with the reason as the message", async () => {
    for (const [code, message] of [
      ["ISELL_LOGIN_NEEDED", "Save your iSell login on Integrations to switch on iSell checks"],
      ["ISELL_AWAITING_CONFIRMATION", "Waiting for Travana to confirm your iSell account"],
      ["ISELL_PLATFORM_PAUSED", "iSell paused: Travana needs a login code — contact support"],
      ["ISELL_OFF", "iSell checks are switched off for this agency. Contact Travana support to switch them on."],
    ]) {
      mocks.settings.requestState.mockResolvedValue({ mode: "reader", block: { code, message } });
      await expect(isellCheckRequestService.requestNow(scope(), "b1", NOW)).rejects.toMatchObject({ statusCode: 409, code, message });
    }
    expect(mocks.settings.requestState).toHaveBeenCalledWith("org-1");
    expect(mocks.requests.upsertManual).not.toHaveBeenCalled();
    expect(mocks.poke).not.toHaveBeenCalled();
  });

  it("a second press inside 10 minutes is a 409 ISELL_RECENTLY_REQUESTED with retryAfter seconds, read from the table", async () => {
    mocks.requests.latestManualRequestAt.mockResolvedValue(new Date(NOW.getTime() - 4 * 60_000));
    await expect(isellCheckRequestService.requestNow(scope(), "b1", NOW)).rejects.toMatchObject({ statusCode: 409, code: "ISELL_RECENTLY_REQUESTED", details: { retryAfter: 360 } });
    expect(mocks.requests.latestManualRequestAt).toHaveBeenCalledWith("b1");
    expect(mocks.requests.upsertManual).not.toHaveBeenCalled();
    expect(mocks.poke).not.toHaveBeenCalled();
  });

  it("exactly 10 minutes later is allowed", async () => {
    mocks.requests.latestManualRequestAt.mockResolvedValue(new Date(NOW.getTime() - 10 * 60_000));
    await expect(isellCheckRequestService.requestNow(scope(), "b1", NOW)).resolves.toBeDefined();
  });
});

describe("requestNow: queueing for the reader", () => {
  it("creates one manual row for the London day marked for the reader, then pokes the worker", async () => {
    const out = await isellCheckRequestService.requestNow(scope(), "b1", NOW);
    // The request time is the app server's clock (the one the 10-minute limit uses), not the database's.
    expect(mocks.requests.upsertManual).toHaveBeenCalledWith({ orgId: "org-1", bookingId: "b1", haysRef: "HAY-6765189", todayYmd: "2026-12-18", now: NOW, dispatchStatus: "reader" });
    expect(mocks.poke).toHaveBeenCalledOnce();
    expect(out).toEqual({ requestedAt: NOW.toISOString(), dispatched: false, dispatchStatus: "reader" });
  });

  it("uses the London day around midnight in summer (23:30 UTC is already tomorrow in London)", async () => {
    await isellCheckRequestService.requestNow(scope(), "b1", new Date("2027-06-30T23:30:00Z"));
    expect(mocks.requests.upsertManual.mock.calls[0][0].todayYmd).toBe("2027-07-01");
  });

  it("is logged against the booking with no personal data", async () => {
    await isellCheckRequestService.requestNow(scope(), "b1", NOW);
    expect(mocks.recordEntity).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1" }),
      "isell.check.requested",
      { type: "booking", id: "b1", label: "HAY-6765189" },
      { summary: "Requested an iSell check", metadata: { dispatchStatus: "reader" } },
    );
  });
});

describe("requestAllUnpaid", () => {
  const ref = (n: number) => `HAY-${6000000 + n}`;
  const owing = (n: number, over: Partial<{ haysRef: string; isLive: boolean }> = {}) => ({ bookingId: `b${n}`, haysRef: ref(n), isLive: true, ...over });

  beforeEach(() => {
    mocks.balances.listOwingForIsell.mockResolvedValue([owing(1), owing(2), owing(3)]);
    mocks.requests.checkedTodayBookingIds.mockResolvedValue(new Set<string>());
    mocks.requests.recentManualRequestBookingIds.mockResolvedValue(new Set<string>());
    mocks.requests.upsertManualMany.mockResolvedValue(3);
  });

  it("fails closed without an agency", async () => {
    await expect(isellCheckRequestService.requestAllUnpaid(scope({ orgId: "" }), { dryRun: false }, NOW)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("a blocked agency is one 409 with the block message and nothing is read or queued", async () => {
    mocks.settings.requestState.mockResolvedValue({ mode: "reader", block: { code: "ISELL_LOGIN_NEEDED", message: "Save your iSell login first" } });
    await expect(isellCheckRequestService.requestAllUnpaid(scope(), { dryRun: false }, NOW)).rejects.toMatchObject({ statusCode: 409, code: "ISELL_LOGIN_NEEDED", message: "Save your iSell login first" });
    expect(mocks.settings.requestState).toHaveBeenCalledTimes(1);
    expect(mocks.balances.listOwingForIsell).not.toHaveBeenCalled();
    expect(mocks.requests.upsertManualMany).not.toHaveBeenCalled();
    expect(mocks.poke).not.toHaveBeenCalled();
  });

  it("queues every owing booking in one batch, pokes the reader once and writes one activity entry", async () => {
    const out = await isellCheckRequestService.requestAllUnpaid(scope({ orgRole: "org_admin" }), { dryRun: false }, NOW);
    expect(out).toEqual({
      queued: 3,
      skipped: { noHaysRef: 0, notLive: 0, checkedToday: 0, recentlyRequested: 0 },
      total: 3,
      estimatedMinutes: 2,
      overCap: false,
      maxPerPress: 2000,
    });
    expect(mocks.requests.upsertManualMany).toHaveBeenCalledOnce();
    expect(mocks.requests.upsertManualMany).toHaveBeenCalledWith(
      "org-1",
      [{ bookingId: "b1", haysRef: ref(1) }, { bookingId: "b2", haysRef: ref(2) }, { bookingId: "b3", haysRef: ref(3) }],
      "2026-12-18",
      NOW,
    );
    expect(mocks.poke).toHaveBeenCalledOnce();
    expect(mocks.recordEntity).toHaveBeenCalledOnce();
    expect(mocks.recordEntity.mock.calls[0][1]).toBe("isell.check.requested");
    expect(mocks.recordEntity.mock.calls[0][3]).toMatchObject({ metadata: { queued: 3, total: 3 } });
    expect(mocks.requests.upsertManual).not.toHaveBeenCalled();
  });

  it("counts every skip bucket and queues only the rest", async () => {
    mocks.balances.listOwingForIsell.mockResolvedValue([
      owing(1),
      owing(2, { haysRef: "HAYS-1" }),
      owing(3, { haysRef: "" }),
      owing(4, { isLive: false }),
      owing(5),
      owing(6),
      owing(7),
    ]);
    mocks.requests.checkedTodayBookingIds.mockResolvedValue(new Set(["b5"]));
    mocks.requests.recentManualRequestBookingIds.mockResolvedValue(new Set(["b6"]));
    const out = await isellCheckRequestService.requestAllUnpaid(scope(), { dryRun: false }, NOW);
    expect(out.skipped).toEqual({ noHaysRef: 2, notLive: 1, checkedToday: 1, recentlyRequested: 1 });
    expect(out.queued).toBe(2);
    expect(out.total).toBe(7);
    expect(mocks.requests.upsertManualMany.mock.calls[0][1]).toEqual([{ bookingId: "b1", haysRef: ref(1) }, { bookingId: "b7", haysRef: ref(7) }]);
    // Only the live, valid-ref bookings are looked up (one batch each, no per-booking query).
    expect(mocks.requests.checkedTodayBookingIds).toHaveBeenCalledOnce();
    expect(mocks.requests.checkedTodayBookingIds).toHaveBeenCalledWith(["b1", "b5", "b6", "b7"], "2026-12-18");
    expect(mocks.requests.recentManualRequestBookingIds).toHaveBeenCalledWith(["b1", "b5", "b6", "b7"], new Date(NOW.getTime() - 10 * 60_000));
  });

  it("the preview counts the same but queues, pokes and logs nothing", async () => {
    const out = await isellCheckRequestService.requestAllUnpaid(scope(), { dryRun: true }, NOW);
    expect(out.queued).toBe(3);
    expect(mocks.requests.upsertManualMany).not.toHaveBeenCalled();
    expect(mocks.poke).not.toHaveBeenCalled();
    expect(mocks.recordEntity).not.toHaveBeenCalled();
  });

  it("estimates ceil(queued / 50) * 2 minutes", async () => {
    mocks.balances.listOwingForIsell.mockResolvedValue(Array.from({ length: 101 }, (_, i) => owing(i + 1)));
    const out = await isellCheckRequestService.requestAllUnpaid(scope(), { dryRun: true }, NOW);
    expect(out.estimatedMinutes).toBe(6);
  });

  it("nothing to queue: no write, no poke, no log", async () => {
    mocks.balances.listOwingForIsell.mockResolvedValue([]);
    const out = await isellCheckRequestService.requestAllUnpaid(scope(), { dryRun: false }, NOW);
    expect(out).toMatchObject({ queued: 0, total: 0, estimatedMinutes: 0 });
    expect(mocks.requests.checkedTodayBookingIds).not.toHaveBeenCalled();
    expect(mocks.requests.upsertManualMany).not.toHaveBeenCalled();
    expect(mocks.poke).not.toHaveBeenCalled();
    expect(mocks.recordEntity).not.toHaveBeenCalled();
  });

  it("over the cap: the preview says so, the press is a 409 and queues nothing", async () => {
    mocks.balances.listOwingForIsell.mockResolvedValue(Array.from({ length: 2001 }, (_, i) => owing(i + 1)));
    const preview = await isellCheckRequestService.requestAllUnpaid(scope(), { dryRun: true }, NOW);
    expect(preview.overCap).toBe(true);
    await expect(isellCheckRequestService.requestAllUnpaid(scope(), { dryRun: false }, NOW)).rejects.toMatchObject({ statusCode: 409, code: "ISELL_TOO_MANY_TO_QUEUE" });
    expect(mocks.requests.upsertManualMany).not.toHaveBeenCalled();
    expect(mocks.poke).not.toHaveBeenCalled();
  });

  it("exactly the cap is allowed", async () => {
    mocks.balances.listOwingForIsell.mockResolvedValue(Array.from({ length: 2000 }, (_, i) => owing(i + 1)));
    await expect(isellCheckRequestService.requestAllUnpaid(scope(), { dryRun: false }, NOW)).resolves.toMatchObject({ queued: 2000, overCap: false });
  });

  it("hands the caller's own scope to the Balances read (a shop manager only gets their shop there)", async () => {
    const manager = scope({ orgRole: "branch_manager", branchId: "shop-1" });
    await isellCheckRequestService.requestAllUnpaid(manager, { dryRun: true }, NOW);
    expect(mocks.balances.listOwingForIsell).toHaveBeenCalledWith(manager, NOW);
  });
});
