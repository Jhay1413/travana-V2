import type { OrgRole } from "@/types/auth/auth.types";
import { ADMIN_MENU_ROLES } from "@/components/layout/menu-mode-context";
import { CONNECTABLE_ORDER, channelStatus } from "@/features/integrations/lib/channel-status";
import type { SsChannel } from "../../../api/channels.api";

/** "connect": no channel, and this person can connect one. "ask": no channel, someone else has to. null: show nothing. */
export type ChannelNoticeKind = "connect" | "ask" | null;

export interface ChannelNoticeInput {
  /** From /channels/status; undefined while loading or if it could not be checked. */
  provisioned: boolean | undefined;
  /** From /channels; undefined while loading or if it could not be listed. */
  channels: SsChannel[] | undefined;
  /** The primary role (useRole().orgRole). */
  orgRole: OrgRole;
}

/** Whether the Inbox should say that no channel is connected. Unknown is never treated as "none". */
export function channelNoticeKind({ provisioned, channels, orgRole }: ChannelNoticeInput): ChannelNoticeKind {
  // Same rule as the Integrations page: only the four messaging apps count (a workspace's built-in channels of
  // other types are not shown there), and half set up or switched off does not count.
  const none =
    provisioned === false ||
    (Array.isArray(channels) && !channels.some((c) => isMessagingApp(c) && channelStatus(c).kind === "connected"));
  if (!none) return null;
  return ADMIN_MENU_ROLES.includes(orgRole) ? "connect" : "ask";
}

const MESSAGING_APPS: readonly string[] = CONNECTABLE_ORDER;

function isMessagingApp(channel: SsChannel): boolean {
  return typeof channel.channel_type === "string" && MESSAGING_APPS.includes(channel.channel_type.toLowerCase());
}
