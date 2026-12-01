import type { ScrapedQuoteJson, ScrapedFlightJson, ScrapedTransferJson } from '../../easyjet/easyjet.types';
import type { ExtractionSpec, FieldRule, FieldTransform, FlightsSectionSpec } from './extraction.types';
import { normaliseClockTime } from './flight-legs.validate';
import { isDateLine, isTimeLine, parseItineraryDayRows } from './itinerary-day-rows';

// Fixed, trusted interpreter: applies a declarative ExtractionSpec to a captured
// DOM ({title, text, url}) and produces the ScraperJson the quote-form import
// consumes. Only runs the regexes/transforms the spec declares — no code eval.

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

// Exported because picker-spec.ts's `url-path-slug` strategy must replay this
// exact transform to verify a generated rule reproduces the picked value. It
// used to be copied there, which meant a change here silently broke that
// verification — one definition, no drift.
export function titleCaseSlug(s: string): string {
  return s
    .split(/[-\s]+/)
    .filter(Boolean)
    // Lower-case the tail so SHOUTED page text ("IN PRAGUE, CZECH REPUBLIC")
    // title-cases properly, not just URL slugs. A word that is ALREADY mixed
    // case is left alone, so "easyJet" or "McCarthy" survive.
    .map((w) => {
      const body = w === w.toUpperCase() ? w.slice(1).toLowerCase() : w.slice(1);
      return w.charAt(0).toUpperCase() + body;
    })
    .join(' ');
}

// Parse common date shapes into YYYY-MM-DD: "06 Sep 2026", "Sun 06 Sep 2026",
// "06-09-2026", "2026-09-06".
function parseDate(raw: string): string {
  // Drop ordinal suffixes ("14th Aug 2026") before matching — portals write
  // dates both ways and the day-month-year pattern below expects a bare number.
  const s = raw.trim().replace(/(\d{1,2})(st|nd|rd|th)\b/gi, '$1');
  let m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\s+(\d{4})/.exec(s);
  if (m) return `${m[3]}-${MONTHS[m[2].toLowerCase()] ?? '01'}-${m[1].padStart(2, '0')}`;
  // MONTH FIRST — "Jul 02, 2027", "July 2 2027" — how US portals write a date.
  // Tried after the day-first form above, which owns "9 May 2027", so the two
  // can't compete. Without this branch a month-first date parsed to nothing,
  // the field was discarded as un-ISO, and the sailing date silently fell back
  // to a URL parameter: Carnival's "sailDate=07022027" is MMDDYYYY, read there
  // as DDMMYYYY, which dated a 2 July sailing 7 February.
  m = /([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})/.exec(s);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${MONTHS[m[1].toLowerCase()]}-${m[2].padStart(2, '0')}`;
  // Compact 8-digit dates with no separators, as analytics blobs often carry
  // them (Jet2's dataLayer writes "06092026"). A plausible-looking leading year
  // is NOT enough to call it YYYYMMDD: "19092026" (19 Sep 2026) leads with
  // "1909" and would read as month 20 — which reached the DB as travel_date
  // "1909-20-26" and blew up the insert. Pick the ordering that is an actual
  // calendar date instead; only one of the two ever can be.
  m = /^(\d{8})$/.exec(s);
  if (m) {
    const d = m[1];
    const asYmd = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`; // YYYYMMDD
    const asDmy = `${d.slice(4, 8)}-${d.slice(2, 4)}-${d.slice(0, 2)}`; // DDMMYYYY
    if (isCalendarDate(asYmd)) return asYmd;
    if (isCalendarDate(asDmy)) return asDmy;
    return s;
  }
  return s;
}

// True only for a real YYYY-MM-DD day in a plausible year — "2026-02-30" and
// "1909-20-26" both fail, so neither can be handed on as a date.
function isCalendarDate(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (year < 1900 || year > 2100) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function applyTransform(value: string, transform?: FieldTransform): string | number {
  const v = (value ?? '').trim();
  switch (transform) {
    case 'number': {
      // A value counts as a number only if it IS one — optionally wrapped in a
      // currency symbol or a trailing unit — not merely because it contains
      // digits. Stripping every non-digit turns an occupancy string like
      // "A:02 C:00 I:00" into 20000, and a composite value silently becomes a
      // plausible-looking number. Returning 0 here is deliberate: isEmpty(0) is
      // true, so the rule falls through to its regex/DOM source instead.
      const cleaned = v.replace(/,/g, '');
      const m = /^[^\d-]*(-?\d+(?:\.\d+)?)[^\d]*$/.exec(cleaned);
      return m ? Number(m[1]) : 0;
    }
    case 'date':
      return parseDate(v);
    case 'titleCase':
      return titleCaseSlug(v);
    case 'lower':
      return v.toLowerCase();
    case 'upper':
      return v.toUpperCase();
    case 'trim':
    default:
      return v;
  }
}

function safeRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'i');
  } catch {
    return null;
  }
}

// Reads a dot/bracket path from a parsed JSON object, e.g. "offers[0].price".
function getByPath(obj: unknown, path: string): unknown {
  const parts = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);
  let cur: unknown = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

// Map keys compare case-insensitively with whitespace collapsed: portals print
// "Coach Transfers" / "COACH TRANSFERS" / "coach  transfers" for one thing, and a
// spec author writes the key once.
function mapKey(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

function finalize(raw: string, rule: FieldRule): string | number {
  let out = applyTransform(raw, rule.transform);
  if (rule.map && typeof out === 'string') {
    if (Object.prototype.hasOwnProperty.call(rule.map, out)) {
      out = rule.map[out];
    } else {
      const wanted = mapKey(out);
      const hit = Object.keys(rule.map).find((k) => mapKey(k) === wanted);
      if (hit !== undefined) out = rule.map[hit];
    }
  }
  return out;
}

function isEmpty(v: string | number): boolean {
  return v === '' || v === 0;
}

interface FieldCtx {
  title: string;
  text: string;
  url: string;
  apiJson?: unknown;
  imagesText?: string;
  headingsText?: string;
  deepText?: string;
}

// A rule with a `backup` (an auto-repair attached behind a hand-picked rule): the rule itself first; ONLY when
// it resolves empty the backup is tried (one level: a backup's own backup is ignored). The rule's static
// `fallback` stays the last resort, after both, so its meaning is unchanged.
function resolveFieldDetailed(rule: FieldRule, ctx: FieldCtx): { value: string | number; usedBackup: boolean } {
  const backup = rule.backup && typeof rule.backup === 'object' ? rule.backup : undefined;
  if (!backup) return { value: resolveOne(rule, ctx, true), usedBackup: false };
  const primary = resolveOne(rule, ctx, false);
  if (!isEmpty(primary)) return { value: primary, usedBackup: false };
  const { backup: _nested, ...flat } = backup;
  const fromBackup = resolveOne(flat, ctx, true);
  if (!isEmpty(fromBackup)) return { value: fromBackup, usedBackup: true };
  return { value: rule.fallback != null ? rule.fallback : primary, usedBackup: false };
}

function resolveField(rule: FieldRule, ctx: FieldCtx): string | number {
  return resolveFieldDetailed(rule, ctx).value;
}

function resolveOne(rule: FieldRule, ctx: FieldCtx, useFallback: boolean): string | number {
  // 1. API first: if the captured API JSON has this value, use it.
  if (rule.jsonPath && ctx.apiJson != null) {
    const v = getByPath(ctx.apiJson, rule.jsonPath);
    if (v != null && v !== '') {
      const out = finalize(String(v), rule);
      if (!isEmpty(out)) return out;
    }
  }

  // 2. DOM/text/title/url/images fallback (fills gaps the API didn't cover).
  let source: string;
  if (rule.from === 'title') source = ctx.title;
  else if (rule.from === 'images') source = ctx.imagesText ?? '';
  else if (rule.from === 'headings') source = ctx.headingsText ?? '';
  // The full DOM text, including collapsed/hidden nodes and open shadow
  // roots — unlike ctx.text (innerText), which excludes anything not
  // rendered. Absent unless the capture sent it (pre-deepText bookmarklet),
  // in which case this behaves exactly like an empty source always has.
  else if (rule.from === 'deepText') source = ctx.deepText ?? '';
  else if (rule.from === 'url') {
    if (rule.urlSegment != null) {
      let segs: string[] = [];
      try {
        segs = new URL(ctx.url).pathname.split('/').filter(Boolean);
      } catch {
        segs = [];
      }
      source = segs[rule.urlSegment] ?? '';
    } else source = ctx.url;
  } else source = ctx.text;

  let value = source;
  if (rule.regex && rule.joinAll != null) {
    // Every match, distinct, joined — several rooms in one booking.
    const re = safeGlobalRegex(rule.regex);
    const seen = new Set<string>();
    const parts: string[] = [];
    for (const m of re ? source.matchAll(re) : []) {
      const part = (m[rule.group ?? 1] ?? '').trim();
      if (part && !seen.has(part.toLowerCase())) {
        seen.add(part.toLowerCase());
        parts.push(part);
      }
    }
    value = parts.join(rule.joinAll);
  } else if (rule.regex) {
    const re = safeRegex(rule.regex);
    const m = re ? re.exec(source) : null;
    value = m ? (m[rule.group ?? 1] ?? '') : '';
  } else if (rule.from !== 'url') {
    // No regex and no URL segment to take: there is nothing to select WITH, so
    // the whole page innerText/title would otherwise land in the field. That
    // happens whenever a jsonPath rule misses — the AI writes jsonPath-only
    // rules and the DOM fallback has no pattern — and a whole page dumped into
    // "accommodation" is far worse than an empty value.
    value = '';
  }
  const out = finalize(value, rule);
  if (useFallback && isEmpty(out) && rule.fallback != null) return rule.fallback;
  return out;
}

// ─── Party-anchored children/infants (generic — every supplier, not just one) ─
//
// A supplier's children/infants rule is almost always a bare "<count> <word>"
// regex with no anchor of its own — scripts/seed-data/supplier-scrapers.ts has
// agoda's "(\d+)\s*children?", easyjet's "(\d+) children",
// celebritycruises'/royalcaribbean's "(\d+)\s+Children?" — and resolveField
// above takes the FIRST match anywhere on the WHOLE page. Jet2holidays hit
// this for real: a hotel room card printed capacity as "Sleeps: Minimum 2 |
// Maximum 2 (plus 1 infant(s))" far below the actual "2 Adults for 7 nights"
// deal summary, and "(\d+) Infants?" matched THAT instead, reporting an
// infant on a 2-adults-only booking (Jet2's own rule is now anchored to its
// own party sentence — see the seed file — but the same failure shape is
// latent in every OTHER supplier's bare rule too, so the fix belongs here).
//
// children/infants are deliberately read next to wherever `adults` was read,
// never independently: `adults` is the one field an agent can verify by
// clicking (picker-spec.ts), so children/infants have to trust that same spot
// on the page rather than go hunting on their own. `adults` itself, and every
// jsonPath/url/title/images/headings rule, is untouched by any of this.

// How far (characters) a children/infants match may sit from the adults
// anchor and still count as the same party-summary block. Picked from the
// real shapes in the seed file:
//  - single-line party sentences ("2 Adults, 1 Child and 1 Infant for 7
//    nights", agoda's "2 adults, 0 children, 1 infants") — tens of chars.
//  - stacked "Guests\n2 Adults\n1 Children\n0 Infants" blocks
//    (celebritycruises/royalcaribbean) and labelled counters ("Adults
//    (18+)\n2\nChildren (2-17)\n0", hoseasons) — under 100 chars; the
//    royalcaribbean/tui children/infants rules already start their OWN match
//    at the same "Guests"/"Room1:" token adults does, so those overlap at
//    distance 0 regardless of window size.
// Against that, the Jet2 bug fixture measures 311 characters from the end of
// "2 Adults for 7 nights…" to the room card's "(plus 1 infant(s))" — well
// outside this window, so it's rejected while every legitimate case above
// sits nowhere close to it.
const PARTY_WINDOW_CHARS = 200;

// Generic "N Adults" scan, used only when the spec's own adults rule has no
// usable text regex to replay (see findPartyAnchorSpan). Case-insensitive,
// like every other spec regex here (safeRegex above).
const GENERIC_ADULTS_RE = /\b\d+\s*Adults?\b/i;

// Facility/capacity phrasing that states a count without it being the PARTY:
// room-capacity blurbs ("(plus 1 infant(s))", "Sleeps… Maximum 2", "up to 2
// children"), an age-range label ("Children's club (4-12yrs)"), or an
// under-age qualifier ("under 12s go free"). Deliberately short — this only
// runs as the LAST resort, when the page has no "Adults" anchor to measure
// against at all (see resolvePartyField below).
const CAPACITY_CONTEXT_RE =
  /\bplus\b|\bsleeps?\b|\bmax(?:imum)?\.?\b|\bup to\b|\bunder\s+\d+|\(s\)|\(\d{1,2}\s*[-–]\s*\d{1,2}\s*yrs?\)/i;

function safeGlobalRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'gi');
  } catch {
    return null;
  }
}

// Distance between two [start, end) spans in the same string — 0 when they
// overlap. This is how a children/infants rule that starts its OWN match at
// the same "Guests"/"Room1:" token as `adults` (royalcaribbean, tui) always
// wins outright, with no window needed.
function spanDistance(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  if (aStart <= bEnd && bStart <= aEnd) return 0;
  return aStart > bEnd ? aStart - bEnd : bStart - aEnd;
}

// Whether the LINE a candidate match sits on reads like room/facility
// capacity rather than the party itself — see CAPACITY_CONTEXT_RE. Checked
// against the whole line, not just the match, since the tell ("plus",
// "Sleeps", "up to"…) routinely sits earlier on the line than the count.
function isCapacityNoise(source: string, start: number, end: number): boolean {
  const lineStart = source.lastIndexOf('\n', start) + 1;
  const nextBreak = source.indexOf('\n', end);
  const lineEnd = nextBreak === -1 ? source.length : nextBreak;
  return CAPACITY_CONTEXT_RE.test(source.slice(lineStart, lineEnd));
}

// Where `adults` was actually read from, in THIS source string — the anchor
// children/infants must stay near. Tries the spec's own adults rule first,
// replaying its regex against the same source (only the match's SPAN is
// used, never its resolved value or capture group, so a picker-derived rule
// like "(?:^|\n)\s*Guests\s*\n+\s*([^\n]+)" works here exactly as well as a
// plain "(\d+) Adults?" one). Falls back to a generic "N Adults" scan when
// the spec's adults rule has no text/deepText regex, or doesn't match this
// particular source (adults and children/infants can legitimately point at
// different sources).
function findPartyAnchorSpan(source: string, adultsRule: FieldRule | undefined): { start: number; end: number } | null {
  const adultsUsesTextSource = adultsRule?.from == null || adultsRule.from === 'text' || adultsRule.from === 'deepText';
  if (adultsUsesTextSource && adultsRule?.regex) {
    const re = safeRegex(adultsRule.regex);
    const m = re ? re.exec(source) : null;
    if (m) return { start: m.index, end: m.index + m[0].length };
  }
  const generic = GENERIC_ADULTS_RE.exec(source);
  return generic ? { start: generic.index, end: generic.index + generic[0].length } : null;
}

// children/infants, read next to the party anchor rather than independently.
// Only text/deepText regex rules get this treatment — jsonPath, url, title,
// images and headings rules behave exactly as resolveField has always run
// them (this function still runs the API-first jsonPath step unchanged, and
// falls through to plain resolveField for every other source).
function resolvePartyField(
  rule: FieldRule,
  ctx: {
    title: string;
    text: string;
    url: string;
    apiJson?: unknown;
    imagesText?: string;
    headingsText?: string;
    deepText?: string;
  },
  adultsRule: FieldRule | undefined,
): string | number {
  // A rule an agent PICKED was verified against the real page: the value they
  // clicked is the answer, wherever it sits. It is never re-anchored to the
  // adults text nor discarded for being far from it — plain resolveField
  // applies its own match directly. Anchoring stays for generated rules only.
  if (rule.origin === 'picked') return resolveField(rule, ctx);

  // 1. API first — identical to resolveField; untouched.
  if (rule.jsonPath && ctx.apiJson != null) {
    const v = getByPath(ctx.apiJson, rule.jsonPath);
    if (v != null && v !== '') {
      const out = finalize(String(v), rule);
      if (!isEmpty(out)) return out;
    }
  }

  const usesTextSource = rule.from == null || rule.from === 'text' || rule.from === 'deepText';
  if (!usesTextSource || !rule.regex) return resolveField(rule, ctx);

  const source = rule.from === 'deepText' ? (ctx.deepText ?? '') : ctx.text;
  const globalRe = safeGlobalRegex(rule.regex);
  if (!globalRe) return resolveField(rule, ctx);

  const matches = [...source.matchAll(globalRe)];
  let chosen: RegExpMatchArray | null = null;

  if (matches.length > 0) {
    const anchor = findPartyAnchorSpan(source, adultsRule);
    if (anchor) {
      let best = Infinity;
      for (const m of matches) {
        const start = m.index ?? 0;
        const end = start + m[0].length;
        const distance = spanDistance(start, end, anchor.start, anchor.end);
        if (distance <= PARTY_WINDOW_CHARS && distance < best) {
          best = distance;
          chosen = m;
        }
      }
    } else {
      // No "Adults" anywhere on the page to anchor against — keep today's
      // first-match behaviour, but skip anything that reads as room/facility
      // capacity rather than the party itself (Jet2's "(plus 1 infant(s))"
      // room card is exactly this shape).
      for (const m of matches) {
        const start = m.index ?? 0;
        if (!isCapacityNoise(source, start, start + m[0].length)) {
          chosen = m;
          break;
        }
      }
    }
  }

  const raw = chosen ? (chosen[rule.group ?? 1] ?? '') : '';
  const out = finalize(raw, rule);
  if (isEmpty(out) && rule.fallback != null) return rule.fallback;
  return out;
}

