import type { ExtractionSpec, FieldRule } from './extraction.types';
import { BOARD_BASIS_CANONICAL, BOARD_BASIS_VOCAB, runExtractionSpec } from './extraction.interpreter';
import { deriveSpecFromPicks, type PickedField } from './picker-spec';
import { CRUISE_FALLBACK_FIELDS, HOLIDAY_FALLBACK_FIELDS } from './fallback-plan';
import { PERSON_MARKERS, TOTAL_LABELS } from './fallback-money';

// Server-side repair-candidate derivation. PURE: no I/O, no AI. RECORD-ONLY groundwork:
// nothing here changes what an import returns or what `config.extraction` holds.
//
// A verified AI read gives us a value AND the page text that proves it. We locate that
// evidence in the capture's text, synthesise the pick a human would have made, and let
// the existing deriveSpecFromPicks (which re-verifies every rule against the page) propose
// a rule. Only durable strategies are accepted and a candidate must hold NO page value:
// the whole config is readable by every tenant.

// The interpreter reads only this much of `text`; a rule cannot run past it.
export const INTERPRETER_TEXT_LIMIT = 40_000;

const ALLOWED_STRATEGIES = new Set(['label-anchored', 'inline-label', 'label-after', 'url-param', 'title-prefix', 'title-segment', 'heading-position']);
const MONEY_FIELDS: readonly string[] = ['sales_price', 'price_per_person'];
const CRUISE_ONLY_FIELDS = new Set<string>(CRUISE_FALLBACK_FIELDS.filter((f) => !(HOLIDAY_FALLBACK_FIELDS as readonly string[]).includes(f)));
const REPAIRABLE_FIELDS = new Set<string>([...HOLIDAY_FALLBACK_FIELDS, ...CRUISE_FALLBACK_FIELDS]);
const NUMERIC_FIELDS = new Set<string>(['sales_price', 'price_per_person', 'no_of_nights']);

export function isRepairableField(field: string): boolean {
  return REPAIRABLE_FIELDS.has(field);
}

export interface RepairCapture {
  url: string;
  title: string;
  text: string;
  headings?: string[];
  flightsText?: string;
  deepText?: string;
}

export interface RepairCandidateRule {
  rule: FieldRule;
  strategy: string;
}

