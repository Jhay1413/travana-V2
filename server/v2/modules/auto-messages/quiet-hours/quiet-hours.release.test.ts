import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./quiet-hours.repository", () => ({
  quietHoursRepository: { listDue: vi.fn(), transition: vi.fn(), stillQualifies: vi.fn() },
}));
vi.mock("../../sms/sms.repository", () => ({ smsRepository: { runWithAdvisoryLock: vi.fn() } }));
vi.mock("../../customer-messaging/customer-messaging.service", () => ({ dispatchCustomerMessage: vi.fn() }));

import { dispatchCustomerMessage } from "../../customer-messaging/customer-messaging.service";
import { smsRepository } from "../../sms/sms.repository";
import { quietHoursRepository } from "./quiet-hours.repository";
import { QUIET_HOURS_RELEASE_LOCK_KEY, runQuietHoursRelease, toDispatchInput } from "./quiet-hours.release";
import type { DueHeldRow } from "./quiet-hours.types";
import { DEPARTURE_SWEEP_LOCK_KEY } from "../../sms/sms.cron";
import { AUTO_MESSAGE_SWEEP_LOCK_KEY } from "../scheduled/scheduled-messages.schedule";

const repo = vi.mocked(quietHoursRepository);
const dispatch = vi.fn();
const BOOKING = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-06-11T07:00:00Z");

const row = (id: string, over: Partial<DueHeldRow> = {}): DueHeldRow => ({
  id,
  orgId: "org-1",
  clientId: "client-1",
  purpose: "booking_confirmation",
  payload: { orgId: "org-1", clientId: "client-1", purpose: "booking_confirmation", triggerSource: "booking.created", context: { bookingId: BOOKING } },
  releaseAt: new Date("2026-06-11T07:00:00Z"),
  ...over,
});

/** listDue serves each row once, as the real table would after the rows leave "held". */
function serve(rows: DueHeldRow[]): void {
  const pending = [...rows];
  repo.listDue.mockImplementation(async () => pending.splice(0, 100));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(smsRepository.runWithAdvisoryLock).mockImplementation((async (_key: number, work: (l: { isHeld: () => boolean }) => Promise<unknown>) => ({ acquired: true, result: await work({ isHeld: () => true }) })) as never);
  repo.stillQualifies.mockResolvedValue(true);
  repo.transition.mockResolvedValue(true);
  dispatch.mockResolvedValue({ status: "sent", channel: "whatsapp", counts: { sent: 1, skipped: 0, failed: 0 } });
});

describe("advisory lock keys", () => {
  it("the departure sweep, the scheduled sweep and the quiet-hours release each have their own", () => {
    const keys = [DEPARTURE_SWEEP_LOCK_KEY, AUTO_MESSAGE_SWEEP_LOCK_KEY, QUIET_HOURS_RELEASE_LOCK_KEY];
    expect(new Set(keys).size).toBe(3);
    expect(QUIET_HOURS_RELEASE_LOCK_KEY).toBe(7_319_044);
  });
});

