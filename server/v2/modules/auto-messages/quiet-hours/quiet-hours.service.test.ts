import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./quiet-hours.repository", () => {
  class HeldTableUnavailableError extends Error {}
  return {
    HeldTableUnavailableError,
    quietHoursRepository: { isEnabled: vi.fn(), findHeldDuplicate: vi.fn(), insertHeld: vi.fn() },
  };
});

import type { DispatchInput } from "../../customer-messaging/customer-messaging.types";
import { HeldTableUnavailableError, quietHoursRepository } from "./quiet-hours.repository";
import { quietHoursService, toHeldPayload } from "./quiet-hours.service";

const repo = vi.mocked(quietHoursRepository);
const on = vi.fn<() => Promise<boolean>>();

const input = (over: Partial<DispatchInput> = {}): DispatchInput => ({
  orgId: "org-1",
  clientId: "client-1",
  purpose: "booking_confirmation",
  triggerSource: "booking.created",
  context: { bookingId: "b-1", dedupeSince: new Date("2026-06-10T00:00:00Z") },
  ...over,
});

// Summer (UK = UTC+1): 20:59 BST = 19:59Z, 21:00 BST = 20:00Z, 07:59 BST = 06:59Z, 08:00 BST = 07:00Z.
const at = (iso: string): Date => new Date(iso);

beforeEach(() => {
  vi.resetAllMocks();
  repo.isEnabled.mockResolvedValue(true);
  repo.findHeldDuplicate.mockResolvedValue(null);
  repo.insertHeld.mockResolvedValue({ id: "h1" });
  on.mockResolvedValue(true);
});

describe("boundary minutes with the switch on", () => {
  it.each([
    ["20:59", "2026-06-10T19:59:00Z", false],
    ["21:00", "2026-06-10T20:00:00Z", true],
    ["07:59", "2026-06-11T06:59:00Z", true],
    ["08:00", "2026-06-11T07:00:00Z", false],
  ])("%s UK", async (_label, iso, held) => {
    const out = await quietHoursService.holdIfQuiet(input(), on, at(iso));
    expect(out.kind).toBe(held ? "held" : "pass");
    expect(repo.insertHeld).toHaveBeenCalledTimes(held ? 1 : 0);
  });
});

describe("holding", () => {
  it("writes the payload and release time 08:00 UK next morning", async () => {
    const out = await quietHoursService.holdIfQuiet(input(), on, at("2026-06-10T21:30:00Z"));
    expect(out).toEqual({ kind: "held", releaseAt: at("2026-06-11T07:00:00Z"), alreadyHeld: false });
    expect(repo.insertHeld).toHaveBeenCalledWith(
      { orgId: "org-1", clientId: "client-1", purpose: "booking_confirmation", triggerSource: "booking.created", context: { bookingId: "b-1" } },
      at("2026-06-11T07:00:00Z"),
    );
  });

  it("after midnight it is released the same morning", async () => {
    const out = await quietHoursService.holdIfQuiet(input(), on, at("2026-06-11T01:00:00Z"));
    expect(out).toMatchObject({ kind: "held", releaseAt: at("2026-06-11T07:00:00Z") });
  });

  it("a repeat of the same event is not queued twice", async () => {
    repo.findHeldDuplicate.mockResolvedValue({ id: "h0", releaseAt: at("2026-06-11T07:00:00Z") });
    const out = await quietHoursService.holdIfQuiet(input(), on, at("2026-06-10T22:00:00Z"));
    expect(out).toEqual({ kind: "held", releaseAt: at("2026-06-11T07:00:00Z"), alreadyHeld: true });
    expect(repo.insertHeld).not.toHaveBeenCalled();
  });

  it("keeps the departure-sweep days in the payload", async () => {
    await quietHoursService.holdIfQuiet(input({ purpose: "departure_reminder", context: { bookingId: "b-2", triggerDaysBefore: 3 } }), on, at("2026-06-10T22:00:00Z"));
    expect(repo.insertHeld.mock.calls[0]?.[0].context).toEqual({ bookingId: "b-2", triggerDaysBefore: 3 });
  });
});

describe("nothing changes unless the switch is on", () => {
  const night = at("2026-06-10T22:00:00Z");

  it("switch off: pass, nothing written", async () => {
    repo.isEnabled.mockResolvedValue(false);
    expect(await quietHoursService.holdIfQuiet(input(), on, night)).toEqual({ kind: "pass" });
    expect(repo.insertHeld).not.toHaveBeenCalled();
  });
  it("settings unreadable: pass (dispatch behaves as today)", async () => {
    repo.isEnabled.mockRejectedValue(new Error("db"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await quietHoursService.holdIfQuiet(input(), on, night)).toEqual({ kind: "pass" });
    expect(repo.insertHeld).not.toHaveBeenCalled();
  });
  it("daytime: not even the setting is read", async () => {
    expect(await quietHoursService.holdIfQuiet(input(), on, at("2026-06-10T12:00:00Z"))).toEqual({ kind: "pass" });
    expect(repo.isEnabled).not.toHaveBeenCalled();
  });
  it("the message type is switched off: pass, nothing held (nothing was going to be sent)", async () => {
    on.mockResolvedValue(false);
    expect(await quietHoursService.holdIfQuiet(input(), on, night)).toEqual({ kind: "pass" });
    expect(repo.insertHeld).not.toHaveBeenCalled();
  });
  it("the switch check itself failing: pass", async () => {
    on.mockRejectedValue(new Error("db"));
    expect(await quietHoursService.holdIfQuiet(input(), on, night)).toEqual({ kind: "pass" });
  });
});

describe("exemptions", () => {
  const night = at("2026-06-10T22:00:00Z");
  it("the sign-in link", async () => {
    expect(await quietHoursService.holdIfQuiet(input({ purpose: "portal_sign_in" as never }), on, night)).toEqual({ kind: "pass" });
    expect(repo.isEnabled).not.toHaveBeenCalled();
  });
  it("the out-of-hours reply", async () => {
    expect(await quietHoursService.holdIfQuiet(input({ purpose: "out_of_hours" as never }), on, night)).toEqual({ kind: "pass" });
    expect(repo.isEnabled).not.toHaveBeenCalled();
  });
  it("a send an agent asked for (an actor)", async () => {
    expect(await quietHoursService.holdIfQuiet(input({ actorId: "user-1" }), on, night)).toEqual({ kind: "pass" });
  });
  it("the release job's re-dispatch (bypass flag)", async () => {
    expect(await quietHoursService.holdIfQuiet(input({ bypassQuietHours: true }), on, night)).toEqual({ kind: "pass" });
    expect(repo.isEnabled).not.toHaveBeenCalled();
  });
});

describe("when it cannot be held", () => {
  it("quiet hours on but the held table is missing: send nothing", async () => {
    repo.insertHeld.mockRejectedValue(new HeldTableUnavailableError());
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await quietHoursService.holdIfQuiet(input(), on, at("2026-06-10T22:00:00Z"))).toEqual({ kind: "failed" });
  });
  it("a database error on insert: send nothing", async () => {
    repo.insertHeld.mockRejectedValue(new Error("db"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await quietHoursService.holdIfQuiet(input(), on, at("2026-06-10T22:00:00Z"))).toEqual({ kind: "failed" });
  });
});

describe("toHeldPayload", () => {
  it("drops dedupeSince and keeps channel and actor when given", () => {
    expect(toHeldPayload(input({ channel: "sms" }))).toEqual({ orgId: "org-1", clientId: "client-1", purpose: "booking_confirmation", triggerSource: "booking.created", channel: "sms", context: { bookingId: "b-1" } });
  });
});
