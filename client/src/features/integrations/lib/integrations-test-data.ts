import type { SsChannel } from "@/features/conversations";
import { groupChannelsByType } from "./channel-groups";
import { summariseTypes, type TypeSummary } from "./channel-view";
import type { ChannelHealth } from "../types";

/** Shared fixtures for the Integrations lib tests. */
export const ch = (over: Partial<SsChannel>): SsChannel => ({ id: "c1", channel_type: "whatsapp", name: "Shop line", is_active: true, ...over });

export const lostHealth = (id: string, type: string, name: string, at: string | null = "2026-12-10T09:00:00Z"): ChannelHealth => ({
  has_errors: true,
  error_count: 1,
  integrations: [{ id, name, channel_type: type, integration_type: null, connection_status: "disconnected", last_error: "token_invalidated", last_error_at: at, email_address: null }],
});

export const TYPES = ["whatsapp", "messenger", "instagram", "telegram"];

export function summaries(channels: SsChannel[], health?: ChannelHealth, types: string[] = TYPES): TypeSummary[] {
  return summariseTypes(groupChannelsByType(types, channels), health);
}
