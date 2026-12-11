import { DETAIL_LABELS, SAMPLE_VALUES, isGsmSafe } from "@shared/messages/details";
import { fromDisplay, namedDetailsIn, toDisplay } from "@shared/messages/placeholders";
import { LIMITS } from "../types";
import type { MessageDetailKey, QuoteMessageInput, QuoteMessageSettings } from "../types";

/** The only details the quote message may use. */
export const QUOTE_DETAIL_KEYS: readonly MessageDetailKey[] = [
  "first_name",
  "destination",
  "quote_link",
  "quote_valid_until",
  "agent_name",
  "shop_phone",
];

export const QUOTE_MESSAGE_MAX = 480;
export const DAYS_ERROR = "Enter a number of days from 1 to 90";

/** What the page edits. `text` is the display form ({First name}); `days` is what was typed. */
export interface QuoteDraft {
  text: string;
  signOff: boolean;
  days: string;
}

export function draftFromSettings(settings: QuoteMessageSettings): QuoteDraft {
  return {
    text: toDisplay(settings.body),
    signOff: settings.signOffWithAgentName,
    days: String(settings.linkDays),
  };
}

/** Stored (named placeholder) form of the typed text. */
export function storedBody(text: string): string {
  return fromDisplay(text);
}

/** Whole days from 1 to 90, or null when the box holds anything else. */
export function parseDays(days: string): number | null {
  const trimmed = days.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= LIMITS.linkDaysMin && value <= LIMITS.linkDaysMax ? value : null;
}

export function daysProblem(days: string): string | null {
  return parseDays(days) === null ? DAYS_ERROR : null;
}

/** Characters in the text a text message cannot carry, without repeats, at most five. */
export function unsafeCharacters(text: string): string[] {
  const found: string[] = [];
  for (const ch of text) {
    if (!isGsmSafe(ch) && !found.includes(ch)) found.push(ch);
    if (found.length === 5) break;
  }
  return found;
}

/** First problem with the message in plain words, or null when it can be saved. */
export function messageProblem(text: string): string | null {
  const stored = storedBody(text);
  if (stored.trim().length === 0) return "Write the message the client will get.";
  if (stored.length > QUOTE_MESSAGE_MAX) return `Keep the message to ${QUOTE_MESSAGE_MAX} characters or fewer.`;
  const odd = unsafeCharacters(stored);
  if (odd.length > 0) {
    return `A text message can't carry ${odd.map((c) => `"${c}"`).join(" ")}. Use plain letters, numbers and common punctuation.`;
  }
  const used = namedDetailsIn(stored);
  const notAllowed = used.find((key) => !QUOTE_DETAIL_KEYS.includes(key));
  if (notAllowed) return `{${DETAIL_LABELS[notAllowed]}} can't be used in this message.`;
  if (!used.includes("quote_link")) return "The message must include the quote link. Add it with the Quote link button.";
  return null;
}

export interface QuoteProblems {
  message: string | null;
  days: string | null;
}

export function draftProblems(draft: QuoteDraft): QuoteProblems {
  return { message: messageProblem(draft.text), days: daysProblem(draft.days) };
}

export function hasProblems(problems: QuoteProblems): boolean {
  return problems.message !== null || problems.days !== null;
}

/** Body to send to the server. Only call when there are no problems. */
export function toQuoteInput(draft: QuoteDraft): QuoteMessageInput {
  return {
    body: storedBody(draft.text),
    signOffWithAgentName: draft.signOff,
    linkDays: parseDays(draft.days) ?? LIMITS.linkDaysDefault,
  };
}

/** "123 of 480" counter figure: the stored text is what the server limits. */
export function messageLength(text: string): number {
  return storedBody(text).length;
}

/** Message as the client sees it: details filled with sample values, then the ending the server adds. */
export function previewText(text: string, signOff: boolean): string {
  const filled = storedBody(text).replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (whole, name: string) => {
    const key = QUOTE_DETAIL_KEYS.find((k) => k === name);
    return key ? SAMPLE_VALUES[key] : whole;
  });
  const ending = signOff ? `${SAMPLE_VALUES.agent_name}, ${SAMPLE_VALUES.agency_name}` : SAMPLE_VALUES.agency_name;
  return `${filled} - ${ending}`;
}

/** Puts a detail's display label ({First name}) in the text at the cursor. */
export function insertQuoteDetail(text: string, cursor: number, key: MessageDetailKey): { text: string; cursor: number } {
  const token = `{${DETAIL_LABELS[key]}}`;
  const at = Math.max(0, Math.min(cursor, text.length));
  return { text: text.slice(0, at) + token + text.slice(at), cursor: at + token.length };
}

/** The test sends the saved message, so an unsaved edit must be saved first. */
export function testBlockedReason(dirty: boolean, problems: QuoteProblems): string | null {
  if (hasProblems(problems)) return "Fix the message first.";
  if (dirty) return "Save your changes first. The test sends the saved message.";
  return null;
}

export interface WhatsappNote {
  templateName: string | null;
  text: string;
}

/** The wording of the WhatsApp box. */
export function whatsappNote(templateName: string | null): WhatsappNote {
  if (templateName) {
    return {
      templateName,
      text: "On WhatsApp the quote goes as your own message when the client has messaged you in the last 24 hours. After that it goes as the approved template",
    };
  }
  return {
    templateName: null,
    text: "On WhatsApp the quote goes as your own message when the client has messaged you in the last 24 hours. No template is chosen for after that, so the agent sends it from their own phone.",
  };
}
