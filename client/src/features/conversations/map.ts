import type { SsConversation, SsLastMessagePreview } from "./api/conversations.api";
import type { SsMessage, SsMessageAttachment } from "./api/messages.api";
import { CHANNELS } from "./channels";
import type { Conversation, ConversationChannel, ConversationMessage, ConversationStatus, MessageAttachment } from "./types";
import { looksLikePhoneHandle } from "@shared/phone";

// Routes attachment bytes through our server proxy so the browser never needs the
// SendSeven workspace token (see server messages downloadAttachment).
function toUiAttachment(a: SsMessageAttachment): MessageAttachment {
  return {
    id: a.id,
    filename: a.filename,
    contentType: a.content_type,
    url: `/api/v2/messages/attachments/${a.id}/download`,
    isImage: (a.content_type || "").toLowerCase().startsWith("image/"),
  };
}

// A one-line preview for a message that has no text (e.g. a photo/file), so list
// rows and seeds don't render blank.
function mediaPreview(messageType: string | null | undefined): string {
  switch ((messageType || "").toLowerCase()) {
    case "image":
      return "📷 Photo";
    case "video":
      return "🎥 Video";
    case "audio":
      return "🎵 Audio";
    case "document":
    case "file":
      return "📎 Attachment";
    case "sticker":
      return "Sticker";
    case "location":
      return "📍 Location";
    // Template sends may arrive without text; show something rather than blank.
    case "template":
      return "Template message";
    default:
      return "";
  }
}

// Maps a SendSeven message onto the UI thread model.
// Who authored an outbound message, from the meta our own senders stamp on
// it: the reply worker tags AI replies { source: "travana-ai" }; the inbox
// tags staff replies { source: "travana-agent", agent: { name, avatar } }.
function readAuthor(m: SsMessage): Pick<ConversationMessage, "authorName" | "authorAvatarUrl" | "isAi"> {
  const meta = (m.meta ?? null) as { source?: unknown; agent?: { name?: unknown; avatar?: unknown } | null } | null;
  if (!meta) return {};
  if (meta.source === "travana-ai") return { isAi: true, authorName: "Luna" };
  if (meta.source === "travana-agent" && meta.agent) {
    return {
      authorName: typeof meta.agent.name === "string" ? meta.agent.name : undefined,
      authorAvatarUrl: typeof meta.agent.avatar === "string" ? meta.agent.avatar : undefined,
    };
  }
  return {};
}

export function toUiMessage(m: SsMessage): ConversationMessage {
  return {
    id: m.id,
    direction: m.direction === "outbound" ? "outbound" : "inbound",
    body: m.text ?? "",
    sentAt: m.sent_at ?? m.created_at,
    read: !!m.read_at,
    isNote: !!m.is_internal,
    attachments: (m.attachments ?? []).map(toUiAttachment),
    ...(typeof m.deal_id === "string" && m.deal_id ? { dealId: m.deal_id } : {}),
    ...readAuthor(m),
  };
}

// The list row / seed preview: message text, or a media placeholder when empty.
function lastMessagePreview(last: SsLastMessagePreview | null | undefined): string {
  return last?.text?.trim() || mediaPreview(last?.message_type);
}

// Maps a SendSeven channel_type (+ email/live-chat flags) onto the five UI
// channels the inbox renders. Unknown channels fall back to SMS so the row
// still renders with a sensible icon.
export function toUiChannel(channelType: string | null | undefined, isEmail: boolean, isLiveChat: boolean): ConversationChannel {
  const t = (channelType || "").toLowerCase();
  // Our own portal chats: matched exactly, so no SendSeven channel name can ever be mistaken for one (and a portal
  // chat is never mistaken for SMS by the fallback below).
  if (t === "portal") return "portal";
  if (isEmail) return "email";
  if (t.includes("whatsapp")) return "whatsapp";
  if (t.includes("insta")) return "instagram";
  if (t.includes("messenger") || t.includes("facebook") || t.includes("fb")) return "messenger";
  if (t.includes("email") || t.includes("mail")) return "email";
  if (t.includes("sms") || t.includes("text") || t.includes("phone")) return "sms";
  if (isLiveChat) return "messenger";
  return "sms";
}

// The stored status enum is open|assigned|resolved|closed; the UI shows two
// tabs. Snoozed conversations are treated as open for display purposes.
function toUiStatus(status: string): ConversationStatus {
  const s = (status || "").toLowerCase();
  return s === "closed" || s === "resolved" ? "closed" : "open";
}

function splitName(name: string): { first: string; last: string } {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] ?? name ?? "", last: parts.slice(1).join(" ") };
}

// SendSeven's `contact` is a loose object — read what we can defensively.
function readContact(contact: Record<string, unknown> | null | undefined) {
  const c = contact ?? {};
  const str = (k: string) => (typeof c[k] === "string" ? (c[k] as string) : undefined);
  return {
    id: str("id"),
    name: str("name") ?? str("display_name") ?? str("full_name"),
    phone: str("phone") ?? str("phone_number"),
    email: str("email") ?? str("email_address"),
  };
}