describe("runQuietHoursRelease", () => {
  it("takes the advisory lock", async () => {
    serve([]);
    await runQuietHoursRelease(NOW, { dispatch });
    expect(smsRepository.runWithAdvisoryLock).toHaveBeenCalledWith(QUIET_HOURS_RELEASE_LOCK_KEY, expect.any(Function));
  });

  it("does nothing when another instance holds the lock", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockResolvedValue({ acquired: false });
    const s = await runQuietHoursRelease(NOW, { dispatch });
    expect(s.lockAcquired).toBe(false);
    expect(repo.listDue).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("marks the row released BEFORE dispatching, through the normal path with only the bypass flag added", async () => {
    serve([row("h1")]);
    const order: string[] = [];
    repo.transition.mockImplementation(async (_id, to) => (order.push(`transition:${to}`), true));
    dispatch.mockImplementation(async () => (order.push("dispatch"), { status: "sent" }));
    const s = await runQuietHoursRelease(NOW, { dispatch });
    expect(order).toEqual(["transition:released", "dispatch"]);
    expect(dispatch).toHaveBeenCalledWith({
      orgId: "org-1",
      clientId: "client-1",
      purpose: "booking_confirmation",
      triggerSource: "booking.created",
      context: { bookingId: BOOKING },
      bypassQuietHours: true,
    });
    expect(s).toMatchObject({ released: 1, cancelled: 0, failed: 0 });
  });

  it("at most once: a row another run already took is not dispatched", async () => {
    serve([row("h1")]);
    repo.transition.mockResolvedValue(false);
    const s = await runQuietHoursRelease(NOW, { dispatch });
    expect(dispatch).not.toHaveBeenCalled();
    expect(s.released).toBe(0);
  });

  it("two overlapping runs over the same row dispatch it once", async () => {
    let claimed = false;
    repo.transition.mockImplementation(async () => (claimed ? false : ((claimed = true), true)));
    repo.listDue.mockResolvedValueOnce([row("h1")]).mockResolvedValueOnce([]).mockResolvedValueOnce([row("h1")]).mockResolvedValueOnce([]);
    await Promise.all([runQuietHoursRelease(NOW, { dispatch }), runQuietHoursRelease(NOW, { dispatch })]);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("re-checks: a client or booking that no longer qualifies is cancelled, never dispatched", async () => {
    serve([row("h1")]);
    repo.stillQualifies.mockResolvedValue(false);
    const s = await runQuietHoursRelease(NOW, { dispatch });
    expect(repo.transition).toHaveBeenCalledWith("h1", "cancelled");
    expect(repo.transition).not.toHaveBeenCalledWith("h1", "released");
    expect(dispatch).not.toHaveBeenCalled();
    expect(s).toMatchObject({ released: 0, cancelled: 1 });
    expect(repo.stillQualifies).toHaveBeenCalledWith({ orgId: "org-1", clientId: "client-1", bookingId: BOOKING });
  });

  it("an unusable payload is cancelled", async () => {
    serve([row("h1", { payload: {} }), row("h2", { payload: { orgId: "other", clientId: "client-1", purpose: "booking_confirmation", triggerSource: "x", context: {} } })]);
    const s = await runQuietHoursRelease(NOW, { dispatch });
    expect(s.cancelled).toBe(2);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("a dispatch that skips (opted out, switched off ...) still counts the row as released: the log holds the reason", async () => {
    serve([row("h1")]);
    dispatch.mockResolvedValue({ status: "skipped", channel: "whatsapp", reason: "opted_out", counts: { sent: 0, skipped: 1, failed: 0 } });
    expect((await runQuietHoursRelease(NOW, { dispatch })).released).toBe(1);
  });

  it("a throw on one row is counted and the next row still goes", async () => {
    serve([row("h1"), row("h2", { clientId: "client-1" })]);
    dispatch.mockRejectedValueOnce(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const s = await runQuietHoursRelease(NOW, { dispatch });
    expect(s).toMatchObject({ released: 2, failed: 1 });
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it("a row whose check throws stays held (not cancelled) and is not retried in the same run", async () => {
    repo.listDue.mockResolvedValue([row("h1")]);
    repo.stillQualifies.mockRejectedValue(new Error("db"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const s = await runQuietHoursRelease(NOW, { dispatch });
    expect(s.failed).toBe(1);
    expect(repo.transition).not.toHaveBeenCalled();
    expect(repo.listDue).toHaveBeenCalledTimes(2);
  });

  it("stops when the lock connection is lost", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockImplementation((async (_k: number, work: (l: { isHeld: () => boolean }) => Promise<unknown>) => ({ acquired: true, result: await work({ isHeld: () => false }) })) as never);
    repo.listDue.mockResolvedValue([row("h1")]);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await runQuietHoursRelease(NOW, { dispatch });
    expect(dispatch).not.toHaveBeenCalled();
    expect(repo.transition).not.toHaveBeenCalled();
  });

  it("never throws, even when the lock itself fails", async () => {
    vi.mocked(smsRepository.runWithAdvisoryLock).mockRejectedValue(new Error("pool down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(runQuietHoursRelease(NOW, { dispatch })).resolves.toMatchObject({ released: 0 });
  });

  it("uses the real dispatch by default", async () => {
    serve([row("h1")]);
    vi.mocked(dispatchCustomerMessage).mockResolvedValue({ status: "sent", channel: "whatsapp", counts: { sent: 1, skipped: 0, failed: 0 } });
    await runQuietHoursRelease(NOW);
    expect(dispatchCustomerMessage).toHaveBeenCalledTimes(1);
  });
});

describe("toDispatchInput", () => {
  it("keeps channel, days and booking; rejects a bad booking id", () => {
    const base = row("h", { payload: { orgId: "org-1", clientId: "client-1", purpose: "departure_reminder", triggerSource: "cron", channel: "sms", context: { bookingId: BOOKING, triggerDaysBefore: 3 } }, purpose: "departure_reminder" });
    expect(toDispatchInput(base)).toMatchObject({ channel: "sms", context: { bookingId: BOOKING, triggerDaysBefore: 3 }, bypassQuietHours: true });
    const bad = row("h", { payload: { orgId: "org-1", clientId: "client-1", purpose: "booking_confirmation", triggerSource: "x", context: { bookingId: "not-a-uuid" } } });
    expect(toDispatchInput(bad)).toBeNull();
  });
});