/**
 * Applies a spec's scalar field rules ON TOP of an already-mapped quote —
 * the config-override path for CODE-based adapters (easyjet): the structured
 * mapping (flights/transfers/images) stays in code, but any scalar field can
 * be re-pointed from the supplier's stored config without a deploy, e.g.
 *   fields: { sales_price: { jsonPath: "offers[0].priceExcludingTouristTax", transform: "number" } }
 * Rules that resolve to nothing leave the mapped value untouched, and only
 * keys that exist on the quote as scalars are overridable — a rule can't
 * replace a structured array or invent new fields.
 */
export function applyScalarOverrides(
  base: ScrapedQuoteJson,
  spec: Pick<ExtractionSpec, 'constants' | 'fields'> | undefined,
  ctx: { url: string; apiJson?: unknown; title?: string; text?: string },
): ScrapedQuoteJson {
  if (!spec || (!spec.fields && !spec.constants)) return base;
  const record = base as unknown as Record<string, unknown>;
  const isOverridableKey = (key: string): boolean => {
    if (!(key in record)) return false;
    const cur = record[key];
    return cur === null || ['string', 'number', 'boolean'].includes(typeof cur);
  };
  // Keep the base field's numeric type: resolveField stringifies jsonPath hits
  // unless the rule declares transform "number", and a config author will
  // forget that more often than not.
  const coerce = (key: string, v: string | number): string | number =>
    typeof record[key] === 'number' && typeof v === 'string' ? Number(v.replace(/[^\d.-]/g, '')) || 0 : v;

  const out: Record<string, unknown> = { ...record };
  const resolveCtx = { title: ctx.title ?? '', text: ctx.text ?? '', url: ctx.url, apiJson: ctx.apiJson };
  for (const [key, value] of Object.entries(spec.constants ?? {})) {
    if (isOverridableKey(key) && value !== '' && value != null) out[key] = coerce(key, value);
  }
  for (const [key, rule] of Object.entries(spec.fields ?? {})) {
    if (!isOverridableKey(key)) continue;
    // children/infants can be overridden here too (both are numeric scalars
    // on ScrapedQuoteJson), so they get the same party-anchored read as the
    // main interpreter loop below — see resolvePartyField's comment.
    const value =
      key === 'children' || key === 'infants'
        ? resolvePartyField(rule, resolveCtx, spec.fields?.adults)
        : resolveField(rule, resolveCtx);
    if (!isEmpty(value)) out[key] = coerce(key, value);
  }
  return out as unknown as ScrapedQuoteJson;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : String(v);
}
function nbr(v: unknown): number {
  return typeof v === 'number' ? v : Number(v) || 0;
}
// Truthy for scraped flags (hot_tub, cruise_only): a non-empty value that isn't
// an explicit negative reads as true.
function truthy(v: unknown): boolean {
  if (typeof v === 'number') return v > 0;
  const s = (typeof v === 'string' ? v : '').trim().toLowerCase();
  return s !== '' && s !== 'no' && s !== 'false' && s !== '0' && s !== 'none';
}

// Strips the size/variant modifiers so the same photo at different sizes dedupes
// to one URL: drops the query string and a trailing ":variant" on the last path
// segment (e.g. ".../REU_..._05:Product-Web--2048-x-1365?w=223" → ".../..._05").
// This is the RENDERABLE base — still a working URL — so it is what gets emitted.
function imageBase(src: string): string {
  return src.split('?')[0].replace(/:[^/:]*$/, '');
}

// Size variants written into the PATH rather than the query. Suppliers split
// three ways here: a query parameter (TUI's "?w=1080"), a preset appended to the
// last segment (Scene7's ":Product-Web--2048-x-1365"), or a path segment /
// filename suffix (easyJet publishes each photo as {large, medium, small}, which
// renders as ".../large/x.jpg" or ".../x_large.jpg"). imageBase only handles the
// first two, so path-encoded variants of one photo used to survive deduping and
// the gallery came back with every picture two or three times over.
//
// Matched by VOCABULARY, never by "a segment that looks numeric" — an id path
// like /hotels/12345/ must not be mistaken for a size and merge two hotels'
// galleries into one.
const SIZE_WORDS: Record<string, number> = {
  tiny: 100, mini: 100, thumb: 150, thumbs: 150, thumbnail: 150, thumbnails: 150,
  xxs: 120, xs: 200, preview: 250, small: 400, sm: 400, s: 400,
  medium: 800, med: 800, md: 800, m: 800,
  large: 1600, lg: 1600, l: 1600, xl: 2000, xxl: 2400,
  hero: 2000, full: 2400, orig: 3000, original: 3000,
};
// Explicit dimensions in a path segment: "800x600", "w_1200", "h600", "1200w".
const SIZE_DIMS = /^(?:(\d{2,5})x\d{2,5}|[whq]_(\d{2,5})|(\d{2,5})[wh])$/i;

// The width a path token asks for, or 0 when it isn't a size token at all.
function pathSizeHint(token: string): number {
  const word = SIZE_WORDS[token.toLowerCase()];
  if (word) return word;
  const dims = SIZE_DIMS.exec(token);
  return dims ? Number(dims[1] ?? dims[2] ?? dims[3]) : 0;
}

// How wide this URL asks for the photo, from wherever the size is encoded.
// Used to keep the LARGEST variant of a photo — a page routinely renders a 232px
// thumbnail and a 1080px hero of one picture, and shipping the thumbnail to a
// quote looks broken.
function sizeHint(src: string): number {
  const fromQuery = widthHint(src);
  if (fromQuery) return fromQuery;
  let best = 0;
  for (const token of variantTokens(src)) best = Math.max(best, pathSizeHint(token));
  return best;
}

// The size tokens carried in a URL's path: whole segments ("/large/") and
// trailing filename modifiers ("x_large.jpg", "x-800x600.jpg", "x@2x.jpg").
function variantTokens(src: string): string[] {
  const tokens: string[] = [];
  let path: string[];
  try {
    path = new URL(src).pathname.split('/').filter(Boolean);
  } catch {
    return tokens;
  }
  path.forEach((seg, i) => {
    const isLast = i === path.length - 1;
    if (!isLast) {
      if (pathSizeHint(seg)) tokens.push(seg);
      return;
    }
    // Filename: read modifiers off the stem, keeping the extension out of it.
    const stem = seg.replace(/\.[a-z0-9]{2,5}$/i, '');
    for (const part of stem.split(/[-_@]/).slice(1)) {
      if (pathSizeHint(part) || /^\d(?:\.\d)?x$/i.test(part)) tokens.push(part);
    }
  });
  return tokens;
}

