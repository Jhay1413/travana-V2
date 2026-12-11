import type { SendsevenConversationState, SendsevenIntegration } from "@shared/schema";
import type { SsWebhookEvent } from "../../sendseven-webhook/sendseven-webhook.types";
import { SENDSEVEN_REPLY_CHANNELS, type OutboundCandidate, type SendSevenReplyChannel } from "./out-of-hours.types";

// The pure yes/no rules behind the out-of-hours reply. No I/O: every input is passed in.

/** Meta sources that mean "we sent this" (the AI, or an automatic message). */
const OWN_SOURCES = new Set(["travana-ai", "travana-auto"]);

export function isOwnMeta(meta: Record<string, unknown> | null | undefined): boolean {
  const source = (meta as { source?: unknown } | null | undefined)?.source;
  return typeof source === "string" && OWN_SOURCES.has(source);
}

/**
 * Only a brand-new message from the customer counts: a message.received event, direction inbound, in a conversation,
 * that is not one of our own (an echo) and not an internal note. Status events, outbound messages and comments never do.
 */
export function isCustomerInbound(event: SsWebhookEvent): boolean {
  const m = event.data?.message;
  if (event.type !== "message.received") return false;
  if (!m || m.direction !== "inbound" || !m.conversation_id) return false;
  if (isOwnMeta(m.meta)) return false;
  if ((m as { is_internal?: unknown }).is_internal === true) return false;
  return true;
}

export function replyChannelOf(channelType: string | null | undefined): SendSevenReplyChannel | null {
  const t = (channelType ?? "").trim().toLowerCase();
  return (SENDSEVEN_REPLY_CHANNELS as readonly string[]).includes(t) ? (t as SendSevenReplyChannel) : null;
}

interface ConversationContext {
  newConversation?: unknown;
}

/**
 * Would the AI auto-reply answer this conversation? This is the reply worker's own gate (reply-worker.service.ts
 * handleInbound), read without running it:
 *   - the agency's AI reply is switched on AND in "send" mode (the other mode, "draft", only writes a note for staff);
 *   - the conversation is not switched off by an agent (override "disabled");
 *   - it is opted in: an "enabled" override, a linked client with the AI flag on, or "default on for conversations created
 *     after the agency switched it on". The last one is only known once the worker has checked it, so an unchecked
 *     conversation is treated as one the AI may answer: when in doubt the AI keeps the one automatic voice.
 */
export function aiMayAnswer(input: {
  integration: Pick<SendsevenIntegration, "autoReplyEnabled" | "autoReplyMode" | "autoReplyEnabledAt"> | null;
  state: Pick<SendsevenConversationState, "aiOverride" | "context" | "needsHuman"> | null;
  clientAiEnabled: boolean;
}): boolean {
  const { integration, state } = input;
  if (!integration?.autoReplyEnabled) return false;
  if (integration.autoReplyMode !== "send") return false;
  const override = state?.aiOverride ?? null;
  if (override === "disabled") return false;
  const handoff = (state?.context as { handoffReason?: unknown } | null | undefined)?.handoffReason;
  if (state?.needsHuman && handoff === "manual_disable") return false;
  if (override === "enabled" || input.clientAiEnabled) return true;
  if (!integration.autoReplyEnabledAt) return false;
  const cached = (state?.context as ConversationContext | null | undefined)?.newConversation;
  return cached !== false;
}

/**
 * Has anyone (a colleague, the AI, another automatic message) already answered the customer since `since`? Looks at
 * outbound, non-internal messages only. A message with no readable time counts as "yes": never risk a second voice.
 */
export function answeredSince(items: readonly OutboundCandidate[], since: Date): boolean {
  return items.some((m) => {
    if (m.direction !== "outbound") return false;
    if (m.is_internal === true || (m.meta as { is_internal_note?: unknown } | null | undefined)?.is_internal_note === true) return false;
    const at = m.created_at ? new Date(m.created_at).getTime() : Number.NaN;
    if (Number.isNaN(at)) return true;
    return at >= since.getTime();
  });
}
