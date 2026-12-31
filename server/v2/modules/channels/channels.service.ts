import { AppError } from "../../utils/error-handler";
import { channelsActivityService } from "./channels-activity.service";
import { channelsRepository } from "./channels.repository";
import { CONNECTABLE_TYPES } from "./channels.types";
import type { ConnectTokenCreate, DelegateConnectCreate, SsChannel } from "./channels.types";
import type { EventContext } from "./channels-activity.types";
import { activityLogService } from "../activity-log/activity-log.service";
import { conversationIntegrationService } from "../conversation-integration/conversation-integration.service";
import { sendsevenProvisioningService } from "../conversation-integration/sendseven-provisioning.service";
import { isPlatformConfigured } from "../../utils/sendseven";

// Lower-case and drop types SendSeven cannot connect; 400 if none remain.
function connectableTypes(input: string[]): string[] {
  const types = input.map((t) => t.toLowerCase()).filter((t) => CONNECTABLE_TYPES.has(t));
  if (types.length === 0) {
    throw new AppError(
      `Unsupported channel type(s). Connectable types: ${Array.from(CONNECTABLE_TYPES).join(", ")}`,
      400,
    );
  }
  return types;
}

/** How long a disconnect waits for the name lookup before deleting without it. */
export const DISCONNECT_LOOKUP_TIMEOUT_MS = 3000;

/** The channel as SendSeven lists it now, or undefined (not listed, could not be asked, or no answer within `timeoutMs`). */
async function findChannel(id: string, timeoutMs?: number): Promise<SsChannel | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const lookup = channelsRepository.listChannels().then((list) => list.find((c) => c.id === id));
    if (timeoutMs === undefined) return await lookup;
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), timeoutMs);
    });
    return await Promise.race([lookup, timeout]);
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Notes a reconnect press without making the person wait: only when the channel is one of the agency's own and its type is
 * one of the types the link allows (so a made-up id is never recorded). Never throws.
 */
function noteReconnect(channelId: string, allowed: string[], ctx: EventContext): void {
  void (async () => {
    const channel = await findChannel(channelId);
    if (!channel || !allowed.includes(channel.channel_type.toLowerCase())) return;
    await channelsActivityService.record(ctx, { kind: "reconnect_started", channelType: channel.channel_type, channelId, channelName: channel.name ?? null });
  })().catch((err: unknown) => {
    console.error("[channels] could not note the reconnect:", err instanceof Error ? err.message : err);
  });
}

/** How long a channel's type is remembered before SendSeven is asked again. */
export const CHANNEL_TYPE_TTL_MS = 10 * 60 * 1000;

const channelTypeCache = new Map<string, { type: string; expiresAt: number }>();

/**
 * The lower-case type ("whatsapp", "messenger", ...) of one of the agency's SendSeven channels, remembered for
 * 10 minutes. Uses the caller's SendSeven workspace. Never throws: null when it cannot be determined (not cached).
 */
async function getChannelTypeCached(orgId: string, channelId: string): Promise<string | null> {
  const key = `${orgId}:${channelId}`;
  const cached = channelTypeCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.type;
  const type = (await findChannel(channelId))?.channel_type?.toLowerCase();
  if (!type) return null;
  channelTypeCache.set(key, { type, expiresAt: Date.now() + CHANNEL_TYPE_TTL_MS });
  return type;
}

export const MESSAGING_NOT_SWITCHED_ON = "Messaging isn't switched on for Travana yet. Please contact support.";
export const WORKSPACE_SETUP_FAILED = "We couldn't set up your messaging workspace. Try again in a few minutes, or contact support.";

/**
 * Creates the agency's messaging workspace when sign-up did not. Does nothing for an agency that already has one (or its
 * own token). The provider's reason is logged, and shown only to a platform admin.
 */
async function setUpWorkspace(orgId: string, opts: { isPlatformAdmin?: boolean } = {}): Promise<{ provisioned: true }> {
  if (await conversationIntegrationService.resolveConfig(orgId)) return { provisioned: true };
  let result: Awaited<ReturnType<typeof sendsevenProvisioningService.provisionForOrg>>;
  try {
    result = await sendsevenProvisioningService.provisionForOrg(orgId);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error(`[sendseven] Workspace set-up failed for org ${orgId}:`, reason);
    throw new AppError(opts.isPlatformAdmin ? `${WORKSPACE_SETUP_FAILED} Reason: ${reason}` : WORKSPACE_SETUP_FAILED, 502);
  }
  // Without the platform credential a linked workspace still cannot be used.
  if (!result || !isPlatformConfigured()) throw new AppError(MESSAGING_NOT_SWITCHED_ON, 503);
  if (result.created) {
    activityLogService.recordFromRequest({ action: "settings.integration.change", entityType: "channel", summary: "Set up the messaging workspace" });
  }
  return { provisioned: true };
}

export interface ConnectTokenOptions {
  /** The channel this link reconnects. Only a Reconnect / Finish setup press sends it; a plain connect records nothing. */
  reconnectOf?: string;
  ctx?: EventContext;
}

export const channelsService = {
  listChannels: (forCompose?: boolean) => channelsRepository.listChannels(forCompose),
  channelTypes: () => channelsRepository.channelTypes(),
  getChannelTypeCached,
  workspaceStatus: async () => ({ provisioned: await channelsRepository.isConfigured() }),
  setUpWorkspace,
  createConnectToken: async (body: ConnectTokenCreate, opts: ConnectTokenOptions = {}) => {
    const allowed = connectableTypes(body.allowed_channel_types);
    const result = await channelsRepository.createConnectToken({ ...body, allowed_channel_types: allowed });
    if (opts.reconnectOf && opts.ctx) {
      noteReconnect(opts.reconnectOf, allowed, opts.ctx);
    }
    activityLogService.recordFromRequest({ action: "settings.integration.change", entityType: "channel", entityId: opts.reconnectOf ?? null, summary: opts.reconnectOf ? "Started reconnecting a channel" : "Started connecting a channel", metadata: { channelTypes: allowed, reconnect: Boolean(opts.reconnectOf) } });
    return result;
  },
  channelHealth: () => channelsRepository.channelHealth(),
  delegateConnect: async (body: DelegateConnectCreate) => {
    const result = await channelsRepository.delegateConnect({ ...body, channel_types: connectableTypes(body.channel_types) });
    activityLogService.recordFromRequest({ action: "settings.integration.change", entityType: "channel", summary: "Sent a channel connection link to someone else" });
    return result;
  },
  deleteChannel: async (id: string, ctx?: EventContext) => {
    // Looked up first (once deleted, SendSeven no longer says what it was called), but never for longer than a few
    // seconds: the delete goes ahead without the lookup, and then no event is written.
    const channel = ctx ? await findChannel(id, DISCONNECT_LOOKUP_TIMEOUT_MS) : undefined;
    const result = await channelsRepository.deleteChannel(id);
    activityLogService.recordFromRequest({ action: "settings.integration.change", entityType: "channel", entityId: id, entityLabel: channel?.name ?? null, summary: `Disconnected the channel ${channel?.name ?? ""}`.trim(), metadata: { channelType: channel?.channel_type ?? null } });
    if (ctx && channel) {
      await channelsActivityService.record(ctx, { kind: "disconnected", channelType: channel.channel_type, channelId: id, channelName: channel.name ?? null });
    }
    return result;
  },
  whatsappStatus: (id: string) => channelsRepository.whatsappStatus(id),
  activity: (orgId: string) => channelsActivityService.activity(orgId),
};