// The identity of the PHOTO, independent of which size variant this URL points
// at. Grouping/deduping only — never emitted, because stripping the size tokens
// usually leaves a path that 404s. The URL kept for a group is the widest
// variant that was actually seen.
function imageKey(src: string): string {
  const base = imageBase(src);
  const tokens = variantTokens(src);
  if (tokens.length === 0) return base;
  let key = base;
  for (const token of tokens) {
    key = key
      .replace(new RegExp(`/${escapeRe(token)}/`, 'i'), '/')
      .replace(new RegExp(`[-_@]${escapeRe(token)}(?=\\.[a-z0-9]{2,5}$|$)`, 'i'), '');
  }
  return key;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Image URLs carried in the operator's booking JSON. A rendered gallery is
// LAZY-LOADED — TUI ships 35 slides but only the first handful hold a real src,
// the rest being "image coming soon" placeholders until scrolled — so the <img>
// list is always a partial view. The JSON lists them outright. Collected by
// shape (an absolute URL ending in an image extension) and then passed through
// the same chrome/off-site filters as the DOM images, so logos and map tiles
// are rejected identically. SVGs are skipped: at this level they are brand
// marks and airline logos, never photography.
//
// `heroPaths` (spec.imageJsonPaths) scopes the walk: a booking JSON also lists
// every ROOM's photos and other offers, which — walked in document order —
// crowd the hotel's hero gallery out of the 25-photo cap. When any path yields
// images, only those are returned, in path order; otherwise the whole JSON is
// walked as before.
function imagesFromJson(apiJson: unknown, heroPaths?: string[]): string[] {
  const IMAGE_URL = /^https?:\/\/[^\s"']+\.(?:jpe?g|png|webp|avif)(?:\?|$)/i;
  const collect = (root: unknown): string[] => {
    const found: string[] = [];
    const visit = (node: unknown, depth: number): void => {
      if (node == null || depth > 8 || found.length > 200) return;
      if (typeof node === 'string') {
        if (IMAGE_URL.test(node)) found.push(node);
        return;
      }
      if (Array.isArray(node)) {
        for (const v of node) visit(v, depth + 1);
        return;
      }
      if (typeof node === 'object') for (const v of Object.values(node as Json)) visit(v, depth + 1);
    };
    visit(root, 0);
    return found;
  };
  if (heroPaths?.length && apiJson != null) {
    const hero = heroPaths.flatMap((p) => collect(getByPath(apiJson, p)));
    if (hero.length) return hero;
  }
  return collect(apiJson);
}

// How wide a resizer was asked to render this image, when the size rides in the
// query string. Path-encoded sizes go through pathSizeHint; sizeHint reads both.
//
// Two spellings, because portals disagree. A plain parameter ("?w=1080",
// "?wid=700") and a COMPOUND one that packs a whole instruction into a single
// value — TUI ships "?i10c=img.resize(width:470);img.crop(width:470,height:265)",
// where the width sits behind a colon inside another parameter. Matching only
// "w=" made every TUI variant of one photo score 0, so the first URL seen won
// and a 658px thumbnail shipped in place of the 1080px hero that was also on
// the page. Hence the wider prefix/separator classes.
function widthHint(src: string): number {
  const m = /[?&:,;(](?:w|wid|width)[=:](\d{2,5})\b/i.exec(src);
  return m ? Number(m[1]) : 0;
}

// Resolves a possibly-relative <img> src against the page it came from. Portals
// emit both forms in the same gallery, and a relative one must not be discarded
// just because it can't be parsed on its own.
function absolutiseImage(src: string, pageUrl: string): string {
  try {
    return new URL(src, pageUrl || undefined).href;
  } catch {
    return '';
  }
}

// Many sites serve every image through their own optimiser
// (…/_next/image?url=<real>, Cloudinary, imgix, Sitecore …). That puts the whole
// page — hotel photography AND brand/marketing tiles — on ONE host, which
// defeats grouping by host. The real origin is the wrapped URL, so unwrap it
// when a query parameter holds an absolute URL. Used for GROUPING and DEDUPING
// only: the rendered proxy URL is what gets returned, since that is the form the
// page actually loaded successfully.
const PROXY_PARAMS = ['url', 'u', 'src', 'image', 'imageUrl'];
function imageOrigin(absSrc: string): string {
  try {
    const parsed = new URL(absSrc);
    for (const key of PROXY_PARAMS) {
      const inner = parsed.searchParams.get(key);
      if (inner && /^https?:\/\//i.test(inner)) return new URL(inner).href;
    }
    return absSrc;
  } catch {
    return absSrc;
  }
}

// Selects the property gallery from every captured <img>. Images aren't in
// innerText, so they're captured separately (CapturedImage[]) and chosen here —
// by the spec's imageUrlIncludes when set, else by the dominant image-CDN host.
// Fully generic: no supplier names or filename formats are assumed.
type ImageInput = { src: string; w?: number; h?: number; context?: string };

// One entry of spec.imageContainerIncludes, normalised: lower-cased substring
// alternatives plus an optional cap on how many photos the group may contribute.
interface ContainerGroup {
  needles: string[];
  max?: number;
}

function containerGroups(spec: ExtractionSpec): ContainerGroup[] {
  const raw = spec.imageContainerIncludes;
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : [raw];
  const groups: ContainerGroup[] = [];
  for (const item of items) {
    const match = typeof item === 'string' ? item : item.match;
    const max = typeof item === 'string' ? undefined : item.max;
    const needles = match
      .toLowerCase()
      .split('|')
      .map((n) => n.trim())
      .filter(Boolean);
    if (needles.length) groups.push({ needles, max: max && max > 0 ? max : undefined });
  }
  return groups;
}

function selectGalleryImages(images: ImageInput[] | undefined, spec: ExtractionSpec, pageUrl: string): string[] {
  if (!images || images.length === 0) return [];

  // Narrow to a container FIRST, when the spec names one and the capture knows
  // where each image sat. A hotel page carries the property carousel and one
  // per room card, all from the same image host — so URL and host tests can't
  // tell a bedroom shot from the hotel gallery, and room photos were landing in
  // the quote. Applied before everything below so the chrome filters and the
  // host heuristic only ever see the right container's images.
  const groups = containerGroups(spec);
  if (groups.length === 0) return pickGallery(images, spec, pageUrl, GALLERY_CAP);

  // Only images captured FROM THE DOM carry a position. Ones harvested out of
  // the booking JSON have none — they never sat anywhere on the page — so a
  // rule about WHERE an image was must not be allowed to judge them.
  //
  // This matters more than it sounds: easyJet's slider is virtualised and
  // holds three <img> at a time, so the bulk of its gallery arrives via the
  // JSON. Filtering context-less images out alongside the room cards would
  // have cut that supplier from ~20 photos to 3.
  const positioned = images.filter((i) => i.context != null);
  const unpositioned = images.filter((i) => i.context == null);
  // An image belongs to the FIRST group whose needle its context contains.
  const perGroup: ImageInput[][] = groups.map(() => []);
  for (const img of positioned) {
    const ctx = (img.context as string).toLowerCase();
    const idx = groups.findIndex((g) => g.needles.some((n) => ctx.includes(n)));
    if (idx >= 0) perGroup[idx].push(img);
  }
  // Only honour it when it actually matched — a spec naming a container the
  // page no longer uses (or a capture with no contexts at all) must not strip
  // the DOM's contribution to the gallery.
  if (perGroup.every((g) => g.length === 0)) return pickGallery(images, spec, pageUrl, GALLERY_CAP);

  // Group by group, in spec order, each capped on its own. Unpositioned (JSON)
  // images lead the first group, exactly as they did with a single container.
  const out: string[] = [];
  const seen = new Set<string>();
  groups.forEach((g, i) => {
    const pool = i === 0 ? unpositioned.concat(perGroup[i]) : perGroup[i];
    if (pool.length === 0) return;
    for (const src of pickGallery(pool, spec, pageUrl, g.max ?? GALLERY_CAP)) {
      const key = imageKey(imageOrigin(src));
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(src);
    }
  });
  return out.slice(0, GALLERY_CAP);
}

const GALLERY_CAP = 25;

// The container-agnostic gallery pick: chrome/off-site filters, host heuristic,
// size-variant dedupe, then at most `limit` photos.
function pickGallery(images: ImageInput[], spec: ExtractionSpec, pageUrl: string, limit: number): string[] {
  // Third-party widgets (reviews, maps, social, surveys) are never the property
  // gallery. These are matched by HOST because a widget's own filenames are
  // arbitrary — Qualtrics' survey prompt ships "wr-dialog-close-btn-black.png",
  // which reads as neither chrome nor photography and was landing in TUI
  // galleries as a result.
  const EXCLUDE =
    /tripadvisor|tacdn|googleapis|gstatic|feefo|facebook|twitter|doubleclick|recaptcha|qualtrics|siteintercept/i;
  // Site furniture: logos, UI icons, flags, pictograms, "image coming soon"
  // placeholders and anything under a static-asset path. These outnumber the
  // real photography on some portals, so counting images per host picks the
  // chrome instead of the gallery unless they're removed first.
  const CHROME =
    /logo|sprite|placeholder|pictogram|badge|\bflag\b|coming[-_]soon|[-_]icon|\/icons?\/|\/static-images\/|\/_ui\/|\/assets\/|\/-\/media\//i;
  // Resolve relative srcs up front — a gallery routinely mixes both forms, and
  // dropping the relative half loses most of the photography.
  const cleaned = images
    .map((i) => (i.src && !i.src.startsWith('data:') ? absolutiseImage(i.src, pageUrl) : ''))
    .filter((s) => s && !EXCLUDE.test(s));
  if (cleaned.length === 0) return [];

  let pool: string[];
  // Pipe-separated alternatives, because one supplier can serve photos from
  // several hosts — TUI uses BOTH content.tui.co.uk and cdn.images.tui, and
  // naming only one of them silently discarded the gallery on any deal served
  // from the other. A plain substring with no pipe behaves exactly as before.
  const inc = (spec.imageUrlIncludes ?? '')
    .toLowerCase()
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
  const byInclude = inc.length ? cleaned.filter((s) => inc.some((i) => s.toLowerCase().includes(i))) : [];
  if (byInclude.length) {
    pool = byInclude;
  } else {
    // Drop site chrome first, then decide. An image resizer path (/is/image/)
    // always carries real photography, so it survives the chrome filter.
    const photos = cleaned.filter((s) => !CHROME.test(s) || /\/is\/image\//i.test(s));

    // Property galleries are served from a DIFFERENT origin than the page —
    // a photo CDN or media bucket (media.jet2.com, cdn.images.tui, an S3
    // bucket behind the site's own image proxy) — while brand and UI assets
    // come from the site itself. That separation is a far better signal than
    // sheer count, which a portal's own furniture can win outright.
    const pageHost = (() => {
      try {
        return new URL(pageUrl).host;
      } catch {
        return '';
      }
    })();
    const originHost = (s: string): string => {
      try {
        return new URL(imageOrigin(s)).host;
      } catch {
        return '';
      }
    };
    const offSite = photos.filter((s) => {
      const h = originHost(s);
      return h && h !== pageHost;
    });

    if (offSite.length) {
      pool = offSite;
    } else {
      // Self-hosted gallery: fall back to the origin host with the most
      // DISTINCT photos.
      const byHost = new Map<string, Set<string>>();
      for (const s of photos) {
        const host = originHost(s);
        if (!host) continue;
        if (!byHost.has(host)) byHost.set(host, new Set());
        byHost.get(host)!.add(imageKey(imageOrigin(s)));
      }
      let bestHost = '';
      let bestCount = 0;
      for (const [host, set] of byHost) if (set.size > bestCount) [bestHost, bestCount] = [host, set.size];
      pool = bestHost ? photos.filter((s) => originHost(s) === bestHost) : [];
    }
  }

  // Dedupe by the ORIGIN photo (first-seen order preserved) so one picture
  // rendered at several sizes counts once — keeping the WIDEST variant, since
  // the same picture routinely appears as both a thumbnail and a hero, whether
  // the size is written in the query or in the path.
  const byBase = new Map<string, string>();
  const order: string[] = [];
  for (const s of pool) {
    const base = imageKey(imageOrigin(s));
    const current = byBase.get(base);
    if (current === undefined) {
      byBase.set(base, s);
      order.push(base);
    } else if (sizeHint(s) > sizeHint(current)) {
      byBase.set(base, s);
    }
  }

  const hotelImages: string[] = [];
  for (const base of order) {
    const chosen = byBase.get(base) as string;
    const rendered = imageBase(chosen);
    hotelImages.push(/\/is\/image\//i.test(rendered) ? `${rendered}?wid=1200` : chosen);
    if (hotelImages.length >= limit) break;
  }
  return hotelImages;
}

// Parses a flight-details modal (opened via spec.flightModalTrigger) into both
// legs, with real depart/arrive date-times and the destination airport. Generic:
// it keys off "Going Out"/"Coming Back" + "Depart:/Arrive: <date> at HH:MM". A
// block looks like:
//   Going Out
//   Newcastle  Reus (Barcelona South) REU
//   Depart: Sun 06 Sep 2026 at 16:30
//   Arrive: Sun 06 Sep 2026 at 20:15
//   Coming Back
//   …
interface ParsedFlightModal {
  destName: string;
  destCode: string;
  homeName: string;
  outDepart: string; // "YYYY-MM-DDTHH:mm"
  outArrive: string;
  retDepart: string;
  retArrive: string;
  // Only the stacked-itinerary format (parseFlightList) carries these.
  homeCode?: string;
  outFlightNo?: string;
  retFlightNo?: string;
}
function combineDateTime(datePart: string, time: string): string {
  const iso = parseDate(datePart);
  return time ? `${iso}T${time.padStart(5, '0')}` : iso;
}
function parseFlightModal(text: string | undefined, homeNameHint: string): ParsedFlightModal | null {
  if (!text || !/Depart:/i.test(text)) return null;
  const outStart = text.search(/going out|going there|outbound/i);
  const backStart = text.search(/coming back|coming home|return flight|inbound/i);
  if (outStart < 0 || backStart < 0 || backStart <= outStart) return null;
  const outText = text.slice(outStart, backStart);
  const retText = text.slice(backStart);

  const legTime = (block: string, label: 'Depart' | 'Arrive'): string => {
    const m = new RegExp(`${label}:\\s*(.+?)\\s+at\\s+(\\d{1,2}:\\d{2})`, 'i').exec(block);
    return m ? combineDateTime(m[1], m[2]) : '';
  };
  const outDepart = legTime(outText, 'Depart');
  const outArrive = legTime(outText, 'Arrive');
  const retDepart = legTime(retText, 'Depart');
  const retArrive = legTime(retText, 'Arrive');
  if (!outDepart && !retDepart) return null;

  // The airport pair is the first content line(s) of the outbound section that
  // aren't the header or a Depart/Arrive/duration label.
  //
  // Normally ONE line — portals put both airports in a single heading separated
  // by an inline icon, and a capture of the RENDERED panel collapses that to
  // "Newcastle  Reus (Barcelona South) REU". But a panel captured while CLOSED
  // has no rendered text: innerText degrades to textContent and the deep-text
  // walker emits one line per text node, so the pair arrives split in two. Take
  // up to two lines and rejoin them with the double space the splitter below
  // keys on — but only when that actually recovers an airport code the first
  // line lacked, so a portal whose second line is something else is untouched.
  const contentLines: string[] = [];
  for (const raw of outText.split('\n')) {
    const l = raw.trim();
    if (!l || /going out|going there|outbound/i.test(l)) continue;
    if (/flight duration|depart:|arrive:/i.test(l)) break;
    contentLines.push(l);
    if (contentLines.length === 2) break;
  }
  const IATA = /\b[A-Z]{3}\b/;
  let airportLine = contentLines[0] ?? '';
  if (contentLines.length === 2 && !IATA.test(airportLine) && IATA.test(contentLines[1])) {
    airportLine = `${contentLines[0]}  ${contentLines[1]}`;
  }
  let destName = '';
  let destCode = '';
  let homeName = homeNameHint;
  if (airportLine) {
    const codes = airportLine.match(/\b[A-Z]{3}\b/g);
    destCode = codes ? codes[codes.length - 1] : '';
    const noCode = destCode ? airportLine.replace(new RegExp(`\\s*${destCode}\\s*$`), '').trim() : airportLine;
    const parts = noCode.split(/\s{2,}|\s*[→>→]\s*/).map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      [homeName, destName] = [homeName || parts[0], parts[1]];
    } else if (homeNameHint && noCode.includes(homeNameHint)) {
      destName = noCode.replace(homeNameHint, '').trim();
    } else {
      destName = noCode;
    }
  }
  return { destName, destCode, homeName, outDepart, outArrive, retDepart, retArrive };
}

// Second flight convention: a STACKED ITINERARY printed in the page's own text
// rather than behind a "Depart:/Arrive:" modal. Each leg renders as one value
// per line:
//   Fri 14th Aug 2026
//   EZY2051
//   17:00            ← departs
//   23:25            ← arrives
//   Manchester
//   (MAN)
//   Rhodes, Diagoras
//   (RHO)
// Keyed on that SHAPE — a date, a flight code, two times, then two
// name/(CODE) airport pairs — not on any supplier's wording, so any portal
// laying flights out this way is read without new configuration. The first
// match is the outbound leg and the second the return.
const FLIGHT_LEG_RE = new RegExp(
  [
    String.raw`(?:^|\n)[^\S\n]*(?:[A-Za-z]{3,9},?[^\S\n]+)?`, // optional weekday
    String.raw`(\d{1,2}(?:st|nd|rd|th)?[^\S\n]+[A-Za-z]{3,9}[^\S\n]+\d{4})[^\S\n]*\n`, // date
    String.raw`[^\S\n]*([A-Z]{1,3}[^\S\n]?\d{1,4}[A-Z]?)[^\S\n]*\n`, // flight number
    String.raw`[^\S\n]*(\d{1,2}:\d{2})[^\S\n]*\n`, // depart time
    String.raw`[^\S\n]*(\d{1,2}:\d{2})[^\S\n]*\n`, // arrive time
    String.raw`[^\S\n]*([^\n()]+?)[^\S\n]*\n[^\S\n]*\(([A-Z]{3})\)[^\S\n]*\n`, // from name + code
    String.raw`[^\S\n]*([^\n()]+?)[^\S\n]*\n[^\S\n]*\(([A-Z]{3})\)`, // to name + code
  ].join(''),
  'g',
);

function parseFlightList(text: string | undefined): ParsedFlightModal | null {
  if (!text) return null;
  FLIGHT_LEG_RE.lastIndex = 0;
  const legs = [...text.matchAll(FLIGHT_LEG_RE)];
  if (legs.length === 0) return null;

  const leg = (i: number) => {
    const m = legs[i];
    if (!m) return null;
    const [, date, flightNo, dep, arr, fromName, fromCode, toName, toCode] = m;
    return {
      depart: combineDateTime(date, dep),
      // Only one date is printed per leg, so an after-midnight arrival carries
      // its departure date — that is all the page actually states.
      arrive: combineDateTime(date, arr),
      flightNo: flightNo.replace(/\s+/g, ''),
      fromName: fromName.trim(),
      fromCode,
      toName: toName.trim(),
      toCode,
    };
  };

  const out = leg(0);
  const ret = leg(1);
  if (!out) return null;

  return {
    homeName: out.fromName,
    homeCode: out.fromCode,
    destName: out.toName,
    destCode: out.toCode,
    outDepart: out.depart,
    outArrive: out.arrive,
    retDepart: ret?.depart ?? '',
    retArrive: ret?.arrive ?? '',
    outFlightNo: out.flightNo,
    retFlightNo: ret?.flightNo ?? '',
  };
}

// Third flight convention: OUT/RTN leg cards, where each leg is a labelled
// block holding a date, two times, and two airport name + bare CODE pairs:
//   OUT   Sun 30 Aug 2026
//   06:00   Direct  1h 50m   08:50
//   London Stansted  STN     Prague  PRG
//   Ryanair
// Rather than assume a fixed line order (portals reflow these cards freely),
// each block is SCANNED: first date wins, the first two times are depart/arrive,
// and the first and last airport codes are origin and destination.
const LEG_LABELS = /\b(OUT|RTN|OUTBOUND|INBOUND|RETURN|DEPARTING|RETURNING)\b/g;
// Some portals print the label in lower case, alone on its own line ("out" /
// "rtn" above the date). Lower case is accepted ONLY in that shape, because a
// bare "out" / "return" inside a sentence is ordinary prose, not a leg marker.
const LOWER_LEG_LABEL_LINE = /^[ \t]*(?:out|rtn|outbound|inbound)[ \t]*$/gm;
// Words that look like airport codes but aren't — leg labels and common card
// furniture. Anything else in caps of exactly three letters is treated as IATA.
// Carrier names/codes ("TUI Airways" sits on the line right after the destination
// code on a card) are listed too, or the last "code" of a leg becomes TUI.
const NOT_A_CODE = /^(OUT|RTN|VAT|ATO|TBC|N\/A|TUI|EZY|RYR|BAW|EXS|TCX|AFR|JET)$/;

function scanFlightBlock(block: string): {
  depart: string;
  arrive: string;
  fromName: string;
  fromCode: string;
  toName: string;
  toCode: string;
} | null {
  const date = /(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\s+\d{4})/.exec(block)?.[1] ?? '';
  const timeHits = [...block.matchAll(/\b(\d{1,2}:\d{2})\b/g)];
  const times = timeHits.map((m) => m[1]);
  if (!date || times.length < 2) return null;

  // Airport codes with the line they sit on, so the name can be read from the
  // same line or the one above (both layouts occur).
  const lines = block.split('\n').map((l) => l.trim());
  const codes: { code: string; name: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    for (const m of lines[i].matchAll(/\b([A-Z]{3})\b/g)) {
      if (NOT_A_CODE.test(m[1])) continue;
      const sameLine = lines[i].replace(m[1], '').trim();
      const name = sameLine || lines[i - 1] || '';
      codes.push({ code: m[1], name: name.replace(/\s{2,}/g, ' ').trim() });
    }
  }
  if (codes.length < 2) return null;

  const from = codes[0];
  const to = codes[codes.length - 1];
  // "+1 day" / "arrives the next day" / "+2 days": the card prints ONE date, so
  // an overnight arrival is that date shifted by the stated number of days.
  // The marker is honoured only INSIDE this card: from its label to ~150 chars past the arrival
  // time, cut at "Selected", a blank line, the next leg label or a non-flight heading. Text
  // further down the page ("late checkout the next day", "+2 days for 99") is not this flight.
  const arrivalEnd = (timeHits[1].index ?? 0) + timeHits[1][0].length;
  // A portal that blank-lines every value puts a gap between the time and its "+1 Day"
  // marker; that one gap is skipped, and only when the marker follows it.
  const tail = block.slice(arrivalEnd, arrivalEnd + 150).replace(/^\s*\n(?=[ \t]*\+\s*\d)/, '\n').split(/\n\s*\n|\n\s*(?:Selected|Your room|Accommodation|Hotel|OUT|RTN|OUTBOUND|INBOUND|RETURN|DEPARTING|RETURNING)\b/)[0];
  const card = block.slice(0, arrivalEnd) + tail;
  const shift = /(?:^|\n)[ \t]*\+\s*(\d)\s*days?[ \t]*(?:\n|$)/i.exec(card)?.[1];
  const overnight = shift ? Number(shift) : /\bnext\s+day\b/i.test(card) ? 1 : 0;
  const departStamp = combineDateTime(date, times[0]);
  const arriveStamp = combineDateTime(date, times[1]);
  const arriveShifted = overnight && dateOnly(arriveStamp) ? `${addNights(dateOnly(arriveStamp), overnight)}${arriveStamp.slice(10)}` : arriveStamp;
  return {
    depart: departStamp,
    arrive: arriveShifted,
    fromName: from.name,
    fromCode: from.code,
    toName: to.name,
    toCode: to.code,
  };
}

function parseFlightLegCards(text: string | undefined): ParsedFlightModal | null {
  if (!text) return null;
  LEG_LABELS.lastIndex = 0;
  LOWER_LEG_LABEL_LINE.lastIndex = 0;
  const marks = [...text.matchAll(LEG_LABELS), ...text.matchAll(LOWER_LEG_LABEL_LINE)]
    .map((m) => (m.index ?? 0) + (m[0].length - m[0].trimStart().length))
    .sort((a, b) => a - b)
    // The two patterns can see the same line ("OUT" alone is both): count it once.
    .filter((pos, i, all) => i === 0 || pos !== all[i - 1]);
  if (marks.length < 1) return null;

  // A leg block runs from its label to the next label (or a bounded tail).
  const blocks: string[] = [];
  for (let i = 0; i < marks.length && blocks.length < 2; i++) {
    const start = marks[i];
    blocks.push(text.slice(start, marks[i + 1] ?? Math.min(text.length, start + 600)));
  }

  const out = scanFlightBlock(blocks[0] ?? '');
  if (!out) return null;
  const ret = blocks[1] ? scanFlightBlock(blocks[1]) : null;

  return {
    homeName: out.fromName,
    homeCode: out.fromCode,
    destName: out.toName,
    destCode: out.toCode,
    outDepart: out.depart,
    outArrive: out.arrive,
    retDepart: ret?.depart ?? '',
    retArrive: ret?.arrive ?? '',
  };
}

// Fourth flight convention: INLINE PROSE legs, where a whole leg is written as
// one sentence instead of a card or a stacked list:
//   Manchester to Denpasar/Bali, Return, 2 Adults
//   Outbound: Depart MAN 17th Jun 2027, 18:40, Arrive DPS 19th Jun 2027, 00:05 | Flying with: Swiss International (LX381) - Economy class
//   Inbound: Depart DPS 28th Jun 2027, 13:20, Arrive MAN 29th Jun 2027, 08:15 | Flying with: Singapore Airlines (SQ939) - Economy class
// Keyed on the SHAPE — a "Depart …" clause followed by an "Arrive …" clause on
// the same line, each carrying an airport code, a date and a time — so any
// portal writing its itinerary as prose is read without new configuration.
// Unlike the stacked layout this one states BOTH dates, so an after-midnight
// arrival keeps its own date rather than borrowing the departure's.
const OUT_LABEL = /\b(outbound|outward|going out|going there|departing)\b/i;
const RET_LABEL = /\b(inbound|returning|return leg|return flight|coming back|coming home|homebound)\b/i;
const DEPART_WORD = /\bdepart(?:s|ing|ure)?\b/i;
const ARRIVE_WORD = /\barriv(?:e|es|ing|al)\b/i;
const DATE_IN_TEXT =
  /(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})/;
// "Manchester to Denpasar/Bali, Return, 2 Adults" — the header portals print
// above such an itinerary. Only read for the airport NAMES, which the leg
// sentences themselves give as codes alone.
const ROUTE_HEADER = /^([A-Za-z][A-Za-z .'/-]{2,39}?)\s+to\s+([A-Za-z][A-Za-z .'/-]{2,39}?)(?:,|$)/;

// Reads one "<code> <date>, <time>" clause. The code is the token right after
// the Depart/Arrive keyword, so carrier text further along the line can never
// be mistaken for an airport.
function scanInlineClause(clause: string): { code: string; when: string } | null {
  const date = DATE_IN_TEXT.exec(clause)?.[1] ?? '';
  if (!date) return null;
  const time = /\b(\d{1,2}:\d{2})\b/.exec(clause)?.[1] ?? '';
  const head = clause.slice(0, clause.indexOf(date));
  const code = [...head.matchAll(/\b([A-Z]{3})\b/g)].map((m) => m[1]).find((c) => !NOT_A_CODE.test(c)) ?? '';
  return { code, when: combineDateTime(date, time) };
}

function parseInlineLeg(line: string): {
  depart: string;
  arrive: string;
  fromCode: string;
  toCode: string;
  flightNo: string;
} | null {
  const d = DEPART_WORD.exec(line);
  const a = ARRIVE_WORD.exec(line);
  if (!d || !a || a.index <= d.index) return null;
  const dep = scanInlineClause(line.slice(d.index + d[0].length, a.index));
  // The arrival clause ends where the carrier note starts.
  const arr = scanInlineClause(line.slice(a.index + a[0].length).split(/\s*[|·•]\s*/)[0]);
  if (!dep) return null;
  const tail = line.includes('|') ? line.slice(line.indexOf('|')) : line.slice(a.index);
  const flightNo =
    /\(([A-Z]{1,3}\s?\d{1,4}[A-Z]?)\)/.exec(line)?.[1] ?? /\b([A-Z]{2}\s?\d{1,4}[A-Z]?)\b/.exec(tail)?.[1] ?? '';
  return {
    depart: dep.when,
    arrive: arr?.when ?? '',
    fromCode: dep.code,
    toCode: arr?.code ?? '',
    flightNo: flightNo.replace(/\s+/g, ''),
  };
}

function parseFlightInlineLegs(text: string | undefined): ParsedFlightModal | null {
  if (!text) return null;
  const lines = text.split('\n').map((l) => l.trim());
  const legs: { leg: NonNullable<ReturnType<typeof parseInlineLeg>>; isReturn: boolean; index: number }[] = [];
  lines.forEach((line, index) => {
    if (!line) return;
    const leg = parseInlineLeg(line);
    if (leg) legs.push({ leg, isReturn: RET_LABEL.test(line) && !OUT_LABEL.test(line), index });
  });
  if (legs.length === 0) return null;

  const outEntry = legs.find((l) => !l.isReturn) ?? legs[0];
  const retEntry = legs.find((l) => l !== outEntry && l.isReturn) ?? legs.find((l) => l !== outEntry);
  const out = outEntry.leg;
  const ret = retEntry?.leg;

  // Airport names off the route header directly above the outbound leg, when
  // there is one — the leg sentences name airports by code only.
  let homeName = '';
  let destName = '';
  for (let i = outEntry.index - 1; i >= 0 && i >= outEntry.index - 3; i--) {
    if (!lines[i]) continue;
    const m = ROUTE_HEADER.exec(lines[i]);
    if (m) {
      [homeName, destName] = [m[1].trim(), m[2].trim()];
      break;
    }
  }

  return {
    homeName,
    homeCode: out.fromCode,
    destName,
    destCode: out.toCode,
    outDepart: out.depart,
    outArrive: out.arrive,
    retDepart: ret?.depart ?? '',
    retArrive: ret?.arrive ?? '',
    outFlightNo: out.flightNo,
    retFlightNo: ret?.flightNo ?? '',
  };
}

// ─── Flights from the operator's own booking JSON ────────────────────────────
// Best source by a distance: operators embed the booking record as JSON in the
// page, so the legs arrive already structured — no shadow DOM, no collapsed
// panels, no prose to regex. Keyed on SHAPE, not on any supplier: find arrays
// held under an outbound/inbound-ish key whose entries carry an airport pair
// and a time, then read each leg through a list of the field names operators
// actually use. Both of TUI's own shapes (itinerary.outbounds[] with string
// airports, flightViewData[].outboundSectors[] with {code,name} objects) parse
// through the same code.
const OUTBOUND_KEY = /^(outbounds?|outboundsectors?|outboundflights?|outboundlegs?|departures?)$/i;
const INBOUND_KEY = /^(inbounds?|inboundsectors?|inboundflights?|inboundlegs?|returns?|returnsectors?)$/i;

type Json = Record<string, unknown>;

function asRecord(v: unknown): Json | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null;
}

// Reads a value by trying several key spellings, case-insensitively.
function pick(obj: Json | null, names: string[]): unknown {
  if (!obj) return undefined;
  const lower = new Map(Object.keys(obj).map((k) => [k.toLowerCase(), k]));
  for (const n of names) {
    const key = lower.get(n.toLowerCase());
    if (key !== undefined && obj[key] != null && obj[key] !== '') return obj[key];
  }
  return undefined;
}

// An airport is written either as a string name beside a separate code field,
// or as a nested { code, name } object.
function airportFrom(leg: Json, kind: 'departure' | 'arrival'): { code: string; name: string } {
  const base = kind === 'departure' ? ['departureAirport', 'departAirport', 'origin', 'from'] : ['arrivalAirport', 'arriveAirport', 'destination', 'to'];
  const codeKeys = base.map((b) => `${b}Code`).concat(kind === 'departure' ? ['departAirportCode'] : ['arrivalAirportCode']);
  const nameKeys = base.map((b) => `${b}Name`);

  const raw = pick(leg, base);
  const nested = asRecord(raw);
  const code = String(pick(leg, codeKeys) ?? (nested ? pick(nested, ['code', 'iata']) : '') ?? '').trim();
  const name = String(
    pick(leg, nameKeys) ?? (nested ? pick(nested, ['name']) : typeof raw === 'string' ? raw : '') ?? '',
  ).trim();
  return { code: /^[A-Z]{3}$/i.test(code) ? code.toUpperCase() : '', name };
}

// "0600" / "6:00" / "06:00" → "06:00".
function normaliseTime(v: unknown): string {
  const s = String(v ?? '').trim();
  let m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (m) return `${m[1].padStart(2, '0')}:${m[2]}`;
  m = /^(\d{2})(\d{2})$/.exec(s);
  if (m) return `${m[1]}:${m[2]}`;
  return '';
}

function legFromJson(leg: Json): { depart: string; arrive: string; flightNo: string; from: { code: string; name: string }; to: { code: string; name: string } } | null {
  const sched = asRecord(pick(leg, ['schedule', 'times', 'timings'])) ?? leg;
  const depDate = String(pick(sched, ['departureDate', 'departDate', 'formattedDepartureDate', 'commonDepartureDate']) ?? '');
  const arrDate = String(pick(sched, ['arrivalDate', 'formattedArrivalDate', 'commonArrivalDate']) ?? depDate);
  const depTime = normaliseTime(pick(sched, ['formattedDepartureTime', 'depTime', 'departureTime']));
  const arrTime = normaliseTime(pick(sched, ['formattedArrivalTime', 'arrTime', 'arrivalTime']));
  if (!depDate || !depTime) return null;

  const carrier = asRecord(pick(leg, ['carrier', 'airline', 'operatingCarrier']));
  const flightNo = String(pick(leg, ['flightNumber', 'flightNo']) ?? (carrier ? pick(carrier, ['flightNumber', 'flightNo']) : '') ?? '').trim();

  return {
    depart: combineDateTime(depDate, depTime),
    arrive: arrTime ? combineDateTime(arrDate, arrTime) : '',
    flightNo,
    from: airportFrom(leg, 'departure'),
    to: airportFrom(leg, 'arrival'),
  };
}

function parseFlightsFromJson(apiJson: unknown): ParsedFlightModal | null {
  if (!apiJson || typeof apiJson !== 'object') return null;
  let out: ReturnType<typeof legFromJson> = null;
  let ret: ReturnType<typeof legFromJson> = null;

  const visit = (node: unknown, depth: number): void => {
    if (!node || typeof node !== 'object' || depth > 8 || (out && ret)) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    for (const [key, value] of Object.entries(node as Json)) {
      if (Array.isArray(value) && value.length) {
        const first = asRecord(value[0]);
        if (first) {
          if (!out && OUTBOUND_KEY.test(key)) out = legFromJson(first) ?? out;
          else if (!ret && INBOUND_KEY.test(key)) ret = legFromJson(first) ?? ret;
        }
      }
      visit(value, depth + 1);
    }
  };
  visit(apiJson, 0);

  const o = out as ReturnType<typeof legFromJson>;
  const r = ret as ReturnType<typeof legFromJson>;
  if (!o) return null;
  return {
    homeName: o.from.name,
    homeCode: o.from.code,
    destName: o.to.name,
    destCode: o.to.code,
    outDepart: o.depart,
    outArrive: o.arrive,
    retDepart: r?.depart ?? '',
    retArrive: r?.arrive ?? '',
    outFlightNo: o.flightNo,
    retFlightNo: r?.flightNo ?? '',
  };
}

// Reliable fallbacks read straight from the deal URL when the page text didn't
// yield a value — generic (any supplier), since dates and lodge codes are almost
// always in the URL even when the rendered text/regex is inconsistent.
// Outbound-date parameter names, widest vocabulary first. `from`/`to` are a
// DATE RANGE on some portals (easyJet's trade portal writes
// "?from=25-10-2026&to=01-11-2026") and a route on others ("?from=LBA") — which
// is safe to try either way, because a value is only accepted below once it has
// parsed to a real YYYY-MM-DD, and an airport code never does.
const URL_DATE_KEYS = [
  'start', 'date', 'when', 'traveldate', 'travel_date', 'checkin', 'arrival', 'depart',
  'from', 'datefrom', 'startdate', 'start_date', 'departdate', 'depart_date',
  'departuredate', 'departure_date', 'outbound', 'outbounddate', 'checkindate', 'check_in',
  // Cruise checkouts date the deal by its SAILING, never by a "checkin".
  'saildate', 'sail_date', 'sailingdate', 'sailing_date', 'embarkdate', 'embarkationdate',
  'cruisedate', 'cruise_date',
] as const;

function dateFromUrl(url: string): string {
  try {
    // Param names are matched case-INSENSITIVELY: portals spell the same key
    // every which way ("sailDate", "departDate", "CHECKIN"), and a key list can
    // never enumerate the casings.
    const params = new Map<string, string>();
    for (const [k, v] of new URL(url).searchParams) {
      if (!params.has(k.toLowerCase())) params.set(k.toLowerCase(), v);
    }
    for (const key of URL_DATE_KEYS) {
      const v = params.get(key);
      if (v) {
        const d = parseDate(v);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
      }
    }
  } catch {
    /* not a URL */
  }
  return '';
}
function lodgeCodeFromUrl(url: string): string {
  try {
    const last = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
    const m = last.match(/([a-z]{2,3}\d{3,})$/i); // e.g. "…-lp33338" → "lp33338"
    if (m) return m[1];
  } catch {
    /* not a URL */
  }
  return '';
}

// ── Supplier-agnostic fallbacks for overfitted specs ─────────────────────────
// Spec field rules are AI-generated from ONE example deal, and a bad generation
// can pin a rule to that example's literal value (a board_basis regex that just
// says "Half Board" matches nothing on a Self Catering deal). These fallbacks
// only run when the spec produced nothing, so a good spec always wins.

// The board-basis vocabulary is industry-standard — scan the page text for it
// directly. The EARLIEST match in the text wins (the deal summary renders
// before footer/filter links); on a tie the longer phrase wins so
// "All Inclusive Plus" isn't reported as "All Inclusive".
export const BOARD_BASIS_VOCAB = [
  'All Inclusive Plus', 'All Inclusive', 'Half Board Plus', 'Half Board',
  'Full Board Plus', 'Full Board', 'Bed and Breakfast', 'Bed & Breakfast',
  'Self Catering', 'Self-Catering', 'Room Only',
] as const;
export const BOARD_BASIS_CANONICAL: Record<string, string> = {
  'Bed & Breakfast': 'Bed and Breakfast',
  'Self-Catering': 'Self Catering',
};
function boardBasisFromText(pageText: string): string {
  let best: { index: number; term: string } | null = null;
  for (const term of BOARD_BASIS_VOCAB) {
    const index = pageText.toLowerCase().indexOf(term.toLowerCase());
    if (index === -1) continue;
    if (!best || index < best.index || (index === best.index && term.length > best.term.length)) {
      best = { index, term };
    }
  }
  return best ? (BOARD_BASIS_CANONICAL[best.term] ?? best.term) : '';
}

// Party size from the deal URL. Jet2-style room tokens ("r2c9r2c10" = a room of
// 2 adults + a child aged 9, a room of 2 adults + a child aged 10): adults are
// summed across rooms and each c-token is ONE child (its number is the AGE, not
// a count). Plain adults/children params are the generic fallback.
function occupancyFromUrl(url: string): { adults: number; children: number } | null {
  try {
    const params = new URL(url).searchParams;
    const occ = params.get('occupancy');
    if (occ && /^(?:r\d+(?:c\d+)*)+$/i.test(occ)) {
      let adults = 0;
      let children = 0;
      for (const m of occ.matchAll(/r(\d+)/gi)) adults += Number(m[1]);
      for (const _m of occ.matchAll(/c\d+/gi)) children += 1;
      if (adults > 0) return { adults, children };
    }
    const adults = Number(params.get('adults') ?? params.get('ad'));
    if (Number.isFinite(adults) && adults > 0) {
      const children = Number(params.get('children') ?? params.get('ch')) || 0;
      return { adults, children };
    }
    const rooms = occupancyFromRoomParams(params);
    if (rooms) return rooms;
  } catch {
    /* not a URL */
  }
  return null;
}

// Duration written into the page's own wording, e.g. "5-Night Hamburg &
// Rotterdam Cruise". Deliberately keyed on the SINGULAR, adjectival form
// ("5-night holiday", "7 night stay") — the plural ("2 nights") is what a
// duration PICKER prints for options the guest hasn't chosen, and reading one
// of those would report someone else's holiday length.
function nightsFromText(pageText: string): number {
  const m = /\b(\d{1,2})[-\s]night\b/i.exec(pageText);
  const n = m ? Number(m[1]) : 0;
  return n > 0 && n < 100 ? n : 0;
}

// Party size from INDEXED ROOM PARAMS — "r0a=2&r0c=0" (room 0: 2 adults, 0
// children), the shape cruise and multi-room checkouts use. Case-sensitive on
// purpose: the same URLs carry unrelated capitalised keys ("r0A=1102" is a
// price), and a value is only believed when it reads as a plausible headcount.
function occupancyFromRoomParams(params: URLSearchParams): { adults: number; children: number } | null {
  let adults = 0;
  let children = 0;
  let sawAdults = false;
  for (const [key, value] of params) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > 20) continue;
    if (/^r\d+a$/.test(key)) {
      adults += n;
      sawAdults = true;
    } else if (/^r\d+c$/.test(key)) {
      children += n;
    }
  }
  return sawAdults && adults > 0 ? { adults, children } : null;
}

// A RANGE value ("duration=8-14", a search window) is not a number, so Number() rejects it
// and the next key is tried; "cruiseDuration=14" is the exact length of the chosen sailing.
function nightsFromUrl(url: string): number {
  try {
    const params = new URL(url).searchParams;
    for (const key of ['cruiseDuration', 'duration', 'nights', 'los', 'no_of_nights']) {
      const v = Number(params.get(key));
      if (Number.isFinite(v) && v > 0 && v < 100) return v;
    }
  } catch {
    /* not a URL */
  }
  return 0;
}

// A date normalised to YYYY-MM-DD, or '' when the value isn't a date at all.
// parseDate hands back whatever it was given when nothing matches, which is
// fine for a best-effort field but not for one date that has to EQUAL another.
function isoDate(raw: string): string {
  if (!raw) return '';
  const d = parseDate(raw);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}

// The calendar day of a "YYYY-MM-DDTHH:mm" stamp, or '' if there isn't one.
function dateOnly(stamp: string | undefined): string {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(stamp ?? '');
  return m ? m[1] : '';
}

function addNights(isoDate: string, nights: number): string {
  if (!isoDate || !nights) return isoDate;
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + nights);
  return d.toISOString().slice(0, 10);
}

