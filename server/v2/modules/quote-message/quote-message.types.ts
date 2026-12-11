import type { QuoteMessageDetails } from "../sms/sms.service";

/** The details a quote message body may carry (stored form: {{first_name}}). */
export const QUOTE_MESSAGE_DETAILS = [
  "first_name",
  "destination",
  "quote_link",
  "quote_valid_until",
  "agent_name",
  "shop_phone",
] as const;
export type QuoteMessageDetailKey = (typeof QUOTE_MESSAGE_DETAILS)[number];

/** What the built-in message says, in stored form. The agency ending is always added after it. */
export const DEFAULT_QUOTE_MESSAGE_BODY = "Hi {{first_name}}, your quote is ready - tap to view it: {{quote_link}}";

export const QUOTE_MESSAGE_MAX = 480;

/** One org_message_settings row, as far as the quote message cares. */
export interface QuoteMessageRow {
  /** null = the built-in message. */
  body: string | null;
  signOffAgent: boolean;
  linkDays: number;
}

export interface QuoteMessageSaveInput {
  body: string;
  signOffWithAgentName: boolean;
  linkDays: number;
}

/**
 * What a quote send needs once the agency has saved its settings. There is none (null) while the agency has no row,
 * and then every send is exactly the built-in message with no link end date.
 */
export interface QuoteSendOptions {
  body: string | null;
  signOffName: string | null;
  details: QuoteMessageDetails;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a link sent at `sentAt` stops opening, `linkDays` days later. */
export function linkValidUntilFrom(sentAt: Date, linkDays: number): Date {
  return new Date(sentAt.getTime() + linkDays * DAY_MS);
}
