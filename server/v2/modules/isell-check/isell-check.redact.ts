// Grok's free text (flags, deposit method) must never carry personal data into our database or our replies. The payload
// spec says "no names, dates of birth, emails or phone numbers"; this is the safety net for when Grok forgets. Names cannot
// be recognised by shape, so the instruction to Grok (tool descriptions, setup steps) covers those.

import { ISELL_LIMITS } from "@shared/isell-check/isell-check.contract";

export const EMAIL_REMOVED = "[email removed]";
export const DATE_REMOVED = "[date removed]";
export const NUMBER_REMOVED = "[number removed]";

const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const MONTHS = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*";
const DATES: RegExp[] = [
  // 2001-10-15, 2001/10/15, 2001.10.15
  /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g,
  // 15/10/2001, 15-10-01, 5.3.99
  /\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g,
  // 15 October 2001, 15th Oct 01, 15 Oct. 2001
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTHS}\\.?,?\\s+\\d{2,4}\\b`, "gi"),
  // October 15, 2001 / Oct 15th 2001
  new RegExp(`\\b${MONTHS}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{2,4}\\b`, "gi"),
];
// A run of 9 or more characters made of digits and the usual phone separators, optionally starting with +.
const PHONE = /\+?\(?\d[\d\s().-]{7,}\d/g;

/** The text with emails, dates and phone-like digit runs replaced by a marker. Money (1,285.08) and HAY refs are left alone. */
export function redactPersonalData(text: string): string {
  let out = text.replace(EMAIL, EMAIL_REMOVED);
  for (const re of DATES) out = out.replace(re, DATE_REMOVED);
  return out.replace(PHONE, NUMBER_REMOVED);
}

const MAX_FLAGS = ISELL_LIMITS.maxFlags;
const MAX_FLAG_CHARS = ISELL_LIMITS.maxFlagLength;

/** Grok's flags as we keep them: trimmed, redacted, cut to 200 characters, empties dropped, at most 20. */
export function cleanFlags(flags: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of flags) {
    const text = redactPersonalData(raw.trim()).slice(0, MAX_FLAG_CHARS).trim();
    if (text) out.push(text);
    if (out.length >= MAX_FLAGS) break;
  }
  return out;
}