const MAX_DERIVED_NIGHTS = 60;
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}/;

function wholeDaysBetween(fromIso: string, toIso: string): number | null {
  if (!ISO_DAY_RE.test(fromIso) || !ISO_DAY_RE.test(toIso)) return null;
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

// Nights for a package holiday whose page never states them. CONSERVATIVE: only the plain case, where the
// outbound leg ARRIVES on the calendar day it departs (no overnight / red-eye, whose sold nights differ
// from the date arithmetic) and the return leg departs at or after 06:00 (a post-midnight departure
// belongs to the previous night's stay). Nights = return departure date - outbound departure date, 1..60,
// with exactly one outbound and one return leg. Anything else is 0 (the agent / AI handles it).
const MIN_RETURN_HOUR = 6;

export function deriveNightsFromFlights(
  flights: readonly { flight_type?: string; departure_date_time?: string; arrival_date_time?: string }[],
): number {
  const outbound = flights.filter((f) => f.flight_type === 'outbound');
  const ret = flights.filter((f) => f.flight_type === 'return');
  if (outbound.length !== 1 || ret.length !== 1) return 0;
  const out = outbound[0];
  const outDate = (out.departure_date_time ?? '').slice(0, 10);
  if (!ISO_DAY_RE.test(outDate) || (out.arrival_date_time ?? '').slice(0, 10) !== outDate) return 0;
  const retDeparture = ret[0].departure_date_time ?? '';
  const retTime = /T(\d{2}):(\d{2})/.exec(retDeparture);
  if (!retTime || Number(retTime[1]) < MIN_RETURN_HOUR) return 0;
  const nights = wholeDaysBetween(outDate, retDeparture);
  return nights !== null && nights >= 1 && nights <= MAX_DERIVED_NIGHTS ? nights : 0;
}

// A cruise port is never an airport: a spec rule that read the flight block's airport ("Tenerife South")
// into embarkation / debarkation has not found the port. Names compare case-insensitively; a 3-letter
// value compares with the flights' IATA codes.
export function isFlightAirportValue(
  value: string,
  flights: readonly { departing_airport?: string; departing_airport_name?: string; arrival_airport?: string; arrival_airport_name?: string }[],
): boolean {
  const v = value.trim().toLowerCase();
  if (!v) return false;
  return flights.some((f) =>
    [f.departing_airport, f.arrival_airport, f.departing_airport_name, f.arrival_airport_name].some((a) => !!a && a.trim().toLowerCase() === v),
  );
}

// An itinerary row's description can carry the time line beneath the port ("Santa Cruz de Tenerife,
// Tenerife\n\n Departs"); as a port name only the first line is wanted.
export function cleanPortName(description: string | undefined): string {
  return (description ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? '';
}

// Unrendered template text inside a value: an identifier with an underscore ("UA_only", "UA_typeLeft"),
// "{{...}}", "${...}", "%s", "[object Object]", or a bare undefined / null / NaN.
export const TEMPLATE_TOKEN_RE = /\b[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]+\b|\{\{|\$\{|%s|\[object Object\]|\b(?:undefined|null|NaN)\b/;

// Deterministic clean-up for a cabin / room name that carries template text ("outside cabin UA_only 2
// UA_typeLeft (other"): keep what precedes the first placeholder when it is a plausible name (>= 2 letters).
// Nothing usable before it leaves the value untouched, for the validator to flag.
export function cleanTemplateName(value: string): string {
  const m = TEMPLATE_TOKEN_RE.exec(value);
  if (!m) return value;
  const prefix = value.slice(0, m.index).replace(/[\s,;:(\-–]+$/u, '').trim();
  return (prefix.match(/\p{L}/gu)?.length ?? 0) >= 2 ? prefix : value;
}

// Itinerary rows that name no place (sea days, flights, embark-only days).
const NON_PLACE_ROW_RE = /at sea|cruising|fly|flight|embark only/i;

// True when the rows run 1, 2, 3 ... with no repeat, gap or step back (a day range yields consecutive rows).
function itineraryDaysAreSequential(rows: readonly { day: number }[]): boolean {
  return rows.every((r, i) => r.day === (rows[0]?.day ?? 1) + i) && (rows[0]?.day ?? 1) === 1;
}

// Spec keys that exist only for a sailing. A spec carrying any of them was
// written against a cruise page, which classifies the SUPPLIER — the spec is
// reused for every deal on that portal. Deliberately excludes the common
// fields (price, nights, operator…): those say nothing about the package type.
const CRUISE_SPEC_KEYS = [
  'cruise_line',
  'ship_name',
  'cruise_date',
  'cruise_title',
  'embarkation',
  'debarkation',
  'cabin_type',
  'cabin_number',
  'cruise_only',
] as const;

// ─── Cruise itinerary printed as a DAY / PORT table ──────────────────────────
// The day-by-day ports are the one part of a cruise page that no field rule can
// reach: it is a repeating table, not a scalar. A spec CAN declare an
// itineraryRegex, but the AI writes that from one example and it is the first
// thing to break — so the shape is also read here, supplier-neutrally:
//   Day  Port
//   1
//   Southampton, England
//   Departs at 5:00 pm
//   2
//   Cruising
//   Day at Sea
// A row is a line holding ONLY a day number (or "Day 3"), then the port on the
// next line and any detail line after it. Rows must run 1, 2, 3… without a gap,
// which is what keeps a page of prices or a numbered FAQ from parsing as an
// itinerary.
// A day cell, which is a NUMBER OR A RANGE: an overnight port call is printed
// as one row spanning two days ("8 - 9", "Days 8-9"). Stripping the non-digits
// out of that — which both readers below used to do — turned day 8-9 into day
// 89, and the run of days then broke at the range, truncating the itinerary.
const ITINERARY_DAY_LINE = /^(?:days?\s*)?(\d{1,2})(?:\s*[-–—]\s*(\d{1,2})?)?[\s.:)\t]*$/i;
// How many days one row may span. An overnight port call spans two, but a row
// is also how a line prints an unbroken block of SEA DAYS, and an ocean
// crossing is long: Cunard writes a transatlantic as "Day 7-13". A cap of 3
// silently collapsed that to day 7 alone — and because the days after it then
// no longer followed on, the rest of the itinerary was dropped too, ending a
// 28-day voyage at day 7. Still bounded, so a stray "1-99" cannot fabricate a
// hundred rows.
const MAX_DAY_RANGE = 21;
// The same shape read out of a longer string, for spec-supplied day values
// ("Day 8-9", "8 – 9").
function parseDayRange(raw: string): { start: number; end: number } | null {
  const m = /(\d{1,2})(?:\s*[-–—]\s*(\d{1,2}))?/.exec(raw);
  if (!m) return null;
  const start = Number(m[1]);
  const end = m[2] ? Number(m[2]) : start;
  // A range runs forwards and stays short; anything else is read as one day.
  return { start, end: end > start && end - start <= MAX_DAY_RANGE ? end : start };
}

// One row per day the cell covers, so an overnight port appears on both of its
// days instead of leaving a hole in the list.
function daysInRange(range: { start: number; end: number }): number[] {
  const days: number[] = [];
  for (let d = range.start; d <= range.end; d++) days.push(d);
  return days;
}

function parseItineraryTable(pageText: string): { day: number; description: string; sub_description?: string }[] {
  const lines = pageText.split('\n').map((l) => l.replace(/\s+/g, ' ').trim());
  // Every line that is just a day number (or a day range), with what it claims.
  const marks: { index: number; start: number; end: number }[] = [];
  lines.forEach((line, index) => {
    const m = ITINERARY_DAY_LINE.exec(line);
    if (!m) return;
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : start;
    marks.push({ index, start, end: end > start && end - start <= MAX_DAY_RANGE ? end : start });
  });

  const rows: { day: number; description: string; sub_description?: string }[] = [];
  let lastDay = 0;
  for (let i = 0; i < marks.length; i++) {
    // Days must run 1, 2, 3… without a gap — measured against the last day
    // COVERED, so a "8 - 9" row is followed by 10. That is what keeps a
    // numbered FAQ or a list of prices from parsing as an itinerary. A "1"
    // restarts the run, so a stray number earlier in the page can't hold it
    // hostage.
    if (marks[i].start !== lastDay + 1) {
      if (marks[i].start !== 1) continue;
      rows.length = 0;
    }
    // The row's content runs to the next day line — bounded, so the last row
    // can't swallow the rest of the page.
    const end = Math.min(marks[i + 1]?.index ?? lines.length, marks[i].index + 5);
    const content = lines
      .slice(marks[i].index + 1, end)
      .filter((l) => l && !l.startsWith('*') && l.length <= 80);
    if (!content.length) continue;
    for (const day of daysInRange(marks[i])) {
      rows.push({
        day,
        description: content[0],
        // "Departs at 5:00 pm", "Day at Sea", "From 7:00 am - 4:00 pm" — the
        // times the port line doesn't carry.
        ...(content[1] ? { sub_description: content[1] } : {}),
      });
    }
    lastDay = marks[i].end;
  }
  // Two rows is a coincidence; three consecutive days is an itinerary.
  return rows.length >= 3 ? rows : [];
}

// Runs a spec's itineraryRegex against a source string. Factored out of
// runExtractionSpec so the exact same logic can be retried against `deepText`
// (see the fallback below) without duplicating the day-range handling.
function buildItineraryFromRegex(
  source: string,
  itineraryRegex: string,
): { day: number; description: string; sub_description?: string }[] {
  const items: { day: number; description: string; sub_description?: string }[] = [];
  let re: RegExp | null;
  try {
    re = new RegExp(itineraryRegex, 'gi');
  } catch {
    re = null;
  }
  if (!re) return items;
  let i = 0;
  for (const m of source.matchAll(re)) {
    i += 1;
    // Ranges again: "Day 8-9" is days 8 AND 9, never day 89.
    const range = m[1] ? parseDayRange(String(m[1])) : null;
    const description = (m[2] ?? m[1] ?? '').trim();
    for (const day of range ? daysInRange(range) : [i]) items.push({ day, description });
  }
  return items;
}

// ─── Cruise itinerary printed as a PIPE-SEPARATED PORT LIST, no days at all ──
// A THIRD itinerary shape, alongside the day/port table above and a spec's own
// itineraryRegex. Measured on a live MSC Cruises capture (EXTRACTION_AUDIT.md,
// EXTRACTION_STATUS.md): MSC's cruise-summary page never prints a day/port
// table — it prints
//   Itinerary:
//   Santa Cruz De Tenerife | Puerto Del Rosario | Funchal (+ 3)
// with ZERO day-number lines anywhere in `text` OR `deepText`. parseItineraryTable
// needs a run of 1, 2, 3… and finds nothing; a stored itineraryRegex written
// against a "1 Portname" table (`^(\d+)\s+([A-Za-z ]+)`) can never match this
// shape either. Without this reader the cruise imports with no itinerary at all.
//
// The label is what keeps this HONEST: a bare pipe is common UI chrome on this
// exact page ("Aft | Deck 8 | Cabin 8235", "11:00 PM | Santa Cruz De
// Tenerife") — scanning the page for any pipe-separated line would read the
// cabin position as an itinerary. Only a line that follows a line consisting
// SOLELY of an itinerary label is ever considered.
export interface PortListItinerary {
  ports: string[];
  // MSC states "(+ 3)" after the last visible port: three more ports exist but
  // load only when "View itinerary" is clicked, so they are never in this
  // capture's DOM. Reported separately so the caller (the validator) can flag
  // the itinerary as partial rather than silently treating 3 ports as the
  // whole cruise.
  hiddenCount: number;
}

// "Itinerary" / "Itinerary:" / "Ports" / "Ports of call", case-insensitive,
// the WHOLE line (not merely present in it) — a heading, not a sentence that
// happens to contain the word (checkCruiseItineraryMissing's ITINERARY_MENTION_RE
// deliberately allows the word anywhere in prose; this one must not, or it
// would treat any itinerary-mentioning sentence as the label to read under).
const PORT_LIST_LABEL_RE = /^(?:itinerary|ports(?:\s+of\s+call)?)\s*:?\s*$/i;

// "(+ 3)" / "(+3)" trailing the last port — the count of ports the page says
// exist but didn't render.
const HIDDEN_COUNT_RE = /\s*\(\+\s*(\d+)\)\s*$/;

// Obvious chrome that would otherwise slip in as a fake "port" if it ever sat
// directly under a genuine label.
const PORT_LIST_CHROME_RE = /^(view itinerary|show more|read more|see more|see all|full itinerary)$/i;

// A real port name ("Santa Cruz De Tenerife", "Puerto Del Rosario", "Funchal")
// is short prose with no digits or currency in it. A schedule fragment
// ("11:00 PM", "Deck 8", "Cabin 8235") or a UI control fails at least one of
// these, which is what keeps the cabin-position line and the departure-time
// line out even if they ever ended up directly under a label.
function looksLikePort(entry: string): boolean {
  if (!entry) return false;
  if (entry.length > 40) return false;
  if (/[\d$£€]/.test(entry)) return false;
  if (PORT_LIST_CHROME_RE.test(entry)) return false;
  return true;
}

export function parsePortListItinerary(pageText: string): PortListItinerary {
  const lines = pageText.split('\n').map((l) => l.trim());
  for (let i = 0; i < lines.length; i++) {
    if (!PORT_LIST_LABEL_RE.test(lines[i])) continue;
    // The next NON-EMPTY line — MSC's label and list sit on adjacent lines,
    // but a blank line between them costs nothing to skip past.
    const valueLine = lines.slice(i + 1).find((l) => l);
    if (!valueLine || !valueLine.includes('|')) continue;

    const rawParts = valueLine.split('|').map((p) => p.trim()).filter(Boolean);
    if (rawParts.length < 2) continue; // one "port" is a coincidence, not an itinerary

    // Strip "(+ N)" off the LAST entry before the place-shape check runs, so
    // "Funchal (+ 3)" is read as the port "Funchal" plus a hidden count of 3,
    // not rejected for containing a digit.
    let hiddenCount = 0;
    const lastIndex = rawParts.length - 1;
    const hiddenMatch = HIDDEN_COUNT_RE.exec(rawParts[lastIndex]);
    if (hiddenMatch) {
      hiddenCount = Number(hiddenMatch[1]);
      rawParts[lastIndex] = rawParts[lastIndex].slice(0, hiddenMatch.index).trim();
    }

    const ports = rawParts.filter(looksLikePort);
    // Filtering can drop entries below 2 (the cabin-position and
    // departure-time false positives both fall to 0 or 1 survivors here) —
    // that is "not an itinerary", so keep scanning in case a later label on
    // the page introduces a genuine one.
    if (ports.length < 2) continue;

    return { ports, hiddenCount };
  }
  return { ports: [], hiddenCount: 0 };
}

// Reads the itinerary out of a PICKED section's own text (spec.itinerarySection).
// Order: the spec's itineraryRegex, the day/port table, the pipe port list, then the
// day-row reader for layouts those miss. A table read whose "ports" are mostly dates
// or times (a "Day 1 / Sat 12 Jun / Southampton" layout, where the table reader takes
// the date line as the port) is rejected so the day-row reader can take it.
function readItineraryFromSection(section: string, itineraryRegex: string | undefined): { day: number; description: string; sub_description?: string }[] {
  if (itineraryRegex) {
    const rows = buildItineraryFromRegex(section, itineraryRegex);
    if (rows.length) return rows;
  }
  const table = parseItineraryTable(section);
  if (table.length && table.filter((r) => isDateLine(r.description) || isTimeLine(r.description)).length * 2 < table.length) return table;
  const portList = parsePortListItinerary(section);
  if (portList.ports.length) return portList.ports.map((description, idx) => ({ day: idx + 1, description }));
  return parseItineraryDayRows(section);
}

// The value a labelled pair states, e.g. "Onboard" / "Freedom of the Seas".
// Cruise pages print their headline facts this way — label line, value line —
// and the label vocabulary is industry-standard, not supplier wording.
function labelledValue(pageText: string, label: RegExp): string {
  const lines = pageText.split('\n').map((l) => l.trim());
  for (let i = 0; i < lines.length; i++) {
    if (!label.test(lines[i])) continue;
    const value = lines.slice(i + 1).find((l) => l);
    if (value && value.length <= 80 && !label.test(value)) return value;
  }
  return '';
}

// ─── Flights section (picker's "Flights Section" pick) ────────────────────────
//
// The agent clicks the box wrapping ALL flight legs; deriveSpecFromPicks stores
// a stable heading line near it (and optionally the one after it) as
// spec.flightsSection. At runtime the section is cut out of the captured text
// by those two labels, so the flight parsers read the flights box ONLY and can
// no longer be fooled by the hotel/price text around it. PURE: no I/O.
export interface FlightsSectionSources {
  text?: string;
  deepText?: string;
  flightsText?: string;
}

const FLIGHTS_SECTION_DEFAULT_CHARS = 4_000;
export const FLIGHTS_SECTION_END_WINDOW = 6_000;

function normLabel(s: string): string {
  return s.trim().toLowerCase();
}

// Exact (trimmed, case-insensitive) line equality is preferred; a line that only
// STARTS with the label is the fallback when no line equals it.
function findLabelLine(lines: { line: string; offset: number }[], label: string, from: number, until: number): number {
  const want = normLabel(label);
  if (!want) return -1;
  let prefix = -1;
  for (let i = from; i < lines.length; i++) {
    if (lines[i].offset > until) break;
    const got = normLabel(lines[i].line);
    if (got === want) return i;
    if (prefix < 0 && got.startsWith(want)) prefix = i;
  }
  return prefix;
}

export type FlightsSectionKind = 'combined' | 'outbound' | 'return';

const DIRECTION_WINDOW_CHARS = 1_500;

function sectionSpecOf(spec: Pick<ExtractionSpec, 'flightsSection' | 'flightsOutboundSection' | 'flightsReturnSection'>, kind: FlightsSectionKind): FlightsSectionSpec | undefined {
  return kind === 'outbound' ? spec.flightsOutboundSection : kind === 'return' ? spec.flightsReturnSection : spec.flightsSection;
}

export interface CutSection {
  text: string;
  // The few non-empty lines right above the section (date headers like "26 / Aug").
  before: string[];
}

// Cuts one source. A COMBINED section ends at its end label (within 6000 chars)
// or after a default 4000. A DIRECTION section never uses a blind window: it
// ends at the FIRST of its unique end label, the other direction's start label
// further down, or a window sized from the picked block (lines x 1.5 + 5,
// capped at 1500 chars).
interface SectionLimits {
  defaultChars: number;
  endWindow: number;
}
const FLIGHTS_SECTION_LIMITS: SectionLimits = { defaultChars: FLIGHTS_SECTION_DEFAULT_CHARS, endWindow: FLIGHTS_SECTION_END_WINDOW };
// A long cruise lists dozens of days, so its window is wider than the flights one.
const ITINERARY_SECTION_DEFAULT_CHARS = 8_000;
export const ITINERARY_SECTION_END_WINDOW = 12_000;
const ITINERARY_SECTION_LIMITS: SectionLimits = { defaultChars: ITINERARY_SECTION_DEFAULT_CHARS, endWindow: ITINERARY_SECTION_END_WINDOW };

function cutSection(
  source: string,
  section: FlightsSectionSpec,
  direction: boolean,
  otherStartLabel?: string,
  limits: SectionLimits = FLIGHTS_SECTION_LIMITS,
): CutSection | null {
  const lines: { line: string; offset: number }[] = [];
  let offset = 0;
  for (const line of source.split('\n')) {
    lines.push({ line, offset });
    offset += line.length + 1;
  }
  const startIdx = findLabelLine(lines, section.startLabel, 0, Number.POSITIVE_INFINITY);
  if (startIdx < 0) return null;
  const start = lines[startIdx].offset;

  const before: string[] = [];
  for (let i = startIdx - 1; i >= 0 && before.length < 6; i--) {
    if (lines[i].line.trim()) before.unshift(lines[i].line.trim());
  }

  const ends: number[] = [];
  // An end label carrying a digit (an older pick that chose "Transport:  VS25") is one
  // deal's flight number: treated as absent rather than cutting at a stale line.
  if (section.endLabel && !/\d/.test(section.endLabel)) {
    const endIdx = findLabelLine(lines, section.endLabel, startIdx + 1, start + limits.endWindow);
    if (endIdx > startIdx) ends.push(lines[endIdx].offset);
  }
  if (!direction) {
    const end = ends.length ? ends[0] : start + limits.defaultChars;
    return { text: source.slice(start, end), before };
  }
  if (otherStartLabel) {
    const otherIdx = findLabelLine(lines, otherStartLabel, startIdx + 1, Number.POSITIVE_INFINITY);
    if (otherIdx > startIdx) ends.push(lines[otherIdx].offset);
  }
  // A real boundary (unique end label / the other direction's start) always wins;
  // the block-sized window is only the fallback when neither exists on the page.
  if (ends.length > 0) return { text: source.slice(start, Math.min(...ends)), before };
  const maxLines = Math.ceil((section.blockLines ?? 12) * 1.5) + 5;
  let seen = 0;
  let windowEnd = start + DIRECTION_WINDOW_CHARS;
  for (let i = startIdx; i < lines.length; i++) {
    if (!lines[i].line.trim()) continue;
    if (seen === maxLines) {
      windowEnd = Math.min(windowEnd, lines[i].offset);
      break;
    }
    seen++;
  }
  return { text: source.slice(start, Math.min(windowEnd, start + DIRECTION_WINDOW_CHARS)), before };
}

/**
 * Every place the picked section can be cut from, in runtime order: the source
 * the pick was verified on FIRST, then the visible page text, a flight-details
 * modal and the hidden deepText. Duplicates (same text) are removed.
 */
export function cutSectionCandidates(
  spec: Pick<ExtractionSpec, 'flightsSection' | 'flightsOutboundSection' | 'flightsReturnSection'>,
  sources: FlightsSectionSources,
  kind: FlightsSectionKind = 'combined',
): CutSection[] {
  const section = sectionSpecOf(spec, kind);
  if (!section?.startLabel?.trim()) return [];
  const other = kind === 'outbound' ? spec.flightsReturnSection : kind === 'return' ? spec.flightsOutboundSection : undefined;
  const ordered: (keyof FlightsSectionSources)[] = ['text', 'flightsText', 'deepText'];
  if (section.source) ordered.sort((a, b) => Number(b === section.source) - Number(a === section.source));
  const out: CutSection[] = [];
  for (const name of ordered) {
    const source = sources[name];
    if (!source) continue;
    const cut = cutSection(source, section, kind !== 'combined', other?.startLabel);
    if (cut && !out.some((o) => o.text === cut.text)) out.push(cut);
  }
  return out;
}

// ─── Heading pass: direction cards found WITHOUT any pick ─────────────────────
//
// Pages laid out outbound flight -> hotel -> return flight print each direction
// under its own heading line. Whole-line, case-insensitive: an inline
// "Departure: Saturday, August 21" inside a sentence is not a heading. A section
// runs from the heading to the next heading of the OTHER direction, a
// non-flight heading (Accommodation / Hotel / Price ...), or a window.
const OUTBOUND_HEADING_RE = /^(?:departure(?: transport)?|outbound(?: flights?)?|going out)$/i;
// A card marker (TUI's OUT / RTN ...) always belongs to the card parsers: it ends a heading
// section instead of being swallowed by it.
const LEG_LABEL_LINE_RE = /^(?:OUT|RTN|OUTBOUND|INBOUND|RETURN|DEPARTING|RETURNING)$/;
const RETURN_HEADING_RE = /^(?:return(?: transport)?|return flights?|inbound(?: flights?)?|coming back)$/i;
const NON_FLIGHT_HEADING_RE = /^(?:accommodation|hotels?|your room|rooms?|price\b.*|total price|trip summary|extras|transfers?|baggage)$/i;
const HEADING_WINDOW_LINES = 45;
const HEADING_WINDOW_CHARS = 2_500;

export function directionHeadingSections(source: string, kind: 'outbound' | 'return'): CutSection[] {
  const own = kind === 'outbound' ? OUTBOUND_HEADING_RE : RETURN_HEADING_RE;
  const other = kind === 'outbound' ? RETURN_HEADING_RE : OUTBOUND_HEADING_RE;
  const lines: { line: string; offset: number }[] = [];
  let offset = 0;
  for (const line of source.split('\n')) {
    lines.push({ line: line.trim(), offset });
    offset += line.length + 1;
  }
  const out: CutSection[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!own.test(lines[i].line)) continue;
    let end = lines.length;
    let seen = 0;
    for (let j = i + 1; j < lines.length; j++) {
      if (other.test(lines[j].line) || (LEG_LABEL_LINE_RE.test(lines[j].line) && !own.test(lines[j].line)) || NON_FLIGHT_HEADING_RE.test(lines[j].line) || lines[j].offset - lines[i].offset > HEADING_WINDOW_CHARS) {
        end = j;
        break;
      }
      if (lines[j].line && ++seen >= HEADING_WINDOW_LINES) {
        end = j + 1;
        break;
      }
    }
    const endOffset = end < lines.length ? lines[end].offset : source.length;
    const before: string[] = [];
    for (let k = i - 1; k >= 0 && before.length < 6; k--) if (lines[k].line) before.unshift(lines[k].line);
    out.push({ text: source.slice(lines[i].offset, endOffset), before });
  }
  return out;
}

/**
 * Every place the picked itinerary section (spec.itinerarySection) can be cut
 * from, in runtime order (verified source first, then text, flightsText,
 * deepText). Duplicates removed. PURE.
 */
export function itinerarySectionCandidates(spec: Pick<ExtractionSpec, 'itinerarySection'>, sources: FlightsSectionSources): string[] {
  const section = spec.itinerarySection;
  if (!section?.startLabel?.trim()) return [];
  const ordered: (keyof FlightsSectionSources)[] = ['text', 'flightsText', 'deepText'];
  if (section.source) ordered.sort((a, b) => Number(b === section.source) - Number(a === section.source));
  const out: string[] = [];
  for (const name of ordered) {
    const source = sources[name];
    if (!source) continue;
    const cut = cutSection(source, section, false, undefined, ITINERARY_SECTION_LIMITS);
    if (cut && !out.includes(cut.text)) out.push(cut.text);
  }
  return out;
}

/** The text of the picked itinerary section, or null when the spec has none or its start label isn't on this page. */
export function extractItinerarySection(spec: Pick<ExtractionSpec, 'itinerarySection'>, sources: FlightsSectionSources): string | null {
  return itinerarySectionCandidates(spec, sources)[0] ?? null;
}

export function flightsSectionCandidates(spec: Pick<ExtractionSpec, 'flightsSection'>, sources: FlightsSectionSources): string[] {
  return cutSectionCandidates(spec, sources, 'combined').map((c) => c.text);
}

/**
 * The text of the picked flights section, or null when the spec has none or its
 * start label isn't on this page. Searches the verified source, then text,
 * flightsText, deepText. `kind` selects the combined or a direction section.
 */
export function extractFlightsSection(
  spec: Pick<ExtractionSpec, 'flightsSection' | 'flightsOutboundSection' | 'flightsReturnSection'>,
  sources: FlightsSectionSources,
  kind: FlightsSectionKind = 'combined',
): string | null {
  return cutSectionCandidates(spec, sources, kind)[0]?.text ?? null;
}

// ─── Direction sections: one direction's legs, possibly several (connections) ──
//
// Layout (USAirtours-shaped; deepText splits "(LHR)" onto its own line):
//   Virgin Atlantic Airways - VS 25
//   Direct
//   20:05
//   Heathrow London (LHR)
//   7h 45m
//   22:50
//   John F Kennedy Intl (JFK)
//   +1 day
// A leg is a whole-line clock time, an airport, [duration], a whole-line clock
// time, an airport, [+N day]. A duration such as "7h 45m" is never a time. The
// date is printed ABOVE the section ("21 / Aug"), so it is read from `before`.
export interface DirectionLeg {
  flightNo: string;
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
  depart: string; // YYYY-MM-DDTHH:mm
  arrive: string;
}

const WHOLE_TIME_RE = /^(\d{1,2}):(\d{2})$/;
const DURATION_LINE_RE = /^(?:\d+\s*h(?:\s*\d+\s*m)?|\d+\s*m|direct|non-?stop|\d+\s*stops?)$/i;
const OVERNIGHT_LINE_RE = /^\+\s*(\d)\s*days?$/i;

function airportOf(line: string): { name: string; code: string } | null {
  const m = /^(.*?)\s*\(([A-Z]{3})\)$/.exec(line);
  if (m) return { name: m[1].trim(), code: m[2] };
  if (/^[A-Z]{3}$/.test(line) && !NOT_A_CODE.test(line)) return { name: '', code: line };
  return null;
}

const MONTH_WORD_RE = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?$/i;

function monthIndex(word: string): string {
  return MONTH_WORD_RE.test(word) ? (MONTHS[word.slice(0, 3).toLowerCase()] ?? '') : '';
}

// "21" + "Aug", or "21 Aug", or "21 Aug 2027" inside a few lines; nearest to the end wins.
function dayMonthIn(lines: string[]): { day: string; month: string; year: string } | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const full = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?(?:,?\s+(\d{4}))?$/.exec(lines[i]);
    if (full && monthIndex(full[2])) return { day: full[1].padStart(2, '0'), month: monthIndex(full[2]), year: full[3] ?? '' };
    if (i > 0 && /^\d{1,2}$/.test(lines[i - 1]) && monthIndex(lines[i])) {
      return { day: lines[i - 1].padStart(2, '0'), month: monthIndex(lines[i]), year: '' };
    }
  }
  return null;
}

// Year printed next to this exact day/month anywhere on the page ("21 Aug 2027",
// "August 21, 2027"); '' when the page never states it.
function yearForDayMonth(pageText: string, day: string, month: string): string {
  const name = Object.keys(MONTHS).find((k) => MONTHS[k] === month) ?? '';
  if (!name) return '';
  const d = String(Number(day));
  const dayFirst = new RegExp(`\\b0?${d}(?:st|nd|rd|th)?\\s+${name}[a-z]*\\.?,?\\s+(20\\d{2})\\b`, 'i').exec(pageText);
  if (dayFirst) return dayFirst[1];
  const monthFirst = new RegExp(`\\b${name}[a-z]*\\.?\\s+0?${d}(?:st|nd|rd|th)?,?\\s+(20\\d{2})\\b`, 'i').exec(pageText);
  return monthFirst ? monthFirst[1] : '';
}

const KNOWN_CARRIERS = /^(TUI|EZY|RYR|BAW|EXS|TCX|AFR|JET)$/;

function plausibleDirectionLeg(leg: DirectionLeg): boolean {
  const codeOk = (c: string): boolean => /^[A-Z]{3}$/.test(c) && !KNOWN_CARRIERS.test(c);
  return codeOk(leg.fromCode) && codeOk(leg.toCode) && leg.fromCode !== leg.toCode && leg.arrive > leg.depart;
}

export function parseDirectionLegs(
  sectionText: string,
  before: string[],
  hints: { pageText: string; fallbackDate: string; yearHint: string; notBefore: string },
): DirectionLeg[] | null {
  // Join a "(XXX)" that deepText put on its own line back onto the name above it.
  const raw = sectionText.split('\n').map((l) => l.trim()).filter(Boolean);
  const lines: string[] = [];
  for (const l of raw) {
    if (/^\([A-Z]{3}\)$/.test(l) && lines.length) lines[lines.length - 1] = `${lines[lines.length - 1]} ${l}`;
    else lines.push(l);
  }

  const legs: DirectionLeg[] = [];
  let cursor = 0; // start of the lines belonging to the next leg
  let prevArrivalDate = '';
  let anchorDate = hints.notBefore;
  let i = 0;
  while (i < lines.length) {
    if (!WHOLE_TIME_RE.test(lines[i])) {
      i++;
      continue;
    }
    const depTime = normaliseClockTime(lines[i]);
    const from = airportOf(lines[i + 1] ?? '');
    let j = i + 2;
    while (j < lines.length && DURATION_LINE_RE.test(lines[j])) j++;
    const arrTime = WHOLE_TIME_RE.test(lines[j] ?? '') ? normaliseClockTime(lines[j]) : '';
    const to = arrTime ? airportOf(lines[j + 1] ?? '') : null;
    if (!depTime || !from || !arrTime || !to) {
      i++;
      continue;
    }
    // "+1 day" sits right after the arrival airport; the next leg's lines (airline,
    // "Direct") begin immediately after it, so k stops there and no further.
    let k = j + 2;
    let overnight = 0;
    for (let probe = j + 2; probe < lines.length && probe <= j + 3 && !WHOLE_TIME_RE.test(lines[probe]); probe++) {
      const m = OVERNIGHT_LINE_RE.exec(lines[probe]);
      if (m) {
        overnight = Number(m[1]);
        k = probe + 1;
        break;
      }
    }

    const preamble = lines.slice(cursor, i);
    // Flight number: "… Airways - VS 25" / "(VS25)" above the times, else "Transport: VS25" below.
    let flightNo = '';
    for (let p = preamble.length - 1; p >= 0 && !flightNo; p--) {
      const m = /\s[-–]\s*([A-Z][A-Z0-9]\s?\d{1,4}[A-Z]?)$/.exec(preamble[p]) ?? /\(([A-Z][A-Z0-9]\s?\d{1,4})\)/.exec(preamble[p]);
      if (m) flightNo = m[1].replace(/\s+/g, '');
    }
    const nextTime = lines.findIndex((l, idx) => idx >= j + 2 && WHOLE_TIME_RE.test(l));
    const after = lines.slice(j + 2, nextTime < 0 ? lines.length : nextTime);
    if (!flightNo) {
      for (const l of after) {
        const m = /^Transport:\s*([A-Z][A-Z0-9]\s?\d{1,4})\b/i.exec(l);
        if (m) {
          flightNo = m[1].replace(/\s+/g, '').toUpperCase();
          break;
        }
      }
    }

    // Date: printed in the leg's own lines, else just above the section (first
    // leg), else the previous leg's arrival day (a connection), else the deal date.
    const own = dayMonthIn(preamble);
    const above = legs.length === 0 ? dayMonthIn(before) : null;
    const stated = own ?? above;
    let departDate = '';
    if (stated) {
      const year = stated.year || yearForDayMonth(hints.pageText, stated.day, stated.month) || (anchorDate ? anchorDate.slice(0, 4) : hints.yearHint);
      if (year) {
        departDate = `${year}-${stated.month}-${stated.day}`;
        // A year taken from an anchor can land before it (a Jan return after a Dec outbound).
        if (!stated.year && anchorDate && departDate < anchorDate) departDate = `${Number(year) + 1}-${stated.month}-${stated.day}`;
      }
    } else if (prevArrivalDate) {
      departDate = prevArrivalDate;
    } else {
      departDate = hints.fallbackDate;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(departDate)) return null;

    let arriveDate = overnight ? addNights(departDate, overnight) : departDate;
    if (!overnight && arrTime < depTime) arriveDate = addNights(departDate, 1);

    const leg: DirectionLeg = {
      flightNo,
      fromCode: from.code,
      fromName: from.name,
      toCode: to.code,
      toName: to.name,
      depart: `${departDate}T${depTime}`,
      arrive: `${arriveDate}T${arrTime}`,
    };
    if (!plausibleDirectionLeg(leg)) return null;
    legs.push(leg);
    prevArrivalDate = arriveDate;
    anchorDate = departDate;
    cursor = k;
    i = k;
  }
  if (legs.length === 0) return null;
  // The legs of one direction form a journey: each starts where the previous ended, and the
  // journey never ends back at its own origin (that is an out-and-back read as one direction).
  for (let n = 1; n < legs.length; n++) if (legs[n].fromCode !== legs[n - 1].toCode) return null;
  if (legs.length > 1 && legs[legs.length - 1].toCode === legs[0].fromCode) return null;
  return legs;
}

// Airport codes: three capitals that are not a carrier/furniture word.
function airportCodesIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b[A-Z]{3}\b/g)) if (!NOT_A_CODE.test(m[0])) out.add(m[0]);
  return out;
}

