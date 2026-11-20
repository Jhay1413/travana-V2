// Shared "does the page actually say this?" helpers. PURE: no I/O, no AI.
// Used by the AI verifiers (flight legs, itinerary) and by the AI field
// fallback: a model value is only trusted when it can be traced back to the
// page text with these checks.

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS: readonly (readonly string[])[] = [
  ['jan', 'january'],
  ['feb', 'february'],
  ['mar', 'march'],
  ['apr', 'april'],
  ['may'],
  ['jun', 'june'],
  ['jul', 'july'],
  ['aug', 'august'],
  ['sep', 'sept', 'september'],
  ['oct', 'october'],
  ['nov', 'november'],
  ['dec', 'december'],
];

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// True when the (whitespace-collapsed) text states this calendar date in any
// common UK form: ISO, 12/05/2027, 12 May 2027, Wed 12 May, 12th May, May 12.
// A day+month match that has a 4-digit year right after it must carry THIS
// leg's year ("12 May 2026" does not vouch for 2027-05-12); a year-less
// "Wed 12 May" is accepted.
export function dateAppearsIn(flat: string, iso: string): boolean {
  const m = ISO_DATE_RE.exec(iso);
  if (!m) return false;
  const year = m[1];
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (flat.includes(iso)) return true;

  const d = `0?${day}`;
  if (new RegExp(`\\b${d}[/.-]0?${month}[/.-](?:${year}|${year.slice(2)})\\b`).test(flat)) return true;

  const monthNames = (MONTHS[month - 1] ?? []).map(escapeRe).join('|');
  const named = [
    new RegExp(`\\b${d}(?:st|nd|rd|th)?\\s+(?:${monthNames})\\b`, 'gi'),
    new RegExp(`\\b(?:${monthNames})\\.?\\s+${d}(?:st|nd|rd|th)?\\b`, 'gi'),
  ];
  for (const re of named) {
    for (const hit of flat.matchAll(re)) {
      const after = flat.slice((hit.index ?? 0) + hit[0].length, (hit.index ?? 0) + hit[0].length + 15);
      const nearYear = /\b(?:19|20)\d{2}\b/.exec(after)?.[0];
      if (!nearYear || nearYear === year) return true;
    }
  }
  return false;
}

/**
 * Case-insensitive, whitespace-collapsed whole-phrase match. Unicode aware: the
 * name must not sit inside a longer word ("rome" is not in "Jerome"; accented
 * letters count as letters). Empty names never match.
 */
export function nameAppears(haystack: string, name: string): boolean {
  const n = name.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!n) return false;
  const flatLower = haystack.replace(/\s+/g, ' ').toLowerCase();
  return new RegExp(`(?<!\\p{L})${escapeRe(n)}(?!\\p{L})`, 'u').test(flatLower);
}

/**
 * UK-format money -> number. Strips currency symbols, "GBP", "pp"/"per person",
 * thousands commas and whitespace. Null unless exactly one amount is present
 * (a range such as "from £1,200 to £1,500" is ambiguous) with at most 2 decimals.
 */
export function parseMoneyEvidence(s: string): number | null {
  const cleaned = s
    .replace(/per\s+person/gi, ' ')
    .replace(/\bpp\b|(?<=\d)pp\b/gi, ' ')
    .replace(/\bGBP\b/gi, ' ')
    .replace(/[£$€]/g, ' ');
  const tokens = cleaned.match(/\d[\d,]*(?:\.\d+)?/g);
  if (!tokens || tokens.length !== 1) return null;
  const token = tokens[0];
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(token)) return null;
  const n = Number(token.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Same grammar as the title/body nights check in extraction.validate.ts
// ("7 nights", "7-night"), plus the "nts" abbreviation.
const NIGHTS_EVIDENCE_RE = /\b(\d{1,2})[-\s]?(?:nights?|nts?)\b/i;

/** Integer night count from wording like "7 nights", "7-night", "7 nts"; null otherwise. */
export function nightsFromEvidence(s: string): number | null {
  const m = NIGHTS_EVIDENCE_RE.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  return n > 0 && n < 100 ? n : null;
}