const MONEY_TOKEN_RE = /£\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?GBP/i;
const MONTHS = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_TOKEN_RE = new RegExp(
  `\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTHS}\\.?(?:,?\\s+\\d{4})?|${MONTHS}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?`,
  'i',
);

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collapse(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

// First place the evidence appears in `text`, whitespace-insensitive and case-insensitive
// (the verifier matched it that way). Null when absent or when it does not END inside the
// interpreter's window.
function locateEvidence(evidence: string, text: string): { start: number; end: number } | null {
  const tokens = collapse(evidence).split(' ').filter(Boolean);
  if (tokens.length === 0) return null;
  const re = new RegExp(tokens.map(escapeRe).join('\\s+'), 'i');
  const m = re.exec(text);
  if (!m) return null;
  const end = m.index + m[0].length;
  if (end > INTERPRETER_TEXT_LIMIT) return null;
  return { start: m.index, end };
}

// The value-bearing part of the evidence span, as the page prints it.
function valueWithin(field: string, span: string): { offset: number; value: string } | null {
  const pick = (re: RegExp): { offset: number; value: string } | null => {
    const m = re.exec(span);
    return m ? { offset: m.index, value: m[0] } : null;
  };
  if (MONEY_FIELDS.includes(field)) {
    // "Total Price £1151.60" printed on ONE line: the element text a person would pick is the whole line, which is
    // what the picker's inline-label strategy anchors on (a bare "£1151.60" has no stable neighbour on such pages).
    // The label still has to pass the lexicon / total-label checks later; no amount ever reaches a stored rule.
    const token = MONEY_TOKEN_RE.exec(span);
    if (token && !span.includes('\n') && token.index > 0 && /\p{L}/u.test(span.slice(0, token.index))) {
      const rest = span.slice(token.index + token[0].length);
      if (!MONEY_TOKEN_RE.test(rest)) {
        const value = span.trim();
        return { offset: span.indexOf(value), value };
      }
    }
    return pick(MONEY_TOKEN_RE);
  }
  if (field === 'travel_date') return pick(DATE_TOKEN_RE);
  if (field === 'no_of_nights') return pick(/\d+\s*(?:nights?|n)\b/i) ?? pick(/\d+/);
  if (field === 'board_basis') {
    const lower = span.toLowerCase();
    for (const term of BOARD_BASIS_VOCAB) {
      const at = lower.indexOf(term.toLowerCase());
      if (at >= 0) return { offset: at, value: span.slice(at, at + term.length) };
    }
    return null;
  }
  const value = span.trim();
  return value ? { offset: span.indexOf(value), value } : null;
}

/**
 * Server-side equivalent of the bookmarklet's locateInText: builds the pick a human would
 * have made for this field. Succeeds only when the evidence lies entirely within the first
 * 40,000 characters of `text`. tag / ancestorTags / siblingIndex are not known server-side
 * (deriveSpecFromPicks never reads them) and are sent empty.
 */
export function synthesisePick(field: string, evidence: string, text: string): PickedField | null {
  const span = locateEvidence(evidence, text);
  if (!span) return null;
  const within = valueWithin(field, text.slice(span.start, span.end));
  if (!within || !within.value) return null;
  const textIndex = span.start + within.offset;

  const positions: number[] = [];
  for (let from = 0; ; ) {
    const at = text.indexOf(within.value, from);
    if (at < 0) break;
    positions.push(at);
    from = at + Math.max(within.value.length, 1);
  }
  const occurrenceIndex = positions.indexOf(textIndex);
  if (occurrenceIndex < 0) return null;

  const lines = text.split('\n');
  let lineIndex = -1;
  let running = 0;
  for (let li = 0; li < lines.length; li++) {
    if (textIndex >= running && textIndex <= running + lines[li].length) {
      lineIndex = li;
      break;
    }
    running += lines[li].length + 1;
  }
  if (lineIndex < 0) return null;

  const linesBefore: string[] = [];
  for (let b = lineIndex - 1; b >= 0 && linesBefore.length < 3; b--) {
    if (lines[b].trim()) linesBefore.unshift(lines[b].trim());
  }
  const linesAfter: string[] = [];
  for (let a = lineIndex + 1; a < lines.length && linesAfter.length < 2; a++) {
    if (lines[a].trim()) linesAfter.push(lines[a].trim());
  }

  return {
    field,
    value: within.value,
    textIndex,
    lineIndex,
    linesBefore,
    linesAfter,
    occurrenceIndex,
    occurrenceCount: positions.length,
    tag: '',
    ancestorTags: [],
    siblingIndex: -1,
  };
}

// ─── Comparing a rule's output to the verified AI value ──────────────────────
function normName(v: unknown): string {
  return collapse(String(v ?? '')).toLowerCase();
}

// "Bed & Breakfast" and "Bed and Breakfast" are one board basis: canonicalise with the interpreter's vocabulary.
function canonBoard(v: unknown): string {
  const n = normName(v);
  for (const [term, canonical] of Object.entries(BOARD_BASIS_CANONICAL)) if (normName(term) === n) return normName(canonical);
  return n;
}

function sameValue(field: string, got: unknown, want: string | number): boolean {
  if (got === undefined || got === null || got === '') return false;
  if (NUMERIC_FIELDS.has(field)) {
    const a = typeof got === 'number' ? got : Number(String(got).replace(/[£,\s]/g, ''));
    const b = typeof want === 'number' ? want : Number(String(want).replace(/[£,\s]/g, ''));
    return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.005;
  }
  if (field === 'travel_date') return String(got).trim().slice(0, 10) === String(want).trim().slice(0, 10);
  if (field === 'board_basis') return canonBoard(got) === canonBoard(want);
  return normName(got) === normName(want);
}

const NEVER_MATCHES: FieldRule = { from: 'text', regex: '(?!)', group: 1 };

function runOneField(rule: FieldRule, field: string, capture: RepairCapture): unknown {
  const spec: ExtractionSpec = {
    version: 1,
    fields: { [field]: rule },
    ...(CRUISE_ONLY_FIELDS.has(field) ? { packageType: 'cruise' as const } : {}),
  };
  const quote = runExtractionSpec(
    spec,
    { title: capture.title, text: capture.text, url: capture.url, headings: capture.headings, flightsText: capture.flightsText, deepText: capture.deepText },
    new Date().toISOString(),
  );
  return (quote as unknown as Record<string, unknown>)[field];
}

export type MatchOutcome = 'confirm' | 'miss' | 'inconclusive';

/**
 * Runs the candidate as a one-field spec through the interpreter on this capture and
 * compares its output with the verified AI value. 'inconclusive' = the interpreter yields
 * the AI value even with NO rule (it has its own fallback, e.g. nights from the URL), so the
 * candidate is not proven by this read; callers record neither a confirmation nor a miss.
 */
export function matchCandidate(candidateRule: FieldRule, field: string, capture: RepairCapture, aiValue: string | number): MatchOutcome {
  try {
    if (!sameValue(field, runOneField(candidateRule, field, capture), aiValue)) return 'miss';
    return sameValue(field, runOneField(NEVER_MATCHES, field, capture), aiValue) ? 'inconclusive' : 'confirm';
  } catch {
    return 'inconclusive';
  }
}

// ─── Candidate hygiene ───────────────────────────────────────────────────────
// ALLOW-LIST: a stored rule may contain only words from a small, fixed, per-field label
// lexicon (plus a few connectors). A derived regex copies its anchor line verbatim, so
// anything not on the list (a passenger name, booking ref, hotel, airport) means the rule
// would carry page content into the tenant-readable config: no candidate is stored.
export const REPAIR_CONNECTORS: readonly string[] = ['your', 'the', 'of', 'for', 'and', 'a', 'an', 'no', 'number'];

const GEO_WORDS = ['resort', 'destination', 'location', 'country', 'region', 'area'];
const TOTAL_WORDS = ['total', 'grand', 'package', 'holiday', 'price', 'cost', 'amount', 'to', 'pay', 'adults', 'adult', 'people', 'guests', 'passengers'];

export const REPAIR_LEXICON: Readonly<Record<string, readonly string[]>> = {
  travel_date: ['departure', 'departing', 'depart', 'date', 'travel', 'start', 'check', 'in', 'from', 'outbound', 'sailing'],
  no_of_nights: ['nights', 'night', 'duration', 'stay', 'length'],
  accommodation: ['hotel', 'accommodation', 'property', 'stay', 'name'],
  board_basis: ['board', 'basis', 'meal', 'plan'],
  room_type: ['room', 'type', 'rooms'],
  resort: GEO_WORDS,
  destination: GEO_WORDS,
  country: GEO_WORDS,
  sales_price: TOTAL_WORDS,
  price_per_person: ['per', 'person', 'pp', 'price', 'each', 'adult'],
  cruise_line: ['cruise', 'line', 'operator'],
  ship_name: ['ship', 'vessel', 'cruise', 'name'],
  cruise_title: ['cruise', 'title', 'itinerary'],
  cabin_type: ['cabin', 'stateroom', 'type', 'grade'],
  embarkation: ['embark', 'embarkation', 'port', 'departs', 'from', 'departure'],
  debarkation: ['disembark', 'debarkation', 'port', 'returns', 'to', 'arrival'],
};

// Query-parameter NAMES a url-param rule may use (lower-cased, whole name or its words).
export const REPAIR_URL_PARAMS: Readonly<Record<string, readonly string[]>> = {
  travel_date: ['date', 'depdate', 'departuredate', 'departure_date', 'startdate', 'start_date', 'checkin', 'check_in', 'traveldate', 'sailingdate'],
  no_of_nights: ['nights', 'duration', 'numnights', 'num_nights', 'noofnights'],
};

const PROMO_SKIP_BOILERPLATE = '(?:(?:was|save|saving|rrp|from|now|previously|discount)\\b[^\\n]*\\n+\\s*){0,2}';

/**
 * The literal word tokens (lower-case) of a rule's string values, after removing regex
 * syntax: character classes, escapes, quantifiers, group openers and the generator's fixed
 * promo-skip boilerplate. Digits are tokens too, so a number is never "syntax".
 */
export const UNTERMINATED_CLASS_TOKEN = '\u0000unterminated-class';

// Single-pass scan of a regex source into the text it matches literally. A backslash escape of
// a class letter (s S d D w W b B n r t) is syntax; ANY other escaped char is a LITERAL (so
// "\[Mrs Jane Doe\]" yields its words). An unescaped "[" starts a real character class that is
// skipped to its unescaped "]"; an unterminated class yields the reject token.
function regexLiteralText(source: string): string {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === '\\') {
      const next = source[i + 1];
      if (next === undefined) {
        out += ' ';
        break;
      }
      out += /[sSdDwWbBnrt]/.test(next) ? ' ' : next;
      i += 2;
    } else if (c === '[') {
      let j = i + 1;
      while (j < source.length && source[j] !== ']') j += source[j] === '\\' ? 2 : 1;
      if (j >= source.length) return `${out} ${UNTERMINATED_CLASS_TOKEN}`;
      out += ' ';
      i = j + 1;
    } else if (c === '{') {
      const q = /^\{\d+(?:,\d*)?\}/.exec(source.slice(i));
      out += ' ';
      i += q ? q[0].length : 1;
    } else if (c === '(') {
      const g = /^\(\?(?:<?[=!]|:)/.exec(source.slice(i));
      out += ' ';
      i += g ? g[0].length : 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

export function literalTokens(rule: FieldRule): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(rule)) {
    if (typeof value !== 'string' || key === 'from' || key === 'transform' || key === 'origin' || key === 'strategy') continue;
    // The promo-skip alternation is removed only as the exact generated literal; page text can
    // never produce it because its parentheses would be escaped.
    const source = key === 'regex' ? regexLiteralText(value.split(PROMO_SKIP_BOILERPLATE).join(' ')) : value;
    const lowered = source.toLowerCase();
    out.push(...(lowered.match(/[\p{L}\p{N}]+/gu) ?? []));
    if (lowered.includes(UNTERMINATED_CLASS_TOKEN)) out.push(UNTERMINATED_CLASS_TOKEN);
  }
  return out;
}

const RULE_KEPT_KEYS = new Set(['from', 'regex', 'group', 'urlSegment', 'transform']);
// Provenance metadata the picker stamps; it is dropped (never stored), so it is tolerated here.
const RULE_DROPPED_KEYS = new Set(['origin', 'verifiedValue', 'strategy', 'pickedAt']);

/**
 * Keeps only from / regex / group / urlSegment / transform. A rule with any other key
 * (map, fallback, constants, jsonPath, joinAll ...) or a wrongly typed value is rejected
 * (null) rather than stripped, so a future key can never go unchecked.
 */
export function sanitiseRule(src: FieldRule): FieldRule | null {
  const rec = src as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    if (rec[key] === undefined) continue;
    if (!RULE_KEPT_KEYS.has(key) && !RULE_DROPPED_KEYS.has(key)) return null;
  }
  if (typeof src.regex !== 'string') return null;
  if (src.from !== undefined && typeof src.from !== 'string') return null;
  if (src.transform !== undefined && typeof src.transform !== 'string') return null;
  if (src.group !== undefined && typeof src.group !== 'number') return null;
  if (src.urlSegment !== undefined && typeof src.urlSegment !== 'number') return null;
  return {
    ...(src.from ? { from: src.from } : {}),
    regex: src.regex,
    ...(src.group !== undefined ? { group: src.group } : {}),
    ...(src.urlSegment !== undefined ? { urlSegment: src.urlSegment } : {}),
    ...(src.transform ? { transform: src.transform } : {}),
  };
}

