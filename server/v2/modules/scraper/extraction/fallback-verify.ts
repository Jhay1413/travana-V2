import { BOARD_BASIS_CANONICAL, BOARD_BASIS_VOCAB } from './extraction.interpreter';
import { isIsoDateInBookingWindow, looksLikeProse } from './extraction.validate';
import type { FallbackField } from './fallback-plan';
import { lineAt, moneyContextReject } from './fallback-money';
export { PERSON_MARKERS, TOTAL_LABELS } from './fallback-money';
import { dateAppearsIn, escapeRe, nameAppears, nightsFromEvidence, parseMoneyEvidence } from './value-evidence';

// Verifier for AI-read scalar fields (extraction-fallback-ai.service.ts). PURE.
// The model is trusted for NOTHING it cannot show: every value must be backed by
// evidence that appears, as a whole token, in the PAGE TEXT segments of the slice
// that was sent (never in the prompt scaffolding, never across a segment
// boundary), and then pass a per-kind check. Anything that fails is dropped
// silently (listed in `rejected` with a reason code; never any page content).
//
// MONEY is deliberately conservative: a price must carry a positive label on the
// page (a total label for sales_price, a per-person marker for price_per_person)
// in the context attributed to ITS amount, and no veto word. An unlabelled price
// stays blank rather than being guessed.

export interface RawFallbackField {
  value: string | number;
  evidence: string;
}
export type RawFallbackFields = Partial<Record<FallbackField, RawFallbackField | null>>;

export type RejectReason =
  | 'no_evidence'
  | 'evidence_not_in_slice'
  | 'evidence_boundary'
  | 'money_no_token'
  | 'money_currency'
  | 'money_mismatch'
  | 'money_range'
  | 'money_context'
  | 'money_no_total_label'
  | 'money_not_per_person'
  | 'date_not_iso'
  | 'date_multiple'
  | 'date_not_stated'
  | 'date_year_conflict'
  | 'date_year_unstated'
  | 'date_out_of_range'
  | 'nights_invalid'
  | 'nights_mismatch'
  | 'name_not_exact'
  | 'name_length'
  | 'name_scaffold'
  | 'name_not_whole_phrase'
  | 'name_prose'
  | 'board_not_vocab'
  | 'board_longer_term'
  | 'wrong_type';

export interface RejectedField {
  field: FallbackField;
  reason: RejectReason;
}

export interface VerifiedFallback {
  fields: Partial<Record<FallbackField, string | number>>;
  rejected: RejectedField[];
}

/** The slice's page text: one entry per segment, `segmentPaths` index-aligned (apiJson key path, context only). */
export interface VerifySource {
  segments: readonly string[];
  segmentPaths?: readonly (string | undefined)[];
}

const MONEY_FIELDS = new Set<FallbackField>(['sales_price', 'price_per_person']);