/**
 * A connection or multi-leg itinerary. Judged on structure, not raw counts:
 * more than 2 distinct airports (an out-and-back has exactly 2) or more than 2
 * distinct flight numbers. Raw clock-time counting is only a last resort when no
 * airport code can be read at all. Prices ("£1.50"), durations, aircraft types
 * (A320) and postcodes are ignored so they can't look like legs.
 */
export function looksMultiLeg(sectionText: string): boolean {
  const cleaned = sectionText
    .replace(/[A-Z]{1,2}\d{1,2}[A-Z]?\s?\d[A-Z]{2}\b/g, ' ') // postcodes
    .replace(/\b[AB]\d{3}\b/g, ' ') // aircraft types
    .replace(/duration\W{0,3}\d{1,2}[:.]\d{2}/gi, ' ');
  if (airportCodesIn(cleaned).size > 2) return true;
  const numbers = new Set(cleaned.match(/\b(?:[A-Z]{2}\d{2,4}|[A-Z]\d{3,4})\b/g) ?? []);
  if (numbers.size > 2) return true;
  if (airportCodesIn(cleaned).size > 0) return false;
  const times = new Set<string>();
  for (const m of cleaned.matchAll(/(?<![\d:.]|[£$€]\s?)(\d{1,2}[:.]\d{2})(?!\d)/g)) {
    const t = normaliseClockTime(m[1]);
    if (t) times.add(t);
  }
  return times.size > 4;
}