// Every literal word must be on the field's lexicon (or a connector; url rules: or a known
// parameter name). Fields without a lexicon never get candidates.
export function lexiconOk(field: string, rule: FieldRule): boolean {
  const lexicon = REPAIR_LEXICON[field];
  if (!lexicon) return false;
  const allowed = new Set<string>(lexicon);
  if (rule.from === 'url') {
    for (const name of REPAIR_URL_PARAMS[field] ?? []) {
      allowed.add(name);
      for (const part of name.split('_')) allowed.add(part);
    }
  } else {
    for (const c of REPAIR_CONNECTORS) allowed.add(c);
  }
  return literalTokens(rule).every((t) => allowed.has(t));
}

function unescapeRegex(source: string): string {
  return collapse(source.replace(/\\(.)/g, '$1')).toLowerCase();
}

// A regex that embeds the value, the AI value, the capture host or any long number is
// carrying page content, not a label.
function embedsPageContent(regex: string, values: string[], host: string): boolean {
  const plain = unescapeRegex(regex);
  if (/\d{3,}/.test(plain)) return true;
  if (host && plain.includes(host.toLowerCase())) return true;
  return values.some((v) => {
    const n = normName(v);
    return n.length >= 3 && plain.includes(n);
  });
}

// The literal words before the first capture group and after the last one, with regex
// plumbing removed. Used to ask "is the label itself a total / per-person label?".
// Removes every non-capturing group (depth-aware) so only literal label text and capture
// groups remain.
function stripNonCapturing(regex: string): string {
  let out = '';
  let skipDepth = 0;
  for (let i = 0; i < regex.length; i++) {
    const ch = regex[i];
    if (ch === '\\') {
      if (skipDepth === 0) out += regex.slice(i, i + 2);
      i++;
      continue;
    }
    if (ch === '(') {
      if (skipDepth > 0 || regex[i + 1] === '?') {
        skipDepth++;
        continue;
      }
      out += ch;
      continue;
    }
    if (ch === ')' && skipDepth > 0) {
      skipDepth--;
      continue;
    }
    if (skipDepth === 0) out += ch;
  }
  return out;
}

