import { describe, expect, it } from "vitest";
import type { SsChannel } from "../../../api/channels.api";
import { channelNoticeKind } from "./channel-notice";

const channel = (over: Partial<SsChannel> = {}): SsChannel => ({ id: "c1", channel_type: "whatsapp", is_active: true, ...over });

describe("channelNoticeKind", () => {
  it("offers Connect to admin-menu roles when there are no channels", () => {
    expect(channelNoticeKind({ provisioned: true, channels: [], orgRole: "org_admin" })).toBe("connect");
    expect(channelNoticeKind({ provisioned: true, channels: [], orgRole: "platform_admin" })).toBe("connect");
  });

  it("tells everyone else to ask", () => {
    expect(channelNoticeKind({ provisioned: true, channels: [], orgRole: "agent" })).toBe("ask");
    expect(channelNoticeKind({ provisioned: true, channels: [], orgRole: "branch_manager" })).toBe("ask");
  });

  it("treats a workspace that is not set up as no channels, even if the list failed", () => {
    expect(channelNoticeKind({ provisioned: false, channels: undefined, orgRole: "agent" })).toBe("ask");
  });

  it("does not count half set up or switched off channels", () => {
    const channels = [channel({ activation_status: "AVAILABLE" }), channel({ id: "c2", setup_pending_reason: "x" }), channel({ id: "c3", is_active: false })];
    expect(channelNoticeKind({ provisioned: true, channels, orgRole: "agent" })).toBe("ask");
  });

  it("ignores connected channels the Integrations page does not show (a workspace's built-in channels)", () => {
    const channels = [channel({ channel_type: "email" }), channel({ id: "c2", channel_type: "webchat" }), channel({ id: "c3", channel_type: "sms" })];
    expect(channelNoticeKind({ provisioned: true, channels, orgRole: "org_admin" })).toBe("connect");
    expect(channelNoticeKind({ provisioned: true, channels: [...channels, channel({ id: "c4", channel_type: "Telegram" })], orgRole: "org_admin" })).toBeNull();
  });

  it("shows nothing when a channel is connected", () => {
    expect(channelNoticeKind({ provisioned: true, channels: [channel()], orgRole: "org_admin" })).toBeNull();
  });

  it("shows nothing while loading, after an error, or on an unexpected answer", () => {
    expect(channelNoticeKind({ provisioned: undefined, channels: undefined, orgRole: "org_admin" })).toBeNull();
    expect(channelNoticeKind({ provisioned: true, channels: undefined, orgRole: "org_admin" })).toBeNull();
    expect(channelNoticeKind({ provisioned: undefined, channels: {} as unknown as SsChannel[], orgRole: "org_admin" })).toBeNull();
  });
});
