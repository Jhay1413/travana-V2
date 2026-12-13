/**
 * Integrations page "Recent activity" contract shared by server and client.
 * GET /api/v2/channels/activity (the standard successResponse envelope; the agency always comes from the caller's scope).
 */

export type ActivityKind = "connected" | "lost_access" | "reconnect_started" | "disconnected" | "auto_sent" | "auto_not_sent";

export interface ActivityEvent {
  /** Stable per event, so a list can key on it. */
  id: string;
  /** ISO instant. */
  at: string;
  kind: ActivityKind;
  /** Lower-case channel type (whatsapp, messenger, ...), or null for a text message. */
  channelType: string | null;
  /** "WhatsApp", "Facebook Messenger", "Text message" ... */
  channelLabel: string;
  /** auto_sent / auto_not_sent: how many messages the group holds. */
  count?: number;
  /** auto_sent / auto_not_sent: the message purpose, e.g. balance_reminder. */
  purpose?: string;
  /** reconnect_started / disconnected: who pressed it (display name), when known. */
  actorName?: string | null;
  /** The channel account the event is about (connected, disconnected). */
  accountName?: string | null;
}

export interface IntegrationsActivity {
  /** Automatic messages sent this week (Monday 00:00 London to now). */
  autoSentThisWeek: number;
  /** Newest first, at most ACTIVITY_MAX_EVENTS. */
  events: ActivityEvent[];
}

export const ACTIVITY_MAX_EVENTS = 20;
/** How far back automatic-message groups are read. */
export const ACTIVITY_LOG_DAYS = 14;

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  messenger: "Facebook Messenger",
  instagram: "Instagram",
  telegram: "Telegram",
  sms: "Text message",
};

/** The channel's display name. A type this page does not know is capitalised. */
export function activityChannelLabel(type: string): string {
  const t = type.toLowerCase();
  return CHANNEL_LABELS[t] ?? t.charAt(0).toUpperCase() + t.slice(1);
}
