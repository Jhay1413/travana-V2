import type { SsChannel } from "@/features/conversations";
import { CONNECTABLE_ORDER, channelStatus, channelLabel, healthFor, type ChannelStatusInfo } from "./channel-status";
import type { ChannelGroup } from "./channel-groups";
import type { ChannelHealth } from "../types";

/** What one channel type looks like on the page, worked out from SendSeven's channels and health. */

/** The page's four channel types (CONNECTABLE_ORDER): nothing else (email, text message ...) is shown here. */
const PAGE_TYPES: readonly string[] = CONNECTABLE_ORDER;

export type PillKey = "on" | "off" | "error" | "warn" | "busy" | "inactive";

export const PILLS: Record<PillKey, { label: string; bg: string; fg: string }> = {
  on: { label: "Connected", bg: "#D1FAE5", fg: "#047857" },
  off: { label: "Not connected", bg: "#F1F4F8", fg: "#4B5563" },
  error: { label: "Not working", bg: "#FEE2E2", fg: "#B91C1C" },
  warn: { label: "Check", bg: "#FEF3C7", fg: "#92400E" },
  busy: { label: "Connecting", bg: "#E0E7FF", fg: "#1E3A8A" },
  inactive: { label: "Inactive", bg: "#F1F4F8", fg: "#4B5563" },
};

export interface AccountView {
  channel: SsChannel;
  status: ChannelStatusInfo;
  pill: PillKey;
  /** When the health report says it lost access (ISO), if it says. */
  lostAt: string | null;
}

export interface TypeSummary {
  type: string;
  label: string;
  accounts: AccountView[];
  /** Whether the agency can still connect an account of this type (hides Connect, Reconnect and Email link when false). */
  connectable: boolean;
  /**
   * Worst state first: not working, then check, then connected; "inactive" when every account is inactive; "off" with
   * no account at all.
   */
  state: PillKey;
  /** Accounts that are connected and working. */
  working: number;
  /** Accounts that lost access or have setup unfinished. */
  broken: AccountView[];
}

function pillOf(kind: ChannelStatusInfo["kind"]): PillKey {
  if (kind === "needs_reconnect") return "error";
  if (kind === "setup_incomplete") return "warn";
  if (kind === "connected") return "on";
  return "inactive";
}

export function accountView(channel: SsChannel, health: ChannelHealth | null | undefined): AccountView {
  const status = channelStatus(channel, health);
  return { channel, status, pill: pillOf(status.kind), lostAt: healthFor(channel, health)?.last_error_at ?? null };
}

export function summariseType(group: ChannelGroup, health: ChannelHealth | null | undefined): TypeSummary {
  const accounts = group.channels.map((c) => accountView(c, health));
  const broken = accounts.filter((a) => a.pill === "error" || a.pill === "warn");
  const working = accounts.filter((a) => a.pill === "on").length;
  const state: PillKey = accounts.some((a) => a.pill === "error")
    ? "error"
    : accounts.some((a) => a.pill === "warn")
      ? "warn"
      : working > 0
        ? "on"
        : accounts.length > 0
          ? "inactive"
          : "off";
  return { type: group.type, label: channelLabel(group.type), connectable: group.connectable, accounts, state, working, broken };
}

/**
 * One summary per page channel type, in the page's order. A type the agency can no longer connect is kept only while it
 * has accounts (shown with those accounts and Disconnect); with none it is left out.
 */
export function summariseTypes(groups: ChannelGroup[], health: ChannelHealth | null | undefined): TypeSummary[] {
  return groups.filter((g) => PAGE_TYPES.includes(g.type) && (g.connectable || g.channels.length > 0)).map((g) => summariseType(g, health));
}

/** The pill a type's card shows; "busy" while its connect link is being made. */
export function cardPill(summary: TypeSummary, pendingType: string | null): PillKey {
  return pendingType === summary.type ? "busy" : summary.state;
}

/** "+44 7700 900123" for one account, "2 accounts" for several, empty for none. */
export function cardMeta(summary: TypeSummary): string {
  const { accounts } = summary;
  if (accounts.length === 0) return "";
  if (accounts.length > 1) return `${accounts.length} accounts`;
  const c = accounts[0].channel;
  return c.phone_number_formatted || c.identifier || "1 account";
}

/** The account's display name, falling back to the channel's name. */
export function accountName(channel: SsChannel): string {
  return channel.name || channelLabel(channel.channel_type);
}

/** The number or handle shown under an account's name. */
export function accountSubtitle(channel: SsChannel): string {
  const base = channel.phone_number_formatted || channel.identifier || channel.channel_type;
  return channel.is_coexistence ? `${base} · coexistence` : base;
}