// ─── Money ───────────────────────────────────────────────────────────────────
// Label / marker / veto rules live in fallback-money.ts.
const MONEY_TOKEN_RE = /£\s?\d|\d\s?GBP\b|\bGBP\s?\d/i;
const FOREIGN_CURRENCY_RE = /[$€]|(?<!\p{L})(?:USD|EUR)(?!\p{L})/iu;
const SCAFFOLD_RE = /^(?:title|url|headings|text excerpts|flights|hidden text excerpts|data)$/i;
const MONEY_MAX = 500_000;
const CONTEXT_CHARS = 40;
const YEAR_LOOKAHEAD = 15;
const NAME_MIN = 2;
const NAME_MAX = 80;
const MAX_NIGHTS = 60;
const MAX_OCCURRENCES = 50;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function collapse(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

// ─── Segments ────────────────────────────────────────────────────────────────
interface Haystack {
  flat: string; // lines joined by one space (whitespace collapsed)
  lower: string;
  lineStarts: number[];
  lineLens: number[];
  path?: string; // apiJson key path (money context only, never evidence)
}

function prepare(segment: string, path?: string): Haystack {
  const lines = segment
    .split(/\r?\n/)
    .map(collapse)
    .filter(Boolean);
  const lineStarts: number[] = [];
  const lineLens: number[] = [];
  let at = 0;
  for (const l of lines) {
    lineStarts.push(at);
    lineLens.push(l.length);
    at += l.length + 1;
  }
  const flat = lines.join(' ');
  const lowered = flat.toLowerCase();
  return { flat, lower: lowered.length === flat.length ? lowered : flat, lineStarts, lineLens, path };
}

interface Occurrence {
  hay: Haystack;
  start: number;
  end: number;
  // Raw same-line text around the evidence (<= CONTEXT_CHARS each side).
  before: string;
  after: string;
}

const WORD_CHAR_RE = /[\p{L}\p{N}]/u;
const NUMERIC_EDGE_BEFORE_RE = /[\d£$€.,]/;

// Occurrences of `evidenceLower` that stand alone as a token. An occurrence inside a
// longer word or number ("2 May 2027" inside "12 May 2027", "£1" inside "£1,200",
// "11,200 GBP" for "1,200 GBP") does not count.
function boundedOccurrences(hays: readonly Haystack[], evidenceLower: string, rawFound: { value: boolean }): Occurrence[] {
  const out: Occurrence[] = [];
  const first = evidenceLower[0];
  const last = evidenceLower[evidenceLower.length - 1];
  const startsNumeric = /[\d£$€]/.test(first);
  const endsDigit = /\d/.test(last);
  for (const h of hays) {
    let from = 0;
    while (out.length < MAX_OCCURRENCES) {
      const at = h.lower.indexOf(evidenceLower, from);
      if (at === -1) break;
      from = at + 1;
      rawFound.value = true;
      const end = at + evidenceLower.length;
      const prev = at > 0 ? h.lower[at - 1] : '';
      const next = end < h.lower.length ? h.lower[end] : '';
      if (prev && WORD_CHAR_RE.test(prev)) continue;
      if (next && WORD_CHAR_RE.test(next)) continue;
      if (startsNumeric && prev && NUMERIC_EDGE_BEFORE_RE.test(prev)) continue;
      if (endsDigit && /^[.,]?\d/.test(h.lower.slice(end, end + 2))) continue;
      const startLine = lineAt(h, at);
      const endLine = lineAt(h, Math.max(at, end - 1));
      const lineStart = h.lineStarts[startLine];
      const lineEnd = h.lineStarts[endLine] + h.lineLens[endLine];
      out.push({
        hay: h,
        start: at,
        end,
        before: h.flat.slice(Math.max(lineStart, at - CONTEXT_CHARS), at),
        after: h.flat.slice(end, Math.min(lineEnd, end + CONTEXT_CHARS)),
      });
    }
  }
  return out;
}

type Check = { ok: true; value: string | number } | { ok: false; reason: RejectReason };
const fail = (reason: RejectReason): Check => ({ ok: false, reason });
const pass = (value: string | number): Check => ({ ok: true, value });

function checkMoney(field: FallbackField, raw: RawFallbackField, evidence: string, occs: readonly Occurrence[]): Check {
  const value = typeof raw.value === 'number' ? raw.value : Number(String(raw.value).replace(/[£,\s]/g, ''));
  if (!Number.isFinite(value)) return fail('wrong_type');
  if (FOREIGN_CURRENCY_RE.test(evidence)) return fail('money_currency');
  if (!MONEY_TOKEN_RE.test(evidence)) return fail('money_no_token');
  const parsed = parseMoneyEvidence(evidence);
  if (parsed == null || Math.abs(parsed - value) > 0.005) return fail('money_mismatch');
  if (!(value > 0 && value < MONEY_MAX)) return fail('money_range');

  // Every occurrence must be clean, otherwise the amount is ambiguous.
  for (const o of occs) {
    if (FOREIGN_CURRENCY_RE.test(`${o.before} ${o.after}`)) return fail('money_currency');
    const reject = moneyContextReject(field, o);
    if (reject) return fail(reject);
  }
  return pass(Math.round(value * 100) / 100);
}

// ─── Dates ───────────────────────────────────────────────────────────────────
// Earliest year that puts month/day on or after yesterday (UTC calendar days).
function earliestYear(month: number, day: number, now: Date): number {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const floor = today - MS_PER_DAY;
  for (let y = now.getUTCFullYear(); y <= now.getUTCFullYear() + 2; y++) {
    if (Date.UTC(y, month - 1, day) >= floor) return y;
  }
  return now.getUTCFullYear() + 3;
}

const FOUR_DIGIT_YEAR_RE = /\b(?:19|20)\d{2}\b/;
const MONTH_NAMES =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

// How many calendar dates the evidence states. More than one is ambiguous: a year
// belonging to the other date must never vouch for this one.
function countDates(evidence: string): number {
  let rest = evidence;
  let n = 0;
  const strip = (re: RegExp): void => {
    rest = rest.replace(re, () => {
      n++;
      return ' ';
    });
  };
  strip(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/g);
  strip(/(?<!\d)\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}(?!\d)/g);
  strip(new RegExp(`(?<!\\d)\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH_NAMES}\\b`, 'gi'));
  strip(new RegExp(`\\b${MONTH_NAMES}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?!\\d)`, 'gi'));
  return n;
}

