import type { AutoMessageRule } from "@shared/schema";
import type {
  AutoMessageKey,
  AutoStateReason,
  AutoTiming,
  TestSendResult,
} from "@shared/messages/message-centre.contract";

/** One booking-style entry in a "Coming up" list. */
export interface UpcomingEntry {
  who: string;
  destination: string | null;
  sendAt: Date;
}

export interface UpcomingContext {
  orgId: string;
  /** The rule's days (null for event / on-date messages). */
  days: number | null;
  now: Date;
  /** Exclusive end of the 7-day window. */
  windowEnd: Date;
  limit: number;
}

export interface ReadyContext {
  orgId: string;
  /** The saved rule for this message, or null when the agency never touched it. */
  rule: AutoMessageRule | null;
}

export interface TestSendContext {
  orgId: string;
  userId: string;
  /** The caller's own saved mobile number, already normalised. Never from the request. */
  phone: string;
  channel: "whatsapp" | "sms";
  rule: AutoMessageRule | null;
}

export interface DaysRange {
  min: number;
  max: number;
  default: number;
}

/**
 * What the Messages page needs to know about one automatic message. The five built-in messages are defined inside
 * auto-messages.registry.ts; the four newer ones call registerAutoMessage() to replace their placeholder.
 */
export interface AutoMessageDefinition {
  key: AutoMessageKey;
  name: string;
  /** "template": goes by the agency's approved WhatsApp template (or the SMS text). "text": plain text in auto_message_rules.sms_body. */
  delivery: "template" | "text";
  /** The timing line for a days value (null when the message has no days). */
  timing: (days: number | null) => AutoTiming;
  /** Present only for messages with a days box. */
  days: DaysRange | null;
  /** False = a placeholder: listed (off) but it cannot be switched on yet. */
  available: boolean;
  /**
   * Sent by a staff member pressing a button (the Balances reminders), never automatically: no on/off switch (it counts as
   * always on) and its wording lives on the rule (template + text). A template is optional: without one a reminder still
   * goes as plain text inside the 24-hour window, and otherwise as a wa.me hand-over.
   */
  staffSent?: boolean;
  /** Present for messages that only go out from a scheduled sweep: false means the sweep is not running, so the message is "Paused". */
  isSchedulerEnabled?: () => boolean;
  /** Extra readiness rule beyond connection/template/SMS (e.g. "no_opening_hours"). Return a reason to block, or null. Must not throw. */
  checkReady?: (ctx: ReadyContext) => Promise<AutoStateReason | null>;
  /** The next sends inside the window, soonest first (at most `limit`). Absent on event-driven messages. */
  upcoming?: (ctx: UpcomingContext) => Promise<UpcomingEntry[]>;
  /** Test send to the caller's own number. Absent = "not available yet". */
  testSend?: (ctx: TestSendContext) => Promise<TestSendResult>;
}
