import type {
  MessageCentreOverview,
  WhatsappConnectionState,
  WhatsappNumber,
} from "@shared/messages/message-centre.contract";
import type { SsChannel, SsChannelHealth } from "../channels/channels.types";
import { channelNeedsReconnect } from "../channels/channel-health";
import { channelsService } from "../channels/channels.service";
import { autoMessagesService } from "../auto-messages/auto-messages.service";
import { messageTemplatesService } from "../message-templates/message-templates.service";
import { messageCentreRepository } from "./message-centre.repository";

// Composes the Messages page header tiles. Every part fails soft: a part that cannot be read gives zeros/null, never an error.

type Templates = MessageCentreOverview["templates"];
type Automatic = MessageCentreOverview["automatic"];

const NO_AUTOMATIC: Automatic = { on: 0, total: 0, channel: "whatsapp", quietHours: false };

/** First-of-month date in UTC as YYYY-MM-DD (same period key the usage counters use). */
export function currentPeriodStart(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function warn(part: string, err: unknown): void {
  console.warn(`[message-centre] overview ${part} unavailable:`, err instanceof Error ? err.message : err);
}

/** Same rule as the Integrations page (client channel-status.ts): connected only when set up, active and not flagged. */
export function numberState(channel: SsChannel, health: SsChannelHealth | null): WhatsappConnectionState {
  if (channelNeedsReconnect(channel, health)) return "needs_reconnect";
  if (channel.activation_status === "AVAILABLE" || channel.setup_pending_reason) return "setup_incomplete";
  if (channel.is_active === false) return "not_connected";
  return "connected";
}

const WORST_FIRST: WhatsappConnectionState[] = ["needs_reconnect", "setup_incomplete", "not_connected"];

export function overallState(numbers: WhatsappNumber[]): WhatsappConnectionState {
  if (numbers.some((n) => n.state === "connected")) return "connected";
  return WORST_FIRST.find((s) => numbers.some((n) => n.state === s)) ?? "not_connected";
}

async function connectionPart(): Promise<MessageCentreOverview["connection"]> {
  try {
    const { provisioned } = await channelsService.workspaceStatus();
    if (!provisioned) return { state: "not_provisioned", numbers: [] };
    const [channels, health] = await Promise.all([channelsService.listChannels(), channelsService.channelHealth().catch(() => null)]);
    const numbers: WhatsappNumber[] = channels
      .filter((c) => c.channel_type.toLowerCase() === "whatsapp")
      .map((c) => ({
        id: c.id,
        name: c.name ?? "WhatsApp",
        number: c.phone_number_formatted || c.identifier || null,
        state: numberState(c, health),
      }));
    return { state: overallState(numbers), numbers };
  } catch (err) {
    warn("connection", err);
    return { state: "unreachable", numbers: [] };
  }
}

async function templatesPart(orgId: string, userId: string | null, numbers: WhatsappNumber[]): Promise<Templates> {
  const connected = numbers.filter((n) => n.state === "connected");
  if (connected.length === 0) return null;
  const counts = { approved: 0, total: 0, pending: 0, rejected: 0 };
  let reached = 0;
  for (const n of connected) {
    try {
      const { items } = await messageTemplatesService.list(orgId, n.id, userId, { reconcile: false });
      reached += 1;
      counts.total += items.length;
      for (const item of items) {
        if (item.status === "approved") counts.approved += 1;
        else if (item.status === "pending") counts.pending += 1;
        else if (item.status === "rejected") counts.rejected += 1;
      }
    } catch (err) {
      warn(`templates for ${n.id}`, err);
    }
  }
  return reached > 0 ? counts : null;
}

async function automaticPart(orgId: string): Promise<Automatic> {
  try {
    const view = await autoMessagesService.list(orgId);
    const switchable = view.items.filter((i) => !i.alwaysOn);
    return {
      // Only messages with a switch count: the always-on sign-in link would make an empty agency read "1 of 9".
      on: switchable.filter((i) => i.on).length,
      total: switchable.length,
      channel: view.channel,
      quietHours: view.quietHours.on,
    };
  } catch (err) {
    warn("automatic messages", err);
    return NO_AUTOMATIC;
  }
}

async function sentPart(orgId: string): Promise<number> {
  try {
    return await messageCentreRepository.sentCountForPeriod(orgId, currentPeriodStart());
  } catch (err) {
    warn("sent count", err);
    return 0;
  }
}

export const messageCentreService = {
  async overview(orgId: string, userId: string | null): Promise<MessageCentreOverview> {
    const connection = await connectionPart();
    const [templates, automatic, sentThisMonth] = await Promise.all([
      templatesPart(orgId, userId, connection.numbers),
      automaticPart(orgId),
      sentPart(orgId),
    ]);
    return { connection, templates, automatic, sentThisMonth };
  },
};
