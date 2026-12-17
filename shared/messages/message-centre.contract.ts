/**
 * Messages page (message centre) contract shared by server and client.
 * Responses use the standard successResponse envelope; orgId always comes from the caller's scope, never the body.
 */

export type MessageDetailKey =
  | "first_name" | "destination" | "departure_date" | "quote_valid_until" | "days_to_go"
  | "agent_name" | "agency_name" | "shop_phone" | "quote_link" | "portal_link"
  | "sign_in_link" | "booking_reference"
  // Balance reminders only (sent by staff from the Balances page).
  | "balance_amount" | "balance_due_date";

export const LIMITS = {
  header: 60, footer: 60, button: 25, body: 1024, replyBody: 700,
  replyTitle: 80, linkDaysMin: 1, linkDaysMax: 90, linkDaysDefault: 7,
} as const;

export type WhatsappConnectionState =
  | "connected" | "needs_reconnect" | "setup_incomplete" | "not_connected" | "unreachable" | "not_provisioned";
export interface WhatsappNumber { id: string; name: string; number: string | null; state: WhatsappConnectionState }
export interface MessageCentreOverview {
  connection: { state: WhatsappConnectionState; numbers: WhatsappNumber[] };
  templates: { approved: number; total: number; pending: number; rejected: number } | null;
  automatic: { on: number; total: number; channel: "whatsapp" | "sms"; quietHours: boolean };
  sentThisMonth: number;
}

export type TemplateStatus = "approved" | "pending" | "rejected" | "draft" | "paused" | "disabled";
export type TemplateUse = "quote_link" | "general_update" | "portal_sign_in" | AutoMessageKey;
export interface TemplateContent {
  name: string; category: "UTILITY" | "MARKETING"; language: string;
  header: string | null; body: string; footer: string | null; buttonText: string | null;
  details: MessageDetailKey[] | null;   // null = not authored here, mapping unknown
}
export interface MessageTemplateItem extends TemplateContent {
  key: string;                          // "live:<id>" | "draft:<id>"
  status: TemplateStatus; liveTemplateId: string | null; draftId: string | null;
  rejectionReason: string | null; usedBy: TemplateUse[];
  pendingChange: (TemplateContent & { draftId: string;
    state: "not_sent" | "waiting" | "rejected" | "blocked"; rejectionReason: string | null }) | null;
}
export interface TemplateDraftInput extends Omit<TemplateContent, "language" | "details"> {
  channelId: string; details: MessageDetailKey[]; replacesTemplateName?: string;
}

export type ReplyChannel = "whatsapp" | "messenger" | "instagram" | "portal";
export interface QuickReply { id: string; title: string; body: string; channels: ReplyChannel[];
  visibility: "team" | "me"; useCount: number; isMine: boolean; updatedAt: string }
export type QuickReplyInput = Pick<QuickReply, "title" | "body" | "channels" | "visibility">;
export interface RenderedReply { text: string; unresolved: MessageDetailKey[] }

export interface QuoteMessageSettings { body: string; isDefault: boolean; signOffWithAgentName: boolean;
  linkDays: number; whatsappTemplate: { name: string; status: TemplateStatus } | null }
export type QuoteMessageInput = Pick<QuoteMessageSettings, "body" | "signOffWithAgentName" | "linkDays">;

export type AutoMessageKey = "booking_confirmation" | "portal_ready"
  | "departure_reminder" | "portal_sign_in"
  | "quote_follow_up" | "welcome_home" | "birthday" | "out_of_hours"
  // Sent by staff from the Balances page (never automatic): no on/off switch and no timing; wording only.
  | "balance_chase_1" | "balance_chase_2" | "balance_chase_final" | "balance_new_date";
export type AutoState = "sending" | "off" | "paused" | "blocked";
export type AutoStateReason = "pick_template" | "template_not_approved" | "template_missing"
  | "mapping_mismatch" | "needs_reconnect" | "not_connected" | "scheduler_off"
  | "sms_not_configured" | "org_suspended" | "no_opening_hours" | null;
export type AutoTiming =
  | { kind: "event"; text: string }
  | { kind: "days_before"; days: number; anchor: "departure" }
  | { kind: "days_after"; days: number; anchor: "quote_sent" | "return" }
  | { kind: "on_date"; anchor: "birthday" };
export interface AutoMessageItem {
  key: AutoMessageKey; name: string; timing: AutoTiming;
  channel: "whatsapp" | "sms";
  template: { name: string; channelId: string; language: string; status: TemplateStatus } | null;
  smsBody: string | null; sendAs: "shop" | "agent";
  on: boolean; alwaysOn: boolean; canSwitchOn: boolean;
  state: AutoState; stateReason: AutoStateReason; sentThisMonth: number;
}
export interface AutoMessagesView { channel: "whatsapp" | "sms"; schedulerEnabled: boolean;
  quietHours: { on: boolean; from: "21:00"; to: "08:00" }; items: AutoMessageItem[] }
export interface AutoMessageUpdate { days?: number; channel?: "whatsapp" | "sms";
  template?: { name: string; channelId: string; language: string } | null;
  smsBody?: string; sendAs?: "shop" | "agent" }
export type UpcomingSends = { kind: "event" }
  | { kind: "scheduled"; items: { who: string; destination: string | null; sendAt: string }[] };
export interface TestSendResult { status: "sent" | "not_sent"; channel: "whatsapp" | "sms"; message: string }
