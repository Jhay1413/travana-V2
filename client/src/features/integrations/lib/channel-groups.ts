import type { SsChannel } from "@/features/conversations";
import { CONNECTABLE_ORDER } from "./channel-status";

export interface ChannelGroup {
  /** Lower-cased channel type, e.g. "whatsapp". */
  type: string;
  /** Whether the org can connect (another) account of this type. */
  connectable: boolean;
  channels: SsChannel[];
}

/**
 * One group per channel type, in the fixed connectable order first, then any other
 * type the org already has a channel for (email, sms…) in first-seen order.
 */
export function groupChannelsByType(connectable: string[], channels: SsChannel[] | undefined): ChannelGroup[] {
  const list = channels ?? [];
  const byType = new Map<string, SsChannel[]>();
  for (const c of list) {
    const t = c.channel_type.toLowerCase();
    byType.set(t, [...(byType.get(t) ?? []), c]);
  }
  const connectableSet = new Set(connectable.map((t) => t.toLowerCase()));
  const ordered = [
    ...CONNECTABLE_ORDER.filter((t) => connectableSet.has(t)),
    ...[...connectableSet].filter((t) => !CONNECTABLE_ORDER.includes(t as (typeof CONNECTABLE_ORDER)[number])),
  ];
  const groups: ChannelGroup[] = ordered.map((type) => ({ type, connectable: true, channels: byType.get(type) ?? [] }));
  for (const [type, chans] of byType) {
    if (!connectableSet.has(type)) groups.push({ type, connectable: false, channels: chans });
  }
  return groups;
}