function literalLabels(regex: string): { before: string; after: string } {
  const clean = (s: string): string =>
    collapse(
      s
        .replace(/\{\d+(?:,\d*)?\}/g, ' ')
        .replace(/\\[sSdDwW][*+?]?|\[[^\]]*\][*+?]?|\\n|\\t/g, ' ')
        .replace(/\^|\$/g, ' ')
        .replace(/\\(.)/g, '$1')
        .replace(/[?*+]/g, ''),
    );
  const flat = stripNonCapturing(regex);
  const firstOpen = flat.search(/(?<!\\)\(/);
  if (firstOpen < 0) return { before: clean(flat), after: '' };
  const lastClose = flat.lastIndexOf(')');
  return { before: clean(flat.slice(0, firstOpen)), after: lastClose > firstOpen ? clean(flat.slice(lastClose + 1)) : '' };
}

// A price rule must be anchored on a real total / per-person label, never on an arbitrary
// neighbouring line.
function moneyLabelOk(field: string, regex: string): boolean {
  const { before, after } = literalLabels(regex);
  const personMarked = PERSON_MARKERS.some((m) => m.re.test(before) || m.re.test(after));
  if (field === 'price_per_person') return personMarked;
  if (personMarked) return false;
  return TOTAL_LABELS.some((l) => (!!before && (l.before?.test(before) || l.above?.test(before))) || (!!after && !!l.after?.test(after)));
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/**
 * Derives a candidate replacement rule for `field` from a verified AI read, or null.
 * The returned rule holds only from / regex / group / urlSegment / transform plus
 * origin 'ai-repaired' — no verifiedValue, no page value.
 */
export function deriveRepairCandidate(args: {
  field: string;
  evidence: string;
  aiValue: string | number;
  capture: RepairCapture;
}): RepairCandidateRule | null {
  const { field, evidence, aiValue, capture } = args;
  if (!isRepairableField(field)) return null;
  const pick = synthesisePick(field, evidence, capture.text);
  if (!pick) return null;
  // A following inline-labelled line (e.g. "Total price £...") outranks the field's own label in
  // deriveSpecFromPicks; when that anchor is not on the field's lexicon, retry using only the
  // lines BEFORE the value so the field's own label can be found.
  return fromPick(pick, field, aiValue, capture) ?? fromPick({ ...pick, linesAfter: [] }, field, aiValue, capture);
}

function fromPick(pick: PickedField, field: string, aiValue: string | number, capture: RepairCapture): RepairCandidateRule | null {
  const { derived } = deriveSpecFromPicks([pick], {
    url: capture.url,
    title: capture.title,
    text: capture.text,
    headings: capture.headings,
  });
  const winner = derived.find((d) => d.field === field);
  if (!winner || !ALLOWED_STRATEGIES.has(winner.strategy) || (winner.confidence !== 'high' && winner.confidence !== 'medium')) return null;

  const src = winner.rule;
  if (!src.regex) return null;
  if (embedsPageContent(src.regex, [pick.value, String(aiValue)], hostOf(capture.url))) return null;
  // An inline-label rule captures the WHOLE "Label £amount" line, so its label sits INSIDE the capture group; take the
  // group's parentheses off so the label is judged as a label (total / per-person) exactly like any other anchor.
  const labelRegex = winner.strategy === 'inline-label' ? src.regex.replace(/^(\(\?:\^\|\\n\)\[ \\t\]\*)\(/, '$1').replace(/\[ \\t\]\*:\?\[ \\t\]\*(?:[£$€]\[ \\t\]\*)?\\d\[\^\\n\]\*\)$/, '') : src.regex;
  if (MONEY_FIELDS.includes(field) && !moneyLabelOk(field, labelRegex)) return null;

  const clean = sanitiseRule(src);
  if (!clean) return null;
  const rule: FieldRule = {
    ...clean,
    ...(!clean.transform && NUMERIC_FIELDS.has(field) ? { transform: 'number' as const } : {}),
    origin: 'ai-repaired',
    strategy: winner.strategy,
  };
  // Allow-list on the SANITISED rule (only whitelisted keys, no verifiedValue).
  if (!lexiconOk(field, rule)) return null;
  if (matchCandidate(rule, field, capture, aiValue) !== 'confirm') return null;
  return { rule, strategy: winner.strategy };
}

/**
 * Fields worth recording a candidate for on this import: AI-filled (post-revert), planned
 * (so the current rule really failed on this page), scalar and in fallback scope. A hand-picked
 * rule is never replaced, but when it resolved EMPTY here (it is planned: a non-empty pick is
 * protected and never planned) a candidate may be recorded to sit BEHIND it as a backup, unless
 * it already has one. Never the itinerary, never flights.
 */
export function eligibleRepairFields(aiFilled: readonly string[], planned: readonly string[], spec: ExtractionSpec): string[] {
  return aiFilled.filter((f) => {
    if (!isRepairableField(f) || !planned.includes(f)) return false;
    const live = spec.fields?.[f];
    return live?.origin !== 'picked' || !live.backup;
  });
}

// ─── Fresh system validation before a candidate goes live ───────────────────
// Stored candidates and counts can be hand-edited (admin JSON editor), so nothing stored is
// trusted: the rule is re-checked from scratch against THIS capture.
export type PromotionRefusal =
  | 'rule_invalid'
  | 'not_lexicon'
  | 'money_label_weak'
  | 'no_confirm'
  | 'field_mismatch'
  | 'other_field_changed'
  | 'new_validation_issue'
  | 'pick_not_empty'
  | 'backup_exists';

/** One full run of a spec over the capture: the quote plus the validation issues it raised. */
export interface SpecRun {
  quote: Record<string, unknown>;
  issues: { code: string; field?: string }[];
}

// Keys that legitimately follow another field (the interpreter mirrors the travel date).
const FOLLOWS_FIELD: Readonly<Record<string, readonly string[]>> = {
  travel_date: ['check_in_date_time', 'cruise_date'],
  // The quote title falls back to the hotel / cruise name; the geography chain carries a level down; the total falls back to per-person x party.
  accommodation: ['quote_title'],
  cruise_title: ['quote_title'],
  ship_name: ['quote_title'],
  country: ['destination', 'resort'],
  destination: ['resort'],
  price_per_person: ['sales_price'],
};
const IGNORED_QUOTE_KEYS = new Set(['scraped_at']);
const TOTAL_TOKENS = ['total'];
const PER_PERSON_TOKENS = ['per', 'person', 'pp', 'each'];

function isEmptyValue(v: unknown): boolean {
  return v === undefined || v === null || v === '' || v === 0;
}

function issueKey(i: { code: string; field?: string }): string {
  return `${i.code}|${i.field ?? ''}`;
}

export function validateForPromotion(args: {
  field: string;
  storedRule: FieldRule;
  spec: ExtractionSpec;
  capture: RepairCapture;
  aiValue: string | number;
  run: (spec: ExtractionSpec) => SpecRun;
  // The rule would be attached as `backup` behind the live PICKED rule (which is never modified or replaced).
  asBackup?: boolean;
}): { ok: true; rule: FieldRule } | { ok: false; reason: PromotionRefusal } {
  const { field, storedRule, spec, capture, aiValue, run, asBackup } = args;
  const refuse = (reason: PromotionRefusal): { ok: false; reason: PromotionRefusal } => ({ ok: false, reason });
  if (!isRepairableField(field)) return refuse('rule_invalid');

  // (a) shape + allow-list, again, on what is stored.
  const clean = sanitiseRule(storedRule);
  if (!clean?.regex) return refuse('rule_invalid');
  try {
    new RegExp(clean.regex, 'i');
  } catch {
    return refuse('rule_invalid');
  }
  const rule: FieldRule = {
    ...clean,
    origin: 'ai-repaired',
    ...(typeof storedRule.strategy === 'string' ? { strategy: storedRule.strategy } : {}),
  };
  if (!lexiconOk(field, rule)) return refuse('not_lexicon');

  // (d) money: only an explicit total / per-person label is ever auto-promoted.
  if (MONEY_FIELDS.includes(field)) {
    const tokens = literalTokens(rule);
    const wanted = field === 'sales_price' ? TOTAL_TOKENS : PER_PERSON_TOKENS;
    if (!tokens.some((t) => wanted.includes(t))) return refuse('money_label_weak');
  }

  // (b) the rule reproduces the verified AI value on this capture.
  if (matchCandidate(rule, field, capture, aiValue) !== 'confirm') return refuse('no_confirm');

  // (c) swap ONLY this field in the full current spec: it must give the AI value, change
  // nothing else, and add no validation issue.
  const live = spec.fields?.[field];
  if (asBackup && (live?.origin !== 'picked' || live.backup)) return refuse(live?.backup ? 'backup_exists' : 'rule_invalid');
  const baseline = run(spec);
  // As a backup the pick is kept verbatim and the repair rides behind it; it must be the pick that is empty here.
  if (asBackup && !isEmptyValue(baseline.quote[field])) return refuse('pick_not_empty');
  const swapped = run({ ...spec, fields: { ...spec.fields, [field]: asBackup && live ? { ...live, backup: rule } : rule } });
  if (!sameValue(field, swapped.quote[field], aiValue)) return refuse('field_mismatch');
  const follows = new Set(FOLLOWS_FIELD[field] ?? []);
  for (const key of new Set([...Object.keys(baseline.quote), ...Object.keys(swapped.quote)])) {
    if (key === field || IGNORED_QUOTE_KEYS.has(key) || follows.has(key)) continue;
    if (JSON.stringify(baseline.quote[key]) !== JSON.stringify(swapped.quote[key])) return refuse('other_field_changed');
  }
  const known = new Set(baseline.issues.map(issueKey));
  if (swapped.issues.some((i) => !known.has(issueKey(i)))) return refuse('new_validation_issue');
  return { ok: true, rule };
}

/** Do two values for `field` agree, normalised exactly as matchCandidate compares them? */
export function valuesAgree(field: string, got: unknown, want: string | number): boolean {
  return sameValue(field, got, want);
}
