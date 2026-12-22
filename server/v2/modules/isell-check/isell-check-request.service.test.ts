import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  checks: { findLiveInOrg: vi.fn() },
  requests: { latestManualRequestAt: vi.fn(), upsertManual: vi.fn() },
  settings: { requestState: vi.fn() },
  poke: vi.fn(),
  assertBookingReadable: vi.fn(),
  recordEntity: vi.fn(),
}));
vi.mock("./isell-check.repository", () => ({ isellCheckRepository: mocks.checks }));
vi.mock("./isell-check-request.repository", () => ({ isellCheckRequestRepository: mocks.requests }));
vi.mock("../isell-reader/isell-reader.worker", () => ({ pokeIsellReader: mocks.poke }));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: mocks.settings }));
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