// What happened with a direction section on this page (null = the spec has none).
export interface DirectionSectionInfo {
  found: boolean;
  text: string | null;
  // True when the direction parser read at least one plausible leg from it.
  parsed: boolean;
}

// What happened with spec.itinerarySection on this page (null = the spec has none).
export interface ItinerarySectionInfo {
  found: boolean;
  text: string | null;
  // True when the section's own text produced the itinerary (a whole-page
  // fallback does not count).
  parsedFromSection: boolean;
}

export interface FlightsSectionInfo {
  found: boolean;
  text: string | null;
  multiLeg: boolean;
  // True when the text parsers produced a PLAUSIBLE read of the section alone.
  parsedFromSection: boolean;
  // True when the operator's booking JSON supplied the flights (nothing to rescue).
  fromApiJson: boolean;
}

// Words that are carriers, not airports. A parser that "found" one of these as a
// leg's airport read the airline line of a card, not a route.
const AIRLINE_TOKENS = new Set(['TUI', 'BA', 'EZY', 'U2', 'LS', 'FR', 'W6', 'VS', 'RYR', 'BAW', 'EXS', 'TCX', 'AFR', 'JET']);

/**
 * Safety net on the section parsers: a read is rejected when any airport code is
 * not a 3-letter code printed as its own token in the section, is a carrier
 * token, departure == arrival airport, or any leg lands at/before it departs.
 */
