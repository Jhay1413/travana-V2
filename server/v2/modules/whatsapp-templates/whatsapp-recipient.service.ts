import type { Scope } from "../../utils/scope";
import { contactLinkRepository } from "../contact-link/contact-link.repository";
import { conversationsRepository } from "../conversations/conversations.repository";
import type { ListConversationsParams, SsConversation } from "../conversations/conversations.types";
import { normalisePhone } from "../sms/sms.service";
import { linkClientToConversationContact } from "./whatsapp-delivery.service";

// Which WhatsApp recipient a send to a client uses. The one rule, shared by every send: the phone number on the
// client's profile wins. A linked SendSeven contact is only used when it carries that number; otherwise the send goes
// to the profile number (its own chat when there is one) and, once delivered, the client is re-linked to it. The old
// conversation is never deleted or messaged.
// Every function here talks to SendSeven, so callers must be inside the agency's SendSeven context.

export interface WhatsappRecipient {
  /** The contact this send uses; null = none known, send to the client's phone number. */
  contactId: string | null;
  /** The linked contact being set aside because it is not the profile number; null = the client's link stands. */
  replacesContactId: string | null;
}

/** A number in one comparable form ("+447..."), dropping the trunk 0 of "+44 (0)7...". */
function comparable(raw: string): string | null {
  return normalisePhone(raw)?.replace(/^\+440/, "+44") ?? null;
}

/** True when the conversation's contact carries this number. SendSeven may give the country code without a "+". */
function hasNumber(conversation: SsConversation, phone: string): boolean {
  const contact = conversation.contact;
  if (!contact) return false;
  return [contact.phone, contact.phone_number, contact.whatsapp_id].some((value) => {
    if (typeof value !== "string") return false;
    const digits = value.replace(/\D/g, "");
    return comparable(value) === phone || `+${digits}` === phone;
  });
}

/** The conversations SendSeven has for a filter; empty when it cannot be asked. */
async function conversations(params: ListConversationsParams): Promise<SsConversation[]> {
  try {
    return (await conversationsRepository.list({ ...params, pageSize: 50 })).items ?? [];
  } catch (err) {
    console.warn("[whatsapp-recipient] contact lookup failed:", err instanceof Error ? err.message : err);
    return [];
  }
}

/**
 * The recipient for one client. With no link or no profile number nothing changes. When the linked contact's number
 * cannot be read (lookup failed, no chat, no number on the contact) the profile number wins.
 */
export async function resolveWhatsappRecipient(args: {
  orgId: string;
  clientId: string;
  profilePhone: string | null | undefined;
}): Promise<WhatsappRecipient> {
  const link = await contactLinkRepository.findByClient(args.orgId, args.clientId);
  const linked = link?.sendsevenContactId ?? null;
  const phone = args.profilePhone ? comparable(args.profilePhone) : null;
  const asLinked: WhatsappRecipient = { contactId: linked, replacesContactId: null };
  if (!linked || !phone) return asLinked;

  const own = await conversations({ contactId: linked });
  if (own.some((c) => c.contact_id === linked && hasNumber(c, phone))) return asLinked;

  // An existing chat with the profile number (matched on the number itself, never on the search alone).
  const found = (await conversations({ search: phone.slice(-10) })).filter((c) => !!c.contact_id && hasNumber(c, phone));
  const contactId = (found.find((c) => c.channel_type === "whatsapp") ?? found[0])?.contact_id ?? null;
  return contactId === linked ? asLinked : { contactId, replacesContactId: linked };
}

/** The scope a re-link runs under when there is no signed-in staff scope (automatic sends, the portal). */
export function systemLinkScope(orgId: string, userId: string | null): Scope {
  return { orgId, branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId, branchType: null, ownsHomeworkerBranch: false };
}

/**
 * For sends that always go to the profile number (automatic messages): after delivery, moves a client linked to a
 * different number over to the contact just messaged. Never throws: the message is already out.
 */
export async function relinkAfterPhoneSend(args: {
  orgId: string;
  clientId: string;
  profilePhone: string;
  conversationId: string | null | undefined;
  userId: string | null;
}): Promise<void> {
  try {
    const recipient = await resolveWhatsappRecipient(args);
    if (!recipient.replacesContactId) return;
    await linkClientToConversationContact(args.conversationId, args.clientId, systemLinkScope(args.orgId, args.userId));
  } catch (err) {
    console.warn(`[whatsapp-recipient] could not re-link client ${args.clientId}:`, err);
  }
}
