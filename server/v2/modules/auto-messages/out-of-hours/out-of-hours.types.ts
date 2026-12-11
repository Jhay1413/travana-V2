import type { MessagingClient } from "../../customer-messaging/customer-messaging.repository";

export const OUT_OF_HOURS_PURPOSE = "out_of_hours";
/** auto_message_sends.subject_type for this message: the conversation (a SendSeven id, or "portal:<clientId>"). */
export const OUT_OF_HOURS_SUBJECT = "conversation" as const;
/** The longest reply a manager can save (auto_message_rules.sms_body for this key, 1..480). */
export const OUT_OF_HOURS_MAX_BODY = 480;

/** The customer channels the reply is allowed on. Never email, SMS or live chat. */
export const SENDSEVEN_REPLY_CHANNELS = ["whatsapp", "messenger", "instagram"] as const;
export type SendSevenReplyChannel = (typeof SENDSEVEN_REPLY_CHANNELS)[number];

/** Written on the outgoing message so everything that reads it can tell it is automatic and not a person or the AI. */
export const OUT_OF_HOURS_META = { source: "travana-auto", auto_message: OUT_OF_HOURS_PURPOSE } as const;

/** Why a message was NOT answered. Returned (and logged at debug level) so tests and support can see the decision. */
export type OutOfHoursSkip =
  | "not_customer_message"
  | "rule_off"
  | "org_suspended"
  | "client_not_found"
  | "homeworker"
  | "no_opening_hours"
  | "shop_open"
  | "already_sent"
  | "ai_auto_reply"
  | "channel_not_allowed"
  | "staff_replied"
  | "lost_race"
  | "ledger_unavailable"
  | "not_connected"
  | "unreadable";

export type OutOfHoursResult = { status: "sent" } | { status: "skipped"; reason: OutOfHoursSkip } | { status: "send_failed" };

/** The customer-messaging client shape (what the homeworker check takes) plus their AI opt-in flag. */
export interface ClientForOutOfHours extends MessagingClient {
  aiReplyEnabled: boolean;
}

export interface BranchScheduleRow {
  id: string;
  isDefault: boolean;
  branchType: string;
  openingHours: unknown;
  bankHolidaysOpen: boolean;
}

/** What is read from a SendSeven message to decide whether somebody already answered. */
export interface OutboundCandidate {
  id?: string;
  direction?: string;
  created_at?: string | null;
  is_internal?: boolean | null;
  meta?: unknown;
}