export function isPlausibleSectionParse(parsed: ParsedFlightModal, sectionText: string): boolean {
  const codes = [parsed.homeCode ?? '', parsed.destCode].filter(Boolean);
  for (const code of codes) {
    if (!/^[A-Z]{3}$/.test(code) || AIRLINE_TOKENS.has(code) || !new RegExp(`(?<![A-Za-z0-9])${code}(?![A-Za-z0-9])`).test(sectionText)) return false;
  }
  if (parsed.homeCode && parsed.destCode && parsed.homeCode === parsed.destCode) return false;
  const after = (depart: string, arrive: string): boolean => !depart || !arrive || arrive > depart;
  return after(parsed.outDepart, parsed.outArrive) && after(parsed.retDepart, parsed.retArrive);
}

function parseFlightsFromSectionText(section: string, homeNameHint: string): ParsedFlightModal | null {
  const attempts: (ParsedFlightModal | null)[] = [
    parseFlightModal(section, homeNameHint),
    parseFlightList(section),
    parseFlightInlineLegs(section),
    parseFlightLegCards(section),
  ];
  return attempts.find((p): p is ParsedFlightModal => p !== null && isPlausibleSectionParse(p, section)) ?? null;
}

export interface ExtractionRunContext {
  title: string;
  text: string;
  url: string;
  apiJson?: unknown;
  images?: { src: string; w?: number; h?: number; context?: string }[];
  headings?: string[]; // the page's h1/h2 text, document order
  flightsText?: string; // text of a flight-details modal, if one was opened
  deepText?: string; // see runExtractionSpecDetailed
}

/**
 * Runs a declarative extraction spec against a captured DOM and returns a
 * fully-formed ScraperJson (scalar fields from the spec; structured arrays —
 * flights, transfers, luggage — derived by fixed convention).
 */
export function runExtractionSpec(spec: ExtractionSpec, ctx: ExtractionRunContext, scrapedAt: string): ScrapedQuoteJson {
  return runExtractionSpecDetailed(spec, ctx, scrapedAt).quote;
}

/**
 * Same as runExtractionSpec, plus what happened with spec.flightsSection (null
 * when the spec has none) so the service layer can decide on an AI fallback.
 */