function checkDate(raw: RawFallbackField, evidence: string, occs: readonly Occurrence[], now: Date): Check {
  const value = String(raw.value).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return fail('date_not_iso');
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const real = new Date(Date.UTC(year, month - 1, day));
  if (real.getUTCFullYear() !== year || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day) return fail('date_not_iso');
  if (countDates(evidence) > 1) return fail('date_multiple');
  if (!dateAppearsIn(evidence, value)) return fail('date_not_stated');

  // A 4-digit year printed in or right after the evidence must be this value's year.
  // (The evidence states exactly one date, so any year in it belongs to that date.)
  const evidenceYears = evidence.match(new RegExp(FOUR_DIGIT_YEAR_RE.source, 'g')) ?? [];
  if (evidenceYears.some((y) => y !== m[1])) return fail('date_year_conflict');
  let yearStated = evidenceYears.length > 0 || /\d{1,2}[/.-]\d{1,2}[/.-]\d{2}\b/.test(evidence);
  for (const o of occs) {
    const near = FOUR_DIGIT_YEAR_RE.exec(o.after.slice(0, YEAR_LOOKAHEAD))?.[0];
    if (near) {
      if (near !== m[1]) return fail('date_year_conflict');
      yearStated = true;
    }
  }
  // No year printed anywhere near it: the only year we will infer is the earliest
  // one that puts the date on/after yesterday.
  if (!yearStated && year !== earliestYear(month, day, now)) return fail('date_year_unstated');
  if (!isIsoDateInBookingWindow(value, now)) return fail('date_out_of_range');
  return pass(value);
}

// ─── Nights, board, names ────────────────────────────────────────────────────
function checkNights(raw: RawFallbackField, evidence: string): Check {
  const value = typeof raw.value === 'number' ? raw.value : Number(raw.value);
  if (!Number.isInteger(value) || value < 1 || value > MAX_NIGHTS) return fail('nights_invalid');
  if (nightsFromEvidence(evidence) !== value) return fail('nights_mismatch');
  return pass(value);
}

function checkBoard(raw: RawFallbackField, evidence: string, occs: readonly Occurrence[]): Check {
  const value = collapse(String(raw.value)).toLowerCase();
  const evLower = evidence.toLowerCase();
  // Longest match wins: the vocabulary lists "Half Board Plus" before "Half Board".
  const term = BOARD_BASIS_VOCAB.find((t) => evLower.includes(t.toLowerCase()));
  if (!term) return fail('board_not_vocab');
  const canonical = BOARD_BASIS_CANONICAL[term] ?? term;
  if (value !== term.toLowerCase() && value !== canonical.toLowerCase()) return fail('board_not_vocab');
  // "Half Board" printed as "Half Board Plus" is a different board basis.
  if (!/plus\s*$/i.test(term) && occs.some((o) => /^\s*plus(?!\p{L})/iu.test(o.after))) return fail('board_longer_term');
  return pass(canonical);
}

