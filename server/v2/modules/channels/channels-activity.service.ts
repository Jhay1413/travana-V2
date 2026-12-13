import { ACTIVITY_LOG_DAYS, ACTIVITY_MAX_EVENTS, activityChannelLabel } from "@shared/integrations/integrations-activity.contract";
import type { ActivityEvent, IntegrationsActivity } from "@shared/integrations/integrations-activity.contract";
import { ukStartOfDay, ukStartOfWeek, ukAddDays } from "../../utils/london-dates";
import { channelsActivityRepository } from "./channels-activity.repository";
import { channelsRepository } from "./channels.repository";
import type { AutoLogGroup, ChannelEventWithActor, EventContext } from "./channels-activity.types";
import type { SsChannel, SsChannelHealth } from "./channels.types";

// The Integrations page's "Recent activity": real events only. SendSeven says which channels exist and when they were
// connected, and which lost access; the local tables say who reconnected or disconnected one and which automatic messages
// went out. If SendSeven cannot be reached the local events are still returned.

/** The channel types the Integrations page offers. */
export const PAGE_CHANNEL_TYPES: readonly string[] = ["whatsapp", "messenger", "instagram", "telegram"];

const isPageType = (type: string): boolean => PAGE_CHANNEL_TYPES.includes(type.toLowerCase());
const iso = (d: Date): string => d.toISOString();

function parseTime(text: string | null | undefined): Date | null {
  if (!text) return null;
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** A "connected" line stays in the list this long; an older one is history, not activity. */
export const CONNECTED_EVENT_DAYS = 30;

export function connectedEvents(channels: SsChannel[], now: Date = new Date()): ActivityEvent[] {
  const events: ActivityEvent[] = [];
  const oldest = now.getTime() - CONNECTED_EVENT_DAYS * 24 * 60 * 60 * 1000;
  for (const c of channels) {
    const type = c.channel_type.toLowerCase();
    const at = parseTime(c.created_at);
    if (!isPageType(type) || !at || at.getTime() < oldest) continue;
    events.push({ id: `connected:${c.id}`, at: iso(at), kind: "connected", channelType: type, channelLabel: activityChannelLabel(type), accountName: c.name ?? null });
  }
  return events;
}

/** A health entry that says the login was dropped; skipped when it carries no time. */
export function lostAccessEvents(health: SsChannelHealth | null): ActivityEvent[] {
  const events: ActivityEvent[] = [];
  for (const i of health?.integrations ?? []) {
    const type = i.channel_type.toLowerCase();
    const at = parseTime(i.last_error_at);
    if (i.connection_status !== "disconnected" || i.last_error !== "token_invalidated" || !isPageType(type) || !at) continue;
    events.push({ id: `lost:${i.id}:${iso(at)}`, at: iso(at), kind: "lost_access", channelType: type, channelLabel: activityChannelLabel(type), accountName: i.name || null });
  }
  return events;
}

export function localEvents(rows: ChannelEventWithActor[]): ActivityEvent[] {
  return rows.map((r) => ({
    id: `event:${r.id}`,
    at: iso(r.createdAt),
    kind: r.event,
    channelType: r.channelType,
    channelLabel: activityChannelLabel(r.channelType),
    actorName: r.actorName,
    accountName: r.channelName,
  }));
}

export function autoEvents(groups: AutoLogGroup[]): ActivityEvent[] {
  return groups.map((g) => {
    const sms = g.channel === "sms";
    const type = sms ? null : g.channel.toLowerCase();
    return {
      id: `auto:${g.day}:${g.purpose}:${g.channel}:${g.status}`,
      at: iso(g.latest),
      kind: g.status === "sent" ? "auto_sent" : "auto_not_sent",
      channelType: type,
      channelLabel: activityChannelLabel(sms ? "sms" : g.channel),
      count: g.count,
      purpose: g.purpose,
    };
  });
}

/** Newest first, ties broken by id so the order is stable, capped. */
export function mergeEvents(lists: ActivityEvent[][], max: number = ACTIVITY_MAX_EVENTS): ActivityEvent[] {
  return lists
    .flat()
    .sort((a, b) => (a.at === b.at ? a.id.localeCompare(b.id) : a.at < b.at ? 1 : -1))
    .slice(0, max);
}

/** A SendSeven call that may fail (unreachable, not provisioned): the page still gets its local events. */
async function tolerate<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await work();
  } catch (err) {
    console.warn("[channels-activity] SendSeven unavailable:", err instanceof Error ? err.message : err);
    return fallback;
  }
}

async function activity(orgId: string, now: Date = new Date()): Promise<IntegrationsActivity> {
  const weekStart = ukStartOfWeek(now);
  const since = ukAddDays(ukStartOfDay(now), -ACTIVITY_LOG_DAYS);
  const [channels, health, rows, groups, autoSentThisWeek] = await Promise.all([
    tolerate<SsChannel[]>(() => channelsRepository.listChannels(), []),
    tolerate<SsChannelHealth | null>(() => channelsRepository.channelHealth(), null),
    channelsActivityRepository.listEvents(orgId, ACTIVITY_MAX_EVENTS),
    channelsActivityRepository.autoGroups(orgId, since, ACTIVITY_MAX_EVENTS * 3),
    channelsActivityRepository.countAutoSent(orgId, weekStart),
  ]);
  return {
    autoSentThisWeek,
    events: mergeEvents([connectedEvents(channels, now), lostAccessEvents(health), localEvents(rows), autoEvents(groups)]),
  };
}

/** Writes one event. Never throws: a failed note must not undo a disconnect that already happened. */
async function record(ctx: EventContext, event: { channelType: string; channelId: string | null; channelName: string | null; kind: "reconnect_started" | "disconnected" }): Promise<void> {
  if (!ctx.orgId) return;
  try {
    await channelsActivityRepository.insertEvent({
      orgId: ctx.orgId,
      channelType: event.channelType.toLowerCase().slice(0, 30),
      channelId: event.channelId,
      channelName: event.channelName,
      event: event.kind,
      actorId: ctx.userId,
    });
  } catch (err) {
    console.error("[channels-activity] could not record the event:", err instanceof Error ? err.message : err);
  }
}

export const channelsActivityService = { activity, record };