export function runExtractionSpecDetailed(
  spec: ExtractionSpec,
  ctx: Omit<ExtractionRunContext, 'deepText'> & {
    // The full DOM text INCLUDING collapsed/hidden nodes and open shadow
    // roots — unlike `text` (document.body.innerText), which excludes
    // anything not rendered. Exists because a Royal Caribbean checkout
    // captured with its "View Ports" drawer collapsed had the WHOLE
    // day-by-day itinerary missing from `text`, even though the content was
    // in the DOM the entire time (an image inside the drawer WAS captured,
    // and "Itinerary" was in `headings`). Optional and absent on every
    // capture made before this field existed — everything below that reads
    // it degrades to today's behaviour exactly when it's undefined.
    deepText?: string;
  },
  scrapedAt: string,
): {
  quote: ScrapedQuoteJson;
  flightsSection: FlightsSectionInfo | null;
  directionSections: { outbound: DirectionSectionInfo | null; return: DirectionSectionInfo | null };
  itinerarySection: ItinerarySectionInfo | null;
  // Fields whose picked rule resolved empty and whose attached `backup` rule produced the value instead.
  backupFields: string[];
  // True ONLY when the cruise block's line came from the tour-operator substitution (no rule, constant or
  // static fallback produced a cruise_line).
  cruiseLineFromOperator: boolean;
  // True when no_of_nights was derived from the flight dates (the page stated none).
  nightsDerivedFromFlights: boolean;
} {
  const text = (ctx.text || '').slice(0, 40_000);
  // Booking-JSON images first: they're the complete list, whereas the rendered
  // <img> set is whatever lazy-loading happened to have reached.
  const hotelImages = selectGalleryImages(
    [...imagesFromJson(ctx.apiJson, spec.imageJsonPaths).map((src) => ({ src })), ...(ctx.images ?? [])],
    spec,
    ctx.url,
  );
  // Image URLs, joined, so a spec field rule can read them (from: 'images') —
  // e.g. a destination code that only appears in image filenames.
  const imagesText = (ctx.images ?? []).map((i) => i.src).join('\n');
  // Headings, one per line in document order, for from: 'headings' rules. The
  // deal's headline is here; in the page body it is an unanchorable line.
  const headingsText = (ctx.headings ?? []).join('\n');
  // deepText carries collapsed drawers, closed tabs and pre-rendered
  // alternatives on top of the visible page, so it routinely runs several
  // times longer than `text` — capped more generously than the 40k above so
  // the very content this field exists for (a hidden itinerary well down a
  // long checkout page) isn't the part that gets truncated away.
  const deepText = ctx.deepText ? ctx.deepText.slice(0, 200_000) : undefined;
  const c = { ...ctx, text, imagesText, headingsText, deepText };

  const f: Record<string, string | number> = { ...(spec.constants ?? {}) };
  const backupFields: string[] = [];
  for (const [key, rule] of Object.entries(spec.fields ?? {})) {
    // children/infants are read next to wherever `adults` was read, never
    // independently — see resolvePartyField's comment for why (the Jet2
    // room-capacity bug this exists to close). `adults` itself always goes
    // through plain resolveField, unchanged.
    let value: string | number;
    if (key === 'children' || key === 'infants') {
      value = resolvePartyField(rule, c, spec.fields?.adults);
    } else {
      const resolved = resolveFieldDetailed(rule, c);
      value = resolved.value;
      if (resolved.usedBackup) backupFields.push(key);
    }
    // A rule that matched NOTHING must not wipe a constant of the same name.
    // The AI writes both — it is told to declare tour_operator as a constant
    // AND to try to extract every common field — so a spec routinely
    // carries a constant and a rule for one key. The rule then returned '' on
    // any page whose wording it didn't fit, blanking a value the spec author
    // had stated outright. `tour_operator` blanking this way is what left the
    // quote form's operator dropdown empty on captured imports, while the
    // file-upload path (whose JSON carries the name directly, no spec involved)
    // kept working.
    //
    // A constant is an explicit statement; an empty match is "found nothing".
    // The explicit statement wins. Rules that DO match still override, and a
    // rule with a `fallback` still applies it (resolveField returns the
    // fallback, which is not empty). Mirrors applyScalarOverrides, which has
    // always guarded this way.
    if (isEmpty(value) && f[key] !== undefined && f[key] !== '') continue;
    f[key] = value;
  }

  // Party size / duration: the URL is authoritative when the spec's text rules
  // missed (the deal URL almost always carries occupancy + duration params).
  const occupancy = occupancyFromUrl(ctx.url);
  const adults = nbr(f.adults) || occupancy?.adults || 2;
  const nights = nbr(f.no_of_nights) || nightsFromUrl(ctx.url) || nightsFromText(ctx.title) || nightsFromText(text);
  const pricePerPerson = nbr(f.price_per_person);
  const total = nbr(f.sales_price) || pricePerPerson * adults;
  const departureName = str(f.departure_airport_name);
  const departureCode = str(f.departure_airport);
  // Destination airport comes from the flight modal below, or spec field rules
  // (which may read text/url/images) — nothing supplier-specific in code.
  const arrivalName = str(f.arrival_airport_name);
  const arrivalCode = str(f.arrival_airport);
  const transferType = str(f.transfer_type) || 'None';

  // Geo hierarchy. The form resolves Country > Destination > Resort >
  // Accommodation as a chain, so a hole in the middle orphans everything below
  // it — a resort cannot be created without a destination, nor a hotel without
  // a resort. Portals legitimately publish fewer than four levels: an island
  // nation is a country with no separate destination ("IN MALDIVES"), and a
  // city break has no resort. Carry the nearest level above down into the gap
  // so the hotel still lands somewhere, rather than dropping it.
  const country = str(f.country);
  const destination = str(f.destination) || country;
  const resort = str(f.resort) || destination;

  // Luggage from a repeated pattern, e.g. "(2) 22kg baggage".
  const luggage: string[] = [];
  if (spec.luggageRegex) {
    const re = (() => {
      try {
        return new RegExp(spec.luggageRegex, 'gi');
      } catch {
        return null;
      }
    })();
    if (re) {
      for (const m of text.matchAll(re)) {
        const label = m[2] ? `${m[1]} × ${m[2]}` : m[1] ?? m[0];
        if (!luggage.includes(label)) luggage.push(label); // pages repeat the panel — dedupe
      }
    }
  }

  const transfers: ScrapedTransferJson[] =
    transferType !== 'None'
      ? [{ tour_operator: str(f.tour_operator) || 'Supplier', note: transferType, cost: 0, is_included_in_package: true }]
      : [];

  // Prefer a flight-details modal (real times + destination name/code) when one
  // was captured; otherwise fall back to home name (page) + destination code
  // (image) with date-only times.
  // Four conventions, all supplier-neutral: a "Depart:/Arrive:" details modal
  // (Jet2-shaped), a stacked itinerary printed in the page's own text
  // (easyJet-shaped), one-sentence legs (Vista-shaped) and OUT/RTN leg cards
  // (TUI-shaped). The modal wins when present because it is unambiguous;
  // the list is searched in the modal text first, then the page body, since
  // some portals render the itinerary inline with no modal at all.
  // The operator's own booking JSON wins outright when the page carries one:
  // it is already structured, so nothing is inferred. The text layouts below
  // remain for pages that embed no such record.
  //
  // A picked flights section (spec.flightsSection) is read FIRST, on its own
  // text only; the whole-page chain below is the fallback when it yields nothing.
  //
  // The section may be cut from several sources (visible text, modal, deepText);
  // the first one that parses plausibly wins, else the first one found is kept
  // (so the AI fallback has something to read).
  const apiModal = parseFlightsFromJson(ctx.apiJson);
  const sectionCandidates = spec.flightsSection ? flightsSectionCandidates(spec, { flightsText: ctx.flightsText, deepText, text }) : [];
  let sectionText: string | null = sectionCandidates[0] ?? null;
  let sectionModal: ParsedFlightModal | null = null;
  for (const candidate of sectionCandidates) {
    const parsed = parseFlightsFromSectionText(candidate, departureName);
    if (parsed) {
      sectionText = candidate;
      sectionModal = parsed;
      break;
    }
  }
  const flightsSection: FlightsSectionInfo | null = spec.flightsSection
    ? {
        found: sectionText !== null,
        text: sectionText,
        multiLeg: sectionText ? looksMultiLeg(sectionText) : false,
        parsedFromSection: sectionModal !== null,
        fromApiJson: apiModal !== null,
      }
    : null;
  const modal =
    apiModal ??
    sectionModal ??
    parseFlightModal(ctx.flightsText, departureName) ??
    parseFlightList(ctx.flightsText) ??
    parseFlightList(text) ??
    parseFlightInlineLegs(ctx.flightsText) ??
    parseFlightInlineLegs(text) ??
    parseFlightLegCards(ctx.flightsText) ??
    parseFlightLegCards(text);

  // Direction-specific sections (outbound flight -> hotel -> return flight pages):
  // each is parsed on its own and every leg is forced to its direction.
  const travelHint = isoDate(str(f.cruise_date)) || isoDate(str(f.travel_date)) || dateFromUrl(ctx.url);
  const sectionSources = { flightsText: ctx.flightsText, deepText, text };
  const pageForYears = deepText ? `${text}\n${deepText}` : text;
  // Precedence per direction:
  //   1. the operator's booking JSON (apiModal) wins outright;
  //   2. a PICKED direction section for that direction;
  //   3. the generic chain above (modal / list / inline / leg cards / combined section);
  //   4. only for a direction still EMPTY after that: the direction-heading pass.
  const apiWins = apiModal !== null;
  const genericHas = (kind: 'outbound' | 'return'): boolean =>
    modal !== null && !!(kind === 'outbound' ? modal.outDepart : modal.retDepart);
  const directionOf = (kind: 'outbound' | 'return', notBefore: string): { info: DirectionSectionInfo | null; legs: DirectionLeg[] | null } => {
    const hints = {
      pageText: pageForYears,
      fallbackDate: kind === 'outbound' ? travelHint : nights > 0 ? addNights(travelHint, nights) : '',
      yearHint: travelHint.slice(0, 4),
      notBefore,
    };
    const tryParse = (cuts: CutSection[]): { cut: CutSection; legs: DirectionLeg[] } | null => {
      for (const cut of cuts) {
        const parsed = parseDirectionLegs(cut.text, cut.before, hints);
        if (parsed) return { cut, legs: parsed };
      }
      return null;
    };
    const picked = kind === 'outbound' ? spec.flightsOutboundSection : spec.flightsReturnSection;
    const candidates = picked ? cutSectionCandidates(spec, sectionSources, kind) : [];
    let chosen: CutSection | null = candidates[0] ?? null;
    const pickedFound = tryParse(candidates);
    if (pickedFound) chosen = pickedFound.cut;

    let legs: DirectionLeg[] | null = null;
    if (!apiWins) {
      if (pickedFound) legs = pickedFound.legs;
      else if (!genericHas(kind)) {
        const combined = spec.flightsSection ? flightsSectionCandidates(spec, sectionSources) : [];
        const headingFound =
          tryParse(combined.flatMap((c) => directionHeadingSections(c, kind))) ??
          tryParse([ctx.flightsText, text, deepText].flatMap((src) => (src ? directionHeadingSections(src, kind) : [])));
        legs = headingFound ? headingFound.legs : null;
      }
    }
    return {
      info: picked ? { found: chosen !== null, text: chosen?.text ?? null, parsed: legs !== null || apiWins || genericHas(kind) } : null,
      legs,
    };
  };
  const outDirection = directionOf('outbound', '');
  const retDirection = directionOf('return', outDirection.legs?.[0]?.depart.slice(0, 10) ?? travelHint);
  const directionSections = { outbound: outDirection.info, return: retDirection.info };

  // A picked itinerary section: cut from the verified source first, else text /
  // modal / deepText. `itinerarySectionText` ends up as the candidate that parsed,
  // else the first one found (so the AI fallback has something to read).
  const itineraryCandidates = spec.itinerarySection ? itinerarySectionCandidates(spec, { flightsText: ctx.flightsText, deepText, text }) : [];
  let itinerarySectionText: string | null = itineraryCandidates[0] ?? null;
  let itineraryParsedFromSection = false;

  // Prefer the extracted date; fall back to the deal URL (reliable) when the
  // page text didn't yield one; last, take the date off the outbound flight.
  //
  // The flight fallback is what saves a portal whose URL names its dates
  // something dateFromUrl doesn't recognise AND whose spec rule missed: the
  // itinerary block above has already been parsed into a real departure
  // timestamp, so the date IS on the page, just not anywhere the two earlier
  // sources look. Without it travel_date imported empty — and because
  // check_in_date_time and the return leg's fallback times are derived from
  // it, an empty travel_date emptied those too.
  //
  // A CRUISE HAS ONE DATE: the sailing. cruise_date is therefore resolved first
  // and becomes the travel date, so the two can never disagree and everything
  // derived from travel_date — the return date, check_in_date_time, the flight
  // fallback times — lines up with the sailing. It is normalised on the way in:
  // a spec rule captures the page's own wording ("21 Jun 2027") unless it
  // declares transform:'date', and that reached the form as text the date field
  // could not read.
  // dateFromUrl outranks the raw, unparsed f.travel_date on purpose. A rule can
  // capture prose like "Jul 02" that isoDate correctly rejects as not-ISO — if
  // the raw string were tried before the URL, that non-date text would win over
  // a perfectly good URL date and flow into returnDate and check_in_date_time
  // as-is. The raw value is kept as the very last resort (not deleted) because
  // some supplier relies on it when neither the URL nor a modal date exist.
  const sailDate = isoDate(str(f.cruise_date));
  const travelDate =
    sailDate ||
    isoDate(str(f.travel_date)) ||
    dateFromUrl(ctx.url) ||
    dateOnly(modal?.outDepart) ||
    dateOnly(outDirection.legs?.[0]?.depart) ||
    str(f.travel_date);
  const returnDate = addNights(travelDate, nights);
  const destName = modal?.destName || arrivalName;
  const destCode = modal?.destCode || arrivalCode;
  const homeName = modal?.homeName || departureName;
  const homeCode = departureCode || modal?.homeCode || '';

  // Last resort for times: SPEC FIELDS holding a bare "HH:MM". Some portals
  // never render an itinerary but do publish the departure times in their
  // analytics blob as loose values (Jet2's dataLayer keeps them in
  // dimension19/dimension20), which no itinerary parser can recognise. Naming
  // them as ordinary fields lets a spec point a jsonPath at them — config, not
  // another supplier-specific branch in here. Only used when the parsers above
  // found nothing, since a real itinerary is always better.
  const withTime = (date: string, field: string): string => {
    const t = normaliseTime(str(f[field]));
    return date && t ? `${date}T${t}` : date;
  };

  const baseFlights: ScrapedFlightJson[] =
    homeName || destCode || destName
      ? [
          {
            flight_number: modal?.outFlightNo ?? str(f.outbound_flight_number), flight_type: 'outbound',
            departing_airport: homeCode, departing_airport_name: homeName,
            departure_date_time: modal?.outDepart || withTime(travelDate, 'outbound_depart_time'),
            arrival_airport: destCode, arrival_airport_name: destName,
            arrival_date_time: modal?.outArrive || withTime(travelDate, 'outbound_arrive_time'),
          },
          {
            flight_number: modal?.retFlightNo ?? str(f.inbound_flight_number), flight_type: 'return',
            departing_airport: destCode, departing_airport_name: destName,
            departure_date_time: modal?.retDepart || withTime(returnDate, 'inbound_depart_time'),
            arrival_airport: homeCode, arrival_airport_name: homeName,
            arrival_date_time: modal?.retArrive || withTime(returnDate, 'inbound_arrive_time'),
          },
        ]
      : [];

  // A direction whose section parsed REPLACES that direction's legs (any number
  // of them); the other direction keeps whatever the combined section / whole-page
  // parsers produced. Outbound legs first, then return legs.
  const directionJson = (legs: DirectionLeg[], type: 'outbound' | 'return'): ScrapedFlightJson[] =>
    legs.map((l) => ({
      flight_number: l.flightNo, flight_type: type,
      departing_airport: l.fromCode, departing_airport_name: l.fromName, departure_date_time: l.depart,
      arrival_airport: l.toCode, arrival_airport_name: l.toName, arrival_date_time: l.arrive,
    }));
  const flights: ScrapedFlightJson[] =
    outDirection.legs || retDirection.legs
      ? [
          ...(outDirection.legs ? directionJson(outDirection.legs, 'outbound') : baseFlights.filter((l) => l.flight_type === 'outbound')),
          ...(retDirection.legs ? directionJson(retDirection.legs, 'return') : baseFlights.filter((l) => l.flight_type === 'return')),
        ]
      : baseFlights;

  const result: ScrapedQuoteJson = {
    source_url: ctx.url,
    scraped_at: scrapedAt,
    tour_operator: str(f.tour_operator),
    travel_date: travelDate,
    no_of_nights: nights,
    adults,
    children: nbr(f.children) || occupancy?.children || 0,
    infants: nbr(f.infants),
    sales_price: total,
    price_per_person: pricePerPerson,
    // Hardcoded, not read from the spec: this business is UK-only/GBP-only
    // (deal capture also restricts departure airports to the UK for the same
    // reason), so there is no per-deal currency to detect. The AI is no
    // longer told to extract or declare one (extraction-ai.service.ts), and a
    // spec stored before this change may still carry a "currency" field rule
    // or constant (e.g. Royal Caribbean's old selectedCurrencyCode rule) —
    // that value is deliberately never read here, so it sits inert rather
    // than needing to be stripped from every stored spec.
    currency: 'GBP',
    discount: nbr(f.discount),
    tourist_tax_total: nbr(f.tourist_tax_total),
    promotion_code: str(f.promotion_code),
    promotion_discount: nbr(f.promotion_discount),
    country,
    destination,
    resort,
    accommodation: str(f.accommodation),
    // The portal's own headline for the deal. Falls back to the hotel name,
    // which is what most portals put in that heading anyway — so a supplier
    // whose spec has no quote_title rule still gets a titled quote instead of a
    // blank one.
    //
    // ON A CRUISE THE VOYAGE NAME *IS* THE QUOTE TITLE — "Southern Caribbean &
    // Aruban Nights" is what the agent wants on the quote, not the ship or the
    // cabin, which is all `accommodation` holds on a sailing. The reverse
    // fallback has always existed (cruise_title borrows quote_title, below), so
    // without this one a spec that names only the voyage produced a titled
    // cruise and an untitled quote. `cruise_title` is only ever set by a spec
    // that declares it, so this is cruise-only in practice without needing the
    // package type, which isn't resolved yet at this point.
    quote_title: str(f.quote_title) || str(f.cruise_title) || str(f.accommodation),
    board_basis: str(f.board_basis) || boardBasisFromText(text),
    room_type: cleanTemplateName(str(f.room_type)),
    check_in_date_time: travelDate,
    transfer_type: transferType,
    hotel_description: str(f.hotel_description),
    hotel_images: hotelImages,
    room_images: [],
    flights,
    transfers,
    included_luggage: luggage,
    star_rating: str(f.star_rating),
    review_score: f.review_score != null && f.review_score !== '' ? nbr(f.review_score) : null,
  };

  // ─── Cruise Package: added only when the page is a cruise ──────────────────
  // (client detects a cruise from cruise_line + ship_name).
  //
  // A day-by-day PORT TABLE is cruise evidence in its own right — nothing else
  // publishes one — so a page carrying one is treated as a cruise even when the
  // spec's cruise_line/ship_name rules missed. Without that the whole cruise
  // block was dropped, and with it the itinerary: the client routes a scraped
  // deal to its cruise importer on cruise_line + ship_name, and only that
  // importer maps the itinerary onto the form.
  const portTable = parseItineraryTable(text);
  // A SPEC THAT DECLARES CRUISE FIELDS is the third kind of evidence, and the
  // one that covers checkouts printing no itinerary at all (Virgin Voyages'
  // summary page states the ship, the sailing and the cabin, but never a
  // day-by-day plan). The AI is told to add cruise fields ONLY to a page that
  // is a sailing, and a spec is reused for one portal — so cruise rules in the
  // spec are that portal's author saying "this site sells cruises".
  //
  // Without this the whole cruise block hung on ONE AI-written ship_name regex:
  // when that regex broke — pinned to an example voyage's wording, say — the
  // deal silently imported as a package holiday, losing the line, the sailing
  // date, the cabin and the itinerary along with the ship.
  const specDeclaresCruise =
    !!spec.itineraryRegex ||
    CRUISE_SPEC_KEYS.some((key) => spec.fields?.[key] != null || spec.constants?.[key] != null);
  // A DECLARED packageType is AUTHORITATIVE and overrides all of the field-based
  // inference above — see extraction.types.ts. Absent (every spec stored before
  // this field existed, and any spec whose author didn't set it) falls through
  // to that inference UNCHANGED, so old specs behave identically. Declared
  // 'package-holiday' forces this false even on a page with a port table: the
  // agent has said this supplier doesn't sell cruises, full stop.
  const declaredType = spec.packageType;
  const isCruisePage =
    declaredType === 'cruise' ||
    (declaredType === undefined &&
      (!!str(f.cruise_line) || !!str(f.ship_name) || portTable.length > 0 || specDeclaresCruise));
  // Label pairs the page prints beside the table ("On Board" / "Freedom of the
  // Seas"). Only consulted when the spec said nothing. "On Board" is TWO WORDS
  // on Royal Caribbean's own pages — their UI dictionary spells the label
  // "common.onboard": "On Board" — so the space is optional here.
  const shipName = str(f.ship_name) || (isCruisePage ? labelledValue(text, /^(on\s?board|ship|your ship|sailing on)$/i) : '');
  // The operator of a cruise line's own site IS the cruise line; an agent
  // portal reselling a cruise names the line on the page, and its spec rule
  // wins here.
  const cruiseLineFromOperator = !str(f.cruise_line) && isCruisePage && !!str(f.tour_operator);
  const cruiseLine = str(f.cruise_line) || (isCruisePage ? str(f.tour_operator) : '');
  // The SHIP is no longer part of the gate. A named line on a page the spec
  // calls a cruise is enough: an unnamed ship is one blank field the agent
  // fills in, whereas dropping the block loses everything the page did state.
  if (isCruisePage && cruiseLine) {
    result.cruise_line = cruiseLine;
    result.ship_name = shipName;
    result.cruise_date = travelDate; // === travel_date, by construction above
    result.cruise_title = str(f.cruise_title) || str(f.quote_title);
    result.embarkation =
      str(f.embarkation) || labelledValue(text, /^(leaving from|departing from|departure port|sails from|embarkation)$/i);
    // debarkation is derived from the itinerary's last day, so it is assigned
    // AFTER the itinerary is resolved below — `portTable` alone is built from
    // the VISIBLE text, and a capture taken with the itinerary drawer closed
    // has none, which left the disembarkation port blank on exactly the pages
    // the deepText fallback exists to rescue.
    result.cabin_type = cleanTemplateName(str(f.cabin_type));
    result.cabin_number = str(f.cabin_number);
    result.cruise_only = truthy(f.cruise_only);
    result.cruise_extras = str(f.cruise_extras);

    // The spec's own regex wins; the table scan is what saves a supplier whose
    // rule was never generated or no longer matches.
    //
    // A PICKED itinerary section (spec.itinerarySection) is read first, on its own
    // text only, so ports elsewhere on the page ("Similar cruises") can't leak in.
    // When it yields nothing the whole-page chain below runs exactly as before.
    let itinerary: { day: number; description: string; sub_description?: string }[] = [];
    for (const candidate of itineraryCandidates) {
      const rows = readItineraryFromSection(candidate, spec.itineraryRegex);
      if (rows.length) {
        itinerary = rows;
        itinerarySectionText = candidate;
        itineraryParsedFromSection = true;
        break;
      }
    }
    if (!itinerary.length && spec.itineraryRegex) {
      itinerary = buildItineraryFromRegex(text, spec.itineraryRegex);
      // A regex that swallowed the next day's "DAY" marker ("at sea...\n\nDAY") repeats or skips day numbers.
      // A clean 1, 2, 3 ... table read from the same page is the better itinerary then.
      // Never swap many rows for few: the table must have at least (distinct regex days - 1) rows.
      if (
        itinerary.length &&
        !itineraryDaysAreSequential(itinerary) &&
        portTable.length > 0 &&
        itineraryDaysAreSequential(portTable) &&
        portTable.length >= new Set(itinerary.map((r) => r.day)).size - 1
      ) {
        itinerary = portTable;
      }
    }
    if (!itinerary.length) itinerary = portTable;
    // STRICT fallback, tried only when the visible page produced NOTHING at
    // all: this is the Royal Caribbean drawer failure (see the `deepText`
    // comment on runExtractionSpec's ctx) — an agent captured a checkout page
    // without opening the "View Ports" drawer, so the whole itinerary was
    // absent from `text` even though it was in the DOM. Gated behind
    // `!itinerary.length` so no supplier whose visible text already yields an
    // itinerary can ever change: deepText also contains inactive tabs, other
    // cabin grades and pre-rendered alternatives, so it is deliberately a
    // last resort, not merged in ahead of a working result.
    if (!itinerary.length && deepText) {
      itinerary = spec.itineraryRegex ? buildItineraryFromRegex(deepText, spec.itineraryRegex) : [];
      if (!itinerary.length) itinerary = parseItineraryTable(deepText);
    }
    // THIRD and last-resort shape: a pipe-separated port list with no day
    // numbers at all (see parsePortListItinerary above — the real MSC page).
    // Tried only when every day-based reader above found nothing, on `text`
    // then `deepText`, same strict discipline as the tier above: no supplier
    // whose day-based result is already non-empty is ever touched by this.
    if (!itinerary.length) {
      let portList = parsePortListItinerary(text);
      if (!portList.ports.length && deepText) portList = parsePortListItinerary(deepText);
      // The ports are in SAILING ORDER, but their DAYS are unknown — a
      // 7-night cruise calling at 6 ports does not put port N on day N (sea
      // days and overnight calls break that mapping). Numbered sequentially
      // anyway because ScrapedQuoteJson.itinerary requires a `day` and the
      // client reassigns idx+1 on import regardless — so these numbers are
      // SEQUENCE POSITIONS, not calendar days. This shape is exactly why:
      // MSC's page never states a day number for any port, so there is no
      // day to recover in the first place. No `sub_description` is invented
      // either — the page states none, unlike the day/port table's times.
      if (portList.ports.length) itinerary = portList.ports.map((description, idx) => ({ day: idx + 1, description }));
    }
    if (itinerary.length) result.itinerary = itinerary;
    // A cruise ends where its last day docks. Read from the RESOLVED itinerary
    // rather than from `portTable`, so a sailing recovered via deepText names
    // its disembarkation port too — with the closed drawer this was silently
    // blank even once the ports themselves had been rescued.
    // A port is never an airport: a rule that read the flight block's airport (or stray lines after it:
    // "Tenerife South\nout\nFri") is normalised to its first line, then treated as not extracted when it
    // equals a flight airport; the itinerary's first (embarkation) / last (debarkation) row that NAMES A PLACE
    // stands in (sea days, "fly" and "embark only" rows name none). With no itinerary the value is left as
    // the spec produced it (the validator warns only for a bare IATA code).
    const placeRows = itinerary.map((row) => cleanPortName(row.description)).filter((name) => name && !NON_PLACE_ROW_RE.test(name));
    const embarkRule = cleanPortName(result.embarkation);
    result.embarkation = embarkRule && isFlightAirportValue(embarkRule, flights) && placeRows.length ? placeRows[0] : embarkRule;
    const debarkRuleRaw = cleanPortName(str(f.debarkation));
    const debarkRule = isFlightAirportValue(debarkRuleRaw, flights) ? '' : debarkRuleRaw;
    result.debarkation =
      debarkRule || placeRows[placeRows.length - 1] || debarkRuleRaw || cleanPortName(itinerary[itinerary.length - 1]?.description);
  }

  // ─── Hot Tub Break / lodge: added only when the page is a lodge ────────────
  // Same declared-beats-inferred rule as the cruise gate above, and for the
  // same reason: a lodge spec whose lodge_type/park/cottage rules all missed
  // on one page would otherwise silently drop the whole block instead of
  // surfacing blank fields the agent can fill in.
  const isLodge =
    declaredType === 'lodge' ||
    (declaredType === undefined &&
      (!!str(f.lodge_type) || !!str(f.lodge_code) || !!str(f.lodge_park_name) || !!str(f.cottage_id) || truthy(f.hot_tub)));
  if (isLodge) {
    // lodge_code is almost always the trailing code in the deal URL path (e.g.
    // "…-lp33338"); fall back to it so the code is saved even when the page text
    // didn't expose it — otherwise the created lodge has no code.
    const lodgeCode = str(f.lodge_code) || str(f.cottage_id) || lodgeCodeFromUrl(ctx.url);
    result.lodge_type = str(f.lodge_type);
    result.lodge_code = lodgeCode;
    result.lodge_park_name = str(f.lodge_park_name) || str(f.resort);
    result.lodge_park_code = str(f.lodge_park_code);
    result.cottage_id = str(f.cottage_id) || lodgeCode;
    result.hot_tub = truthy(f.hot_tub);
    result.pets = nbr(f.pets);
  }

  // Nights the page never states (spec rule, URL and wording all found none): a package holiday's own
  // flight dates give them. Deterministic, never marked AI-filled. Not for cruises (pre / post stays
  // differ from the sailing) or lodges.
  let nightsDerivedFromFlights = false;
  if (!result.no_of_nights && !isCruisePage && !isLodge) {
    result.no_of_nights = deriveNightsFromFlights(flights);
    nightsDerivedFromFlights = result.no_of_nights > 0;
  }

  const itinerarySection: ItinerarySectionInfo | null = spec.itinerarySection
    ? { found: itinerarySectionText !== null, text: itinerarySectionText, parsedFromSection: itineraryParsedFromSection }
    : null;
  return { quote: result, flightsSection, directionSections, itinerarySection, backupFields, cruiseLineFromOperator, nightsDerivedFromFlights };
}
