import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../channels/channels.service", () => ({
  channelsService: { workspaceStatus: vi.fn(), listChannels: vi.fn(), channelHealth: vi.fn() },
}));
vi.mock("../auto-messages/auto-messages.service", () => ({ autoMessagesService: { list: vi.fn() } }));
vi.mock("../message-templates/message-templates.service", () => ({ messageTemplatesService: { list: vi.fn() } }));
vi.mock("./message-centre.repository", () => ({ messageCentreRepository: { sentCountForPeriod: vi.fn() } }));

import { channelsService } from "../channels/channels.service";
import { autoMessagesService } from "../auto-messages/auto-messages.service";
import { messageTemplatesService } from "../message-templates/message-templates.service";
import { messageCentreRepository } from "./message-centre.repository";
import { currentPeriodStart, messageCentreService as svc, numberState, overallState } from "./message-centre.service";

const wa = (over: Record<string, unknown> = {}) =>
  ({ id: "c1", name: "Shop", channel_type: "whatsapp", is_active: true, phone_number_formatted: "+44 1", ...over }) as never;
const item = (status: string) => ({ status }) as never;

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.mocked(channelsService.workspaceStatus).mockResolvedValue({ provisioned: true });
  vi.mocked(channelsService.listChannels).mockResolvedValue([wa()]);
  vi.mocked(channelsService.channelHealth).mockResolvedValue({ has_errors: false, error_count: 0, integrations: [] });
  vi.mocked(messageTemplatesService.list).mockResolvedValue({
    channelId: "c1",
    items: [item("approved"), item("approved"), item("pending"), item("rejected"), item("draft")],
  });
  vi.mocked(autoMessagesService.list).mockResolvedValue({
    channel: "sms",
    schedulerEnabled: true,
    quietHours: { on: true, from: "21:00", to: "08:00" },
    // The always-on sign-in link is not counted, on or in the total: an agency with nothing switched on reads 0, not 1.
    items: [
      { on: true, alwaysOn: false },
      { on: false, alwaysOn: false },
      { on: true, alwaysOn: false },
      { on: true, alwaysOn: true },
    ] as never,
  });
  vi.mocked(messageCentreRepository.sentCountForPeriod).mockResolvedValue(42);
});

describe("numberState / overallState", () => {
  it("follows the Integrations page rule", () => {
    const flaggedHealth = { has_errors: true, error_count: 1, integrations: [{ id: "c1", channel_type: "whatsapp", name: "Shop", connection_status: "disconnected", last_error: "token_invalidated" }] } as never;
    expect(numberState(wa(), flaggedHealth)).toBe("needs_reconnect");
    expect(numberState(wa({ activation_status: "AVAILABLE" }), null)).toBe("setup_incomplete");
    expect(numberState(wa({ setup_pending_reason: "x" }), null)).toBe("setup_incomplete");
    expect(numberState(wa({ is_active: false }), null)).toBe("not_connected");
    expect(numberState(wa(), null)).toBe("connected");
  });
  it("is connected if any number is, else the worst problem", () => {
    const n = (state: never) => ({ id: "x", name: "x", number: null, state });
    expect(overallState([n("needs_reconnect"), n("connected")])).toBe("connected");
    expect(overallState([n("not_connected"), n("needs_reconnect")])).toBe("needs_reconnect");
    expect(overallState([])).toBe("not_connected");
  });
});

describe("overview", () => {
  it("composes the four parts", async () => {
    const o = await svc.overview("org1", "u1");
    expect(o).toEqual({
      connection: { state: "connected", numbers: [{ id: "c1", name: "Shop", number: "+44 1", state: "connected" }] },
      templates: { approved: 2, total: 5, pending: 1, rejected: 1 },
      automatic: { on: 2, total: 3, channel: "sms", quietHours: true },
      sentThisMonth: 42,
    });
    expect(messageTemplatesService.list).toHaveBeenCalledWith("org1", "c1", "u1", { reconcile: false });
    expect(messageCentreRepository.sentCountForPeriod).toHaveBeenCalledWith("org1", currentPeriodStart());
  });

  it("reports not_provisioned with no templates and does not read templates", async () => {
    vi.mocked(channelsService.workspaceStatus).mockResolvedValue({ provisioned: false });
    const o = await svc.overview("org1", null);
    expect(o.connection).toEqual({ state: "not_provisioned", numbers: [] });
    expect(o.templates).toBeNull();
    expect(messageTemplatesService.list).not.toHaveBeenCalled();
  });

  it("reports unreachable when SendSeven cannot be read, and the other parts still work", async () => {
    vi.mocked(channelsService.listChannels).mockRejectedValue(new Error("down"));
    const o = await svc.overview("org1", null);
    expect(o.connection.state).toBe("unreachable");
    expect(o.templates).toBeNull();
    expect(o.sentThisMonth).toBe(42);
    expect(o.automatic.total).toBe(3);
  });

  it("does not read templates for a number that is not connected", async () => {
    vi.mocked(channelsService.listChannels).mockResolvedValue([wa({ is_active: false })]);
    const o = await svc.overview("org1", null);
    expect(o.connection.state).toBe("not_connected");
    expect(o.templates).toBeNull();
  });

  it("gives null templates when the template read fails", async () => {
    vi.mocked(messageTemplatesService.list).mockRejectedValue(new Error("boom"));
    expect((await svc.overview("org1", null)).templates).toBeNull();
  });

  it("zeros the automatic part and the sent count when they fail (e.g. a missing table)", async () => {
    vi.mocked(autoMessagesService.list).mockRejectedValue(new Error("relation does not exist"));
    vi.mocked(messageCentreRepository.sentCountForPeriod).mockRejectedValue(new Error("relation does not exist"));
    const o = await svc.overview("org1", null);
    expect(o.automatic).toEqual({ on: 0, total: 0, channel: "whatsapp", quietHours: false });
    expect(o.sentThisMonth).toBe(0);
    expect(o.templates).not.toBeNull();
  });
});

describe("currentPeriodStart", () => {
  it("is the first of the UTC month", () => {
    expect(currentPeriodStart(new Date("2026-12-10T12:00:00Z"))).toBe("2026-12-01");
  });
});