// The value's own whole-phrase occurrence inside ONE page-text segment (boundary rule of nameAppears), as printed.
function printedOccurrence(hays: readonly Haystack[], value: string): string | null {
  const re = new RegExp('(?<!\\p{L})' + escapeRe(value) + '(?!\\p{L})', 'iu');
  for (const h of hays) {
    const m = re.exec(h.flat);
    if (m) return m[0];
  }
  return null;
}

function checkName(raw: RawFallbackField, occs: readonly Occurrence[], allText: string, hays: readonly Haystack[], evidence: string): Check {
  const value = collapse(String(raw.value));
  if (value.length < NAME_MIN || value.length > NAME_MAX) return fail('name_length');
  if (SCAFFOLD_RE.test(value)) return fail('name_scaffold');
  const o = occs[0];
  let printed = o.hay.flat.slice(o.start, o.end);
  if (value.toLowerCase() !== printed.toLowerCase()) {
    // The model quoted a longer stretch than the name ("Marella Discovery 2 The adults-only ..."). Accept the
    // value when the evidence contains it as a whole phrase AND the page prints the value itself as a whole
    // phrase inside a single segment: that occurrence becomes the evidence.
    const own = nameAppears(evidence, value) ? printedOccurrence(hays, value) : null;
    if (own === null) return fail('name_not_exact');
    printed = own;
  } else if (!occs.some((x) => nameAppears(x.hay.flat, value))) return fail('name_not_whole_phrase');
  if (looksLikeProse(value, allText)) return fail('name_prose');
  // The page's own casing, not the model's.
  return pass(printed);
}

/**
 * `source` is the slice's page-text segments (FallbackSlice). A plain string, or an
 * array of strings, is treated as page text with no apiJson paths.
 */
export function verifyFallbackFields(raw: RawFallbackFields, source: string | readonly string[] | VerifySource, now: Date = new Date()): VerifiedFallback {
  const fields: VerifiedFallback['fields'] = {};
  const rejected: RejectedField[] = [];
  const spec: VerifySource = typeof source === 'string' ? { segments: [source] } : 'segments' in source ? source : { segments: source };
  const hays = spec.segments.map((s, i) => prepare(s, spec.segmentPaths?.[i])).filter((h) => h.flat.length > 0);
  const allText = hays.map((h) => h.flat).join(' ');

  for (const key of Object.keys(raw) as FallbackField[]) {
    const entry = raw[key];
    if (!entry) continue; // null = "not stated", not a rejection
    const evidence = collapse(String(entry.evidence ?? ''));
    if (!evidence) {
      rejected.push({ field: key, reason: 'no_evidence' });
      continue;
    }
    const seen = { value: false };
    const occs = boundedOccurrences(hays, evidence.toLowerCase(), seen);
    if (occs.length === 0) {
      rejected.push({ field: key, reason: seen.value ? 'evidence_boundary' : 'evidence_not_in_slice' });
      continue;
    }

    let result: Check;
    if (MONEY_FIELDS.has(key)) result = checkMoney(key, entry, evidence, occs);
    else if (key === 'travel_date') result = checkDate(entry, evidence, occs, now);
    else if (key === 'no_of_nights') result = checkNights(entry, evidence);
    else if (key === 'board_basis') result = checkBoard(entry, evidence, occs);
    else result = checkName(entry, occs, allText, hays, evidence);

    if (result.ok) fields[key] = result.value;
    else rejected.push({ field: key, reason: result.reason });
  }
  return { fields, rejected };
}
