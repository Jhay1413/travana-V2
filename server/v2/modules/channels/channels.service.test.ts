import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./channels.repository", () => ({
  channelsRepository: {
    listChannels: vi.fn(),
    channelTypes: vi.fn(),
    createConnectToken: vi.fn(),
    channelHealth: vi.fn(),
    delegateConnect: vi.fn(),
    deleteChannel: vi.fn(),
    whatsappStatus: vi.fn(),
    isConfigured: vi.fn(),
  },
}));

vi.mock("./channels-activity.service", () => ({
  channelsActivityService: { activity: vi.fn(), record: vi.fn() },
}));

vi.mock("../conversation-integration/conversation-integration.service", () => ({
  conversationIntegrationService: { resolveConfig: vi.fn() },
}));
vi.mock("../conversation-integration/sendseven-provisioning.service", () => ({
  sendsevenProvisioningService: { provisionForOrg: vi.fn() },
}));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordFromRequest: vi.fn() } }));
vi.mock("../../utils/sendseven", () => ({ isPlatformConfigured: vi.fn(() => true) }));

import { activityLogService } from "../activity-log/activity-log.service";
import { conversationIntegrationService } from "../conversation-integration/conversation-integration.service";
import { sendsevenProvisioningService } from "../conversation-integration/sendseven-provisioning.service";
import { isPlatformConfigured } from "../../utils/sendseven";
import { AppError } from "../../utils/error-handler";
import { channelsActivityService } from "./channels-activity.service";
import { channelsService, CHANNEL_TYPE_TTL_MS, DISCONNECT_LOOKUP_TIMEOUT_MS } from "./channels.service";
import type { SsChannel } from "./channels.types";
import { channelsRepository } from "./channels.repository";

beforeEach(() => vi.clearAllMocks());