// Picks whichever of two ISO timestamps is chronologically newer, comparing
// parsed dates rather than raw strings. Falls back to whichever is present.
function newestTimestamp(a: string | null | undefined, b: string | null | undefined): string | undefined {
  const aTime = a ? Date.parse(a) : NaN;
  const bTime = b ? Date.parse(b) : NaN;
  if (Number.isNaN(aTime)) return b ?? undefined;
  if (Number.isNaN(bTime)) return a ?? undefined;
  return aTime >= bTime ? a! : b!;
}

// A snooze is only active while `snoozed_until` is in the future. Unparseable
// timestamps count as not snoozed so the conversation stays visible in Open.
function isSnoozeActive(snoozedUntil: string | null | undefined): boolean {
  if (!snoozedUntil) return false;
  const until = Date.parse(snoozedUntil);
  return !Number.isNaN(until) && until > Date.now();
}

// An internal note (or system entry) is not customer-visible, so it must not
// count as the "last message" when deciding who owes a reply.
function isInternalPreview(last: SsLastMessagePreview): boolean {
  const type = (last.message_type ?? "").toLowerCase();
  return last.is_internal === true || type === "system" || type === "note";
}

/**
 * When a conversation last had activity. SendSeven's `last_message_at` can lag behind the embedded `last_message`
 * for outbound sends, so use whichever timestamp is actually newer. Shared by the row mapper and the list merge.
 */
export function conversationActivityAt(item: SsConversation): string {
  return newestTimestamp(item.last_message?.created_at, item.last_message_at) ?? item.updated_at ?? item.created_at;
}

// Turns a SendSeven conversation into the UI model. Because only the list
// endpoint drives the inbox, the thread is seeded with the single
// `last_message`; the full history arrives via the messages API later.
export function toUiConversation(item: SsConversation): Conversation {
  const channel = toUiChannel(item.channel_type, !!item.is_email, !!item.is_live_chat);
  const contact = readContact(item.contact);
  const displayName = contact.name || item.subject || "Unknown";
  const { first, last } = splitName(displayName);
  const handle = contact.phone ?? contact.email ?? contact.id ?? item.contact_id ?? "";
  const handleLabel =
    channel === "email"
      ? "Email"
      : channel === "instagram"
        ? "Instagram"
        : channel === "messenger"
          ? "Messenger"
          : channel === "portal"
            ? contact.phone
              ? "Phone"
              : "Email"
            : `${CHANNELS[channel].label} (Phone)`;

  const lastActivityAt = conversationActivityAt(item);
  const assignedUser = item.assigned_user as Record<string, unknown> | null | undefined;
  const assignee = typeof assignedUser?.name === "string" ? (assignedUser.name as string) : undefined;

  return {
    id: item.id,
    channel,
    status: toUiStatus(item.status),
    assignee,
    // A portal conversation carries its own read state (opening marks it read, "mark unread" persists); SendSeven's is
    // derived from "the client is waiting on us".
    unread: channel === "portal" && typeof item.unread === "boolean" ? item.unread : !!item.needs_reply,
    needsReply: !!item.needs_reply,
    ...(channel === "portal" && item.client_id ? { portalClientId: item.client_id } : {}),
    // Snooze is derived from `snoozed_until`, not from `status` — the provider
    // keeps a snoozed conversation's status as "open". The provider also never
    // clears an expired `snoozed_until`, so a snooze only counts while it is
    // still in the future; expired snoozes fall back into Open.
    snoozed: isSnoozeActive(item.snoozed_until),
    snoozedUntil: item.snoozed_until ?? null,
    preview: lastMessagePreview(item.last_message),
    lastActivityAt,
    tags: (item.tags ?? []).map((t) => ({ id: t.id, name: t.name, color: t.color ?? "#94a3b8" })),
    inboxId: typeof item.inbox_id === "string" ? item.inbox_id : null,
    conversationType: item.conversation_type === "sales" || item.conversation_type === "admin" ? item.conversation_type : null,
    contact: {
      id: contact.id ?? item.contact_id ?? item.id,
      displayName,
      firstName: first,
      lastName: last,
      languages: [],
      handle,
      handleLabel,
      customFields: [],
    },
    // Seed the thread with the single last_message so the row isn't blank before
    // the full history (with attachments) arrives via the messages API.
    messages: item.last_message
      ? [
          {
            id: `${item.id}-last`,
            direction: item.last_message.direction === "outbound" ? "outbound" : "inbound",
            body: lastMessagePreview(item.last_message),
            sentAt: item.last_message.created_at ?? lastActivityAt,
            ...(isInternalPreview(item.last_message) ? { isNote: true } : {}),
            ...(item.last_message.deal_id ? { dealId: item.last_message.deal_id } : {}),
          },
        ]
      : [],
  };
}

/** True when the string looks like a real phone number rather than an opaque id. */
export function looksLikePhone(value: string | null | undefined): boolean {
  return looksLikePhoneHandle(value);
}

/**
 * The handle to show for a contact, or null when it is just SendSeven's opaque
 * contact id (any channel whose contact has no phone or email on file). Decided
 * by shape, not channel: a WhatsApp contact without a phone also carries an id.
 */
export function displayHandle(contact: { channel: ConversationChannel; handle: string | null | undefined }): string | null {
  const handle = (contact.handle ?? "").trim();
  if (!handle) return null;
  return handle.includes("@") || looksLikePhone(handle) ? handle : null;
}