describe("channelsService", () => {
  it("listChannels forwards forCompose", async () => {
    vi.mocked(channelsRepository.listChannels).mockResolvedValue([]);
    expect(await channelsService.listChannels(true)).toEqual([]);
    expect(channelsRepository.listChannels).toHaveBeenCalledWith(true);
  });

  it("channelTypes returns the repository result", async () => {
    const t = { available: [], coming_soon: [], all_types: [] };
    vi.mocked(channelsRepository.channelTypes).mockResolvedValue(t);
    expect(await channelsService.channelTypes()).toBe(t);
  });

  it("createConnectToken forwards the body including expiry, uses and partner name", async () => {
    const body = { allowed_channel_types: ["whatsapp"], expires_in_hours: 24, max_uses: 3, partner_name: "P" };
    const r = { id: "t1", connect_url: "u", token: "x", expires_at: "e", allowed_channel_types: ["whatsapp"] };
    vi.mocked(channelsRepository.createConnectToken).mockResolvedValue(r);
    expect(await channelsService.createConnectToken(body)).toBe(r);
    expect(channelsRepository.createConnectToken).toHaveBeenCalledWith(body);
  });

  describe("activity notes", () => {
    const ctx = { orgId: "org-1", userId: "u1" };
    const ig = { id: "ig-1", channel_type: "instagram", name: "Tina Travel" };

    it("a plain connect records nothing", async () => {
      vi.mocked(channelsRepository.createConnectToken).mockResolvedValue({} as never);
      await channelsService.createConnectToken({ allowed_channel_types: ["instagram"] }, { ctx });
      expect(channelsActivityService.record).not.toHaveBeenCalled();
    });

    it("a reconnect returns the link without waiting for the lookup, then records the channel it found", async () => {
      vi.mocked(channelsRepository.createConnectToken).mockResolvedValue({ url: "u" } as never);
      let release: (list: SsChannel[]) => void = () => undefined;
      vi.mocked(channelsRepository.listChannels).mockReturnValue(new Promise<SsChannel[]>((resolve) => { release = resolve; }));
      const out = await channelsService.createConnectToken({ allowed_channel_types: ["instagram"] }, { ctx, reconnectOf: "ig-1" });
      expect(out).toEqual({ url: "u" });
      expect(channelsActivityService.record).not.toHaveBeenCalled();
      release([ig]);
      await vi.waitFor(() => expect(channelsActivityService.record).toHaveBeenCalledWith(ctx, { kind: "reconnect_started", channelType: "instagram", channelId: "ig-1", channelName: "Tina Travel" }));
    });

    it("a reconnect records nothing when SendSeven cannot list the channels (no made-up id)", async () => {
      vi.mocked(channelsRepository.createConnectToken).mockResolvedValue({} as never);
      vi.mocked(channelsRepository.listChannels).mockRejectedValue(new Error("down"));
      await channelsService.createConnectToken({ allowed_channel_types: ["Instagram"] }, { ctx, reconnectOf: "ig-1" });
      await new Promise((r) => setTimeout(r, 10));
      expect(channelsActivityService.record).not.toHaveBeenCalled();
    });

    it("a reconnect records nothing for an id that is not one of the agency's channels", async () => {
      vi.mocked(channelsRepository.createConnectToken).mockResolvedValue({} as never);
      vi.mocked(channelsRepository.listChannels).mockResolvedValue([ig]);
      await channelsService.createConnectToken({ allowed_channel_types: ["instagram"] }, { ctx, reconnectOf: "made-up" });
      await new Promise((r) => setTimeout(r, 10));
      expect(channelsActivityService.record).not.toHaveBeenCalled();
    });

    it("a reconnect records nothing when the channel's type is not one the link allows", async () => {
      vi.mocked(channelsRepository.createConnectToken).mockResolvedValue({} as never);
      vi.mocked(channelsRepository.listChannels).mockResolvedValue([ig]);
      await channelsService.createConnectToken({ allowed_channel_types: ["whatsapp"] }, { ctx, reconnectOf: "ig-1" });
      await new Promise((r) => setTimeout(r, 10));
      expect(channelsActivityService.record).not.toHaveBeenCalled();
    });

    it("a failure while noting the reconnect never reaches the caller", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      vi.mocked(channelsRepository.createConnectToken).mockResolvedValue({} as never);
      vi.mocked(channelsRepository.listChannels).mockResolvedValue([ig]);
      vi.mocked(channelsActivityService.record).mockRejectedValueOnce(new Error("db"));
      await expect(channelsService.createConnectToken({ allowed_channel_types: ["instagram"] }, { ctx, reconnectOf: "ig-1" })).resolves.toEqual({});
      await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
    });

    it("a failed link records nothing", async () => {
      vi.mocked(channelsRepository.createConnectToken).mockRejectedValue(new AppError("no", 400));
      await expect(channelsService.createConnectToken({ allowed_channel_types: ["instagram"] }, { ctx, reconnectOf: "ig-1" })).rejects.toBeInstanceOf(AppError);
      expect(channelsActivityService.record).not.toHaveBeenCalled();
    });

    it("a disconnect looks the channel up BEFORE deleting, then records who did it", async () => {
      const order: string[] = [];
      vi.mocked(channelsRepository.listChannels).mockImplementation(async () => {
        order.push("list");
        return [ig];
      });
      vi.mocked(channelsRepository.deleteChannel).mockImplementation(async () => {
        order.push("delete");
        return {};
      });
      await channelsService.deleteChannel("ig-1", ctx);
      expect(order).toEqual(["list", "delete"]);
      expect(channelsActivityService.record).toHaveBeenCalledWith(ctx, { kind: "disconnected", channelType: "instagram", channelId: "ig-1", channelName: "Tina Travel" });
    });

    it("a disconnect that SendSeven refuses records nothing", async () => {
      vi.mocked(channelsRepository.listChannels).mockResolvedValue([ig]);
      vi.mocked(channelsRepository.deleteChannel).mockRejectedValue(new AppError("nope", 502));
      await expect(channelsService.deleteChannel("ig-1", ctx)).rejects.toBeInstanceOf(AppError);
      expect(channelsActivityService.record).not.toHaveBeenCalled();
    });

    it("a lookup that takes too long is given up on: the channel is deleted anyway and no event is written", async () => {
      vi.useFakeTimers();
      try {
        vi.mocked(channelsRepository.listChannels).mockReturnValue(new Promise<SsChannel[]>(() => undefined));
        vi.mocked(channelsRepository.deleteChannel).mockResolvedValue({});
        const pending = channelsService.deleteChannel("ig-1", ctx);
        await vi.advanceTimersByTimeAsync(DISCONNECT_LOOKUP_TIMEOUT_MS + 1);
        await pending;
        expect(channelsRepository.deleteChannel).toHaveBeenCalledWith("ig-1");
        expect(channelsActivityService.record).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("a lookup that fails still deletes, with no event", async () => {
      vi.mocked(channelsRepository.listChannels).mockRejectedValue(new Error("down"));
      vi.mocked(channelsRepository.deleteChannel).mockResolvedValue({});
      await channelsService.deleteChannel("ig-1", ctx);
      expect(channelsRepository.deleteChannel).toHaveBeenCalledWith("ig-1");
      expect(channelsActivityService.record).not.toHaveBeenCalled();
    });

    it("a channel SendSeven does not list is still deleted, with no note", async () => {
      vi.mocked(channelsRepository.listChannels).mockResolvedValue([]);
      vi.mocked(channelsRepository.deleteChannel).mockResolvedValue({});
      await channelsService.deleteChannel("ghost", ctx);
      expect(channelsRepository.deleteChannel).toHaveBeenCalledWith("ghost");
      expect(channelsActivityService.record).not.toHaveBeenCalled();
    });

    it("activity reads for the given agency", async () => {
      vi.mocked(channelsActivityService.activity).mockResolvedValue({ autoSentThisWeek: 1, events: [] });
      expect(await channelsService.activity("org-1")).toEqual({ autoSentThisWeek: 1, events: [] });
      expect(channelsActivityService.activity).toHaveBeenCalledWith("org-1");
    });
  });

  it("channelHealth returns the repository result", async () => {
    const h = { has_errors: true, error_count: 1, integrations: [] };
    vi.mocked(channelsRepository.channelHealth).mockResolvedValue(h);
    expect(await channelsService.channelHealth()).toBe(h);
  });

  it("delegateConnect forwards the body", async () => {
    const body = { email: "a@b.co", channel_types: ["instagram"], note: "hi" };
    const r = { success: true, token_id: "t", connect_url: "u", expires_at: "e", email_sent: true, sent_to: "a@b.co" };
    vi.mocked(channelsRepository.delegateConnect).mockResolvedValue(r);
    expect(await channelsService.delegateConnect(body)).toBe(r);
    expect(channelsRepository.delegateConnect).toHaveBeenCalledWith(body);
  });

  it("deleteChannel and whatsappStatus forward the id", async () => {
    vi.mocked(channelsRepository.deleteChannel).mockResolvedValue({});
    vi.mocked(channelsRepository.whatsappStatus).mockResolvedValue({ ok: 1 });
    await channelsService.deleteChannel("c1");
    expect(channelsRepository.deleteChannel).toHaveBeenCalledWith("c1");
    expect(await channelsService.whatsappStatus("c2")).toEqual({ ok: 1 });
    expect(channelsRepository.whatsappStatus).toHaveBeenCalledWith("c2");
  });

  it("workspaceStatus returns { provisioned } from the repository", async () => {
    vi.mocked(channelsRepository.isConfigured).mockReturnValue(false);
    expect(await channelsService.workspaceStatus()).toEqual({ provisioned: false });
    vi.mocked(channelsRepository.isConfigured).mockReturnValue(true);
    expect(await channelsService.workspaceStatus()).toEqual({ provisioned: true });
  });

  describe("channel type rules", () => {
    beforeEach(() => {
      vi.mocked(channelsRepository.createConnectToken).mockResolvedValue({} as never);
      vi.mocked(channelsRepository.delegateConnect).mockResolvedValue({} as never);
    });

    it("lower-cases and drops unsupported types for connect tokens", async () => {
      await channelsService.createConnectToken({ allowed_channel_types: ["WhatsApp", "sms", "instagram"] });
      expect(channelsRepository.createConnectToken).toHaveBeenCalledWith({
        allowed_channel_types: ["whatsapp", "instagram"],
      });
    });

    it("lower-cases and drops unsupported types for delegate connect", async () => {
      await channelsService.delegateConnect({ email: "a@b.co", channel_types: ["Telegram", "sms"] });
      expect(channelsRepository.delegateConnect).toHaveBeenCalledWith({ email: "a@b.co", channel_types: ["telegram"] });
    });

    it("throws a 400 AppError when nothing connectable remains", async () => {
      const p = channelsService.createConnectToken({ allowed_channel_types: ["sms"] });
      await expect(p).rejects.toBeInstanceOf(AppError);
      await expect(p).rejects.toMatchObject({ statusCode: 400 });
      await expect(channelsService.delegateConnect({ email: "a@b.co", channel_types: ["email"] })).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(channelsRepository.createConnectToken).not.toHaveBeenCalled();
      expect(channelsRepository.delegateConnect).not.toHaveBeenCalled();
    });

    it("forwards the other fields untouched", async () => {
      const body = {
        allowed_channel_types: ["whatsapp"],
        partner_name: "P",
        expires_in_hours: 12,
        max_uses: 2,
        partner_redirect_url: "https://x.co/a",
      };
      await channelsService.createConnectToken(body);
      expect(channelsRepository.createConnectToken).toHaveBeenCalledWith(body);
    });
  });
});

describe("channelsService.getChannelTypeCached", () => {
  const list = [{ id: "c1", channel_type: "WhatsApp", name: "Main" }] as SsChannel[];

  it("asks SendSeven once within 10 minutes, then again", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(channelsRepository.listChannels).mockResolvedValue(list);
      expect(await channelsService.getChannelTypeCached("org-ttl", "c1")).toBe("whatsapp");
      vi.advanceTimersByTime(CHANNEL_TYPE_TTL_MS - 1);
      expect(await channelsService.getChannelTypeCached("org-ttl", "c1")).toBe("whatsapp");
      expect(channelsRepository.listChannels).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(2);
      await channelsService.getChannelTypeCached("org-ttl", "c1");
      expect(channelsRepository.listChannels).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keys the cache by agency", async () => {
    vi.mocked(channelsRepository.listChannels).mockResolvedValue(list);
    await channelsService.getChannelTypeCached("org-a", "c1");
    await channelsService.getChannelTypeCached("org-b", "c1");
    expect(channelsRepository.listChannels).toHaveBeenCalledTimes(2);
  });

  it("returns null on an error or an unknown channel, and does not remember it", async () => {
    vi.mocked(channelsRepository.listChannels).mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce([]).mockResolvedValue(list);
    expect(await channelsService.getChannelTypeCached("org-err", "c1")).toBeNull();
    expect(await channelsService.getChannelTypeCached("org-err", "c1")).toBeNull();
    expect(await channelsService.getChannelTypeCached("org-err", "c1")).toBe("whatsapp");
  });
});

describe("channelsService.setUpWorkspace", () => {
  const provision = vi.mocked(sendsevenProvisioningService.provisionForOrg);
  const resolve = vi.mocked(conversationIntegrationService.resolveConfig);
  const failed = "We couldn't set up your messaging workspace. Try again in a few minutes, or contact support.";
  const off = "Messaging isn't switched on for Travana yet. Please contact support.";

  beforeEach(() => {
    resolve.mockResolvedValue(null);
    vi.mocked(isPlatformConfigured).mockReturnValue(true);
  });

  it("creates the workspace and logs it", async () => {
    provision.mockResolvedValue({ tenantId: "t1", created: true });
    await expect(channelsService.setUpWorkspace("org-1")).resolves.toEqual({ provisioned: true });
    expect(provision).toHaveBeenCalledWith("org-1");
    expect(activityLogService.recordFromRequest).toHaveBeenCalledWith({ action: "settings.integration.change", entityType: "channel", summary: "Set up the messaging workspace" });
  });

  it.each([
    ["a managed workspace", { baseUrl: "u", token: "p", tenantId: "t1" }],
    ["its own manual token", { baseUrl: "u", token: "own" }],
  ])("creates and logs nothing for an agency with %s", async (_label, config) => {
    resolve.mockResolvedValue(config);
    await expect(channelsService.setUpWorkspace("org-1")).resolves.toEqual({ provisioned: true });
    expect(provision).not.toHaveBeenCalled();
    expect(activityLogService.recordFromRequest).not.toHaveBeenCalled();
  });

  it("logs nothing when the workspace was made by another call", async () => {
    provision.mockResolvedValue({ tenantId: "t1", created: false });
    await channelsService.setUpWorkspace("org-1");
    expect(activityLogService.recordFromRequest).not.toHaveBeenCalled();
  });

  it("is 503 when the platform credential is missing", async () => {
    provision.mockResolvedValue(null);
    await expect(channelsService.setUpWorkspace("org-1")).rejects.toMatchObject({ statusCode: 503, message: off });
  });

  it("is 503 for a linked workspace that cannot be used without the platform credential", async () => {
    vi.mocked(isPlatformConfigured).mockReturnValue(false);
    provision.mockResolvedValue({ tenantId: "t1", created: false });
    await expect(channelsService.setUpWorkspace("org-1")).rejects.toMatchObject({ statusCode: 503, message: off });
  });

  it("is 502 without the provider's reason, which is logged with the org id", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    provision.mockRejectedValue(new AppError("slug already taken", 409));
    await expect(channelsService.setUpWorkspace("org-1")).rejects.toMatchObject({ statusCode: 502, message: failed });
    expect(log).toHaveBeenCalledWith(expect.stringContaining("org-1"), "slug already taken");
    expect(activityLogService.recordFromRequest).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("shows a platform admin the reason", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    provision.mockRejectedValue(new Error("slug already taken"));
    await expect(channelsService.setUpWorkspace("org-1", { isPlatformAdmin: true })).rejects.toMatchObject({
      statusCode: 502,
      message: `${failed} Reason: slug already taken`,
    });
    log.mockRestore();
  });
});
