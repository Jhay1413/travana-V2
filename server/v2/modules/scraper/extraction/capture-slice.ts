import type { FallbackField, FallbackPlan } from './fallback-plan';

// Builds the SMALL, budgeted slice of a capture that the AI field fallback is
// allowed to read. PURE: no I/O. The whole capture (400k of text, megabytes of
// API JSON) must never reach the model, so the slice is assembled from capped
// priority blocks and then hard-trimmed to MAX_SLICE_CHARS.
//
// What is VERIFIED against is `segments` (the page's own text, no prompt
// scaffolding), not `content` (what the model sees, with labels).

export const MAX_SLICE_CHARS = 12_000;
export const MAX_ITINERARY_WINDOW_CHARS = 6_000;

const TITLE_CAP = 300;
const URL_CAP = 400;
const HEADINGS_CAP = 1_200;
const ANCHOR_TOTAL_CAP = 7_000;
const FLIGHTS_CAP = 1_200;
const DEEP_TOTAL_CAP = 1_500;
const API_CAP = 1_500;

const WINDOW_RADIUS = 4;
const WINDOW_CHARS = 400;
const HITS_PER_ANCHOR = 3;
const MAX_REPEAT = 3;
// Lines are matched on a bounded prefix so one enormous line can't make a regex slow.
const MATCH_LINE_CHARS = 2_000;

const API_MAX_LEAVES = 60;
const API_MAX_STRING = 120;
const API_MAX_NODES = 20_000;
const API_MAX_DEPTH = 12;
const API_KEY_RE = /price|total|amount|date|depart|night|duration|hotel|accommodation|board|room|ship|cruise|cabin|airport/i;

export interface FallbackCapture {
  title?: string;
  url: string;
  headings?: string[];
  text: string;
  flightsText?: string;
  deepText?: string;
  apiJson?: unknown;
}

export interface FallbackSlice {
  // Everything the scalar call is shown. <= MAX_SLICE_CHARS.
  content: string;
  // The page's own text inside `content`, WITHOUT the prompt scaffolding (TITLE:,
  // HEADINGS:, TEXT EXCERPTS:, heading numbers, "..." joiners, apiJson key paths,
  // the URL): one entry per window / heading / title / data value. Evidence is
  // verified against these only, never across an entry boundary.
  segments: string[];
  // Index-aligned with `segments`: the apiJson key path of a data value (context for the
  // money check ONLY, never evidence); undefined for page text.
  segmentPaths: (string | undefined)[];
  // Separate itinerary window ('' when none / not planned). <= MAX_ITINERARY_WINDOW_CHARS.
  itineraryWindow: string;
}

// Page text is untrusted: it must not be able to close its own delimiter.
export function neutralisePageDelimiters(s: string): string {
  return s.replace(/<<<PAGE/gi, '< < <PAGE').replace(/PAGE>>>/gi, 'PAGE> > >');
}

// ─── Per-field anchors ───────────────────────────────────────────────────────
const MONEY_RE = /[£$€]\s?\d|total|per person|\bpp\b/i;
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_RE = new RegExp(`\\b${MONTH}\\b|\\d{1,2}/\\d{1,2}/\\d{2,4}`, 'i');
const NIGHTS_RE = /\d+\s*nights?/i;
const BOARD_RE = /all inclusive|half board|full board|bed (?:and|&) breakfast|self[- ]catering|room only|board|breakfast/i;
const ROOM_RE = /room|cabin|stateroom/i;
// Whole words only: a bare /ship/ also hit "worshippers", "relationship" and the "Ships" nav menu, and
// those hits made the page look searched while the real ship name sat elsewhere.
const SHIP_RE = /\bship\b|cruise line|\bembark|\bdisembark/i;
// A cruise-identity label/value line is short. Prose paragraphs that merely mention "the ship" are not.
const LABEL_LINE_MAX_CHARS = 80;
const PLACE_RE = /hotel|resort|accommodation|destination|country|stay/i;

const ANCHORS: Record<FallbackField, RegExp> = {
  sales_price: MONEY_RE,
  price_per_person: MONEY_RE,
  travel_date: DATE_RE,
  no_of_nights: NIGHTS_RE,
  board_basis: BOARD_RE,
  room_type: ROOM_RE,
  cabin_type: ROOM_RE,
  cruise_line: SHIP_RE,
  ship_name: SHIP_RE,
  cruise_title: SHIP_RE,
  embarkation: SHIP_RE,
  debarkation: SHIP_RE,
  accommodation: PLACE_RE,
  country: PLACE_RE,
  destination: PLACE_RE,
  resort: PLACE_RE,
};

// Distinct anchors for the plan, in plan order (fields sharing a regex share one anchor).
function anchorsFor(fields: readonly FallbackField[]): RegExp[] {
  const out: RegExp[] = [];
  for (const f of fields) {
    const re = ANCHORS[f];
    if (re && !out.includes(re)) out.push(re);
  }
  return out;
}

// A line the page repeats more than MAX_REPEAT times is menu / footer chrome and is
// dropped (it can neither anchor nor appear in a window) UNLESS it is a short
// price-context label ("Deposit", "Was", "Per person", "From"): those sit beside a
// price and dropping one would hide exactly the word the verifier needs in order to
// reject a wrong price. So labels are KEPT when they fall inside a window.
const CONTEXT_LABEL_RE = /(?<!\p{L})(?:deposit|was|save|saving|savings|discount|reduced|off|balance|from|pp|per person|each|per night|total)(?!\p{L})/iu;

interface CleanLines {
  lines: string[];
  chrome: boolean[];
}

function cleanLines(text: string): CleanLines {
  const lines: string[] = [];
  const counts = new Map<string, number>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    lines.push(line);
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  const chrome = lines.map((l) => (counts.get(l) ?? 0) > MAX_REPEAT && !(l.length <= 40 && CONTEXT_LABEL_RE.test(l)));
  return { lines, chrome };
}

interface Range {
  start: number;
  end: number; // inclusive
}

function lineHit(line: string, re: RegExp): boolean {
  return re.test(line.length > MATCH_LINE_CHARS ? line.slice(0, MATCH_LINE_CHARS) : line);
}

// Anchor line +/- WINDOW_RADIUS lines, grown outward until WINDOW_CHARS is reached.
function windowAround(lines: readonly string[], index: number): Range {
  let start = index;
  let end = index;
  let size = Math.min(lines[index].length, WINDOW_CHARS);
  for (let step = 1; step <= WINDOW_RADIUS; step++) {
    const before = index - step;
    const after = index + step;
    if (before >= 0 && size + lines[before].length + 1 <= WINDOW_CHARS) {
      start = before;
      size += lines[before].length + 1;
    }
    if (after < lines.length && size + lines[after].length + 1 <= WINDOW_CHARS) {
      end = after;
      size += lines[after].length + 1;
    }
  }
  return { start, end };
}

function mergeRanges(ranges: readonly Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const merged: Range[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end + 1) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  return merged;
}

const JOINER = '\n...\n';

// One string per merged window; chrome lines are skipped.
function renderRanges(lines: readonly string[], chrome: readonly boolean[], ranges: readonly Range[]): string[] {
  return mergeRanges(ranges)
    .map((r) =>
      lines
        .slice(r.start, r.end + 1)
        .filter((_, i) => !chrome[r.start + i])
        .map((l) => (l.length > WINDOW_CHARS ? l.slice(0, WINDOW_CHARS) : l))
        .join('\n'),
    )
    .filter(Boolean);
}

interface WindowResult {
  text: string;
  segments: string[];
  // Anchors that produced at least one window.
  hit: Set<RegExp>;
}

// Collects up to HITS_PER_ANCHOR windows per anchor (earliest first), taking them
// round-robin so no anchor starves the others, and stops at `budget` chars.
function anchorWindows(text: string, anchors: readonly RegExp[], budget: number): WindowResult {
  const hit = new Set<RegExp>();
  if (!text || anchors.length === 0 || budget <= 0) return { text: '', segments: [], hit };
  const { lines, chrome } = cleanLines(text);
  const perAnchor = anchors.map((re) => {
    const found: Range[] = [];
    for (let i = 0; i < lines.length && found.length < HITS_PER_ANCHOR; i++) {
      if (!chrome[i] && lineHit(lines[i], re) && (re !== SHIP_RE || lines[i].length <= LABEL_LINE_MAX_CHARS)) found.push(windowAround(lines, i));
    }
    return found;
  });

  let chosen: Range[] = [];
  let rendered: string[] = [];
  for (let round = 0; round < HITS_PER_ANCHOR; round++) {
    for (let a = 0; a < anchors.length; a++) {
      const w = perAnchor[a][round];
      if (!w) continue;
      const next = renderRanges(lines, chrome, [...chosen, w]);
      if (next.join(JOINER).length > budget) continue;
      chosen = [...chosen, w];
      rendered = next;
      hit.add(anchors[a]);
    }
  }
  return { text: rendered.join(JOINER), segments: rendered, hit };
}

// ─── Named headings ──────────────────────────────────────────────────────────
// A short heading that the paragraph right under it repeats ("Marella Discovery 2" over "The
// adults-only Marella Discovery 2 comes with ...") is a page naming the thing it describes. That
// is where a ship / cruise / line name usually lives, far from any "ship" label, so no keyword
// anchor can reach it. Pure shape rule: nothing here knows a supplier or a literal string.
const HEADING_MAX_CHARS = 50;
const HEADING_MIN_CHARS = 4;
const NAMED_HEADING_CAP = 800;
const NAMED_HEADING_MAX = 4;
const NAMED_HEADING_BODY_CHARS = 160;

function namedHeadingWindows(text: string | undefined): { text: string; segments: string[] } {
  const none = { text: '', segments: [] as string[] };
  if (!text) return none;
  const { lines, chrome } = cleanLines(text);
  const segments: string[] = [];
  let used = 0;
  for (let i = 0; i + 1 < lines.length && segments.length < NAMED_HEADING_MAX; i++) {
    const heading = lines[i];
    const body = lines[i + 1];
    if (chrome[i] || heading.length < HEADING_MIN_CHARS || heading.length > HEADING_MAX_CHARS) continue;
    if (/[.!?:]$/.test(heading) || !/^\p{Lu}/u.test(heading)) continue;
    if (body.length < heading.length + 20 || !body.includes(heading)) continue;
    const seg = `${heading}\n${clip(body, NAMED_HEADING_BODY_CHARS)}`;
    if (used + seg.length + JOINER.length > NAMED_HEADING_CAP) break;
    if (segments.includes(seg)) continue;
    segments.push(seg);
    used += seg.length + JOINER.length;
  }
  return { text: segments.join(JOINER), segments };
}

const NAME_FIELDS: readonly FallbackField[] = ['ship_name', 'cruise_line', 'cruise_title'];

// ─── apiJson pruning ─────────────────────────────────────────────────────────
interface ApiResult {
  text: string; // `path = value` lines (what the model sees)
  values: string[]; // the values alone (valid evidence); key paths are NOT evidence
  paths: string[]; // index-aligned key paths (money context only)
}

function pruneApiJson(api: unknown, cap: number): ApiResult {
  const none: ApiResult = { text: '', values: [], paths: [] };
  if (api == null || typeof api !== 'object') return none;
  const out: string[] = [];
  const values: string[] = [];
  const paths: string[] = [];
  let used = 0;
  let visited = 0;
  const stack: { value: unknown; path: string; depth: number }[] = [{ value: api, path: '', depth: 0 }];
  while (stack.length && out.length < API_MAX_LEAVES && visited < API_MAX_NODES) {
    const node = stack.pop();
    if (!node) break;
    visited++;
    const { value, path, depth } = node;
    if (value !== null && typeof value === 'object') {
      if (depth >= API_MAX_DEPTH) continue;
      const entries: [string, unknown][] = Array.isArray(value)
        ? value.slice(0, 50).map((v, i): [string, unknown] => [`[${i}]`, v])
        : Object.entries(value as Record<string, unknown>).slice(0, 200);
      // Reverse so the stack pops in document order.
      for (let i = entries.length - 1; i >= 0; i--) {
        const [k, v] = entries[i];
        const childPath = k.startsWith('[') ? `${path}${k}` : path ? `${path}.${k}` : k;
        stack.push({ value: v, path: childPath.length > 200 ? childPath.slice(-200) : childPath, depth: depth + 1 });
      }
      continue;
    }
    if (!path || !API_KEY_RE.test(path)) continue;
    let rendered: string;
    if (typeof value === 'number' && Number.isFinite(value)) rendered = String(value);
    else if (typeof value === 'string' && value.trim() && value.length <= API_MAX_STRING) rendered = value.trim();
    else continue;
    const line = `${path} = ${rendered}`;
    if (used + line.length + 1 > cap) break;
    out.push(line);
    values.push(rendered);
    paths.push(path);
    used += line.length + 1;
  }
  return { text: out.join('\n'), values, paths };
}

// ─── Assembly ────────────────────────────────────────────────────────────────
function clip(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) : s;
}

function headingsBlock(headings: readonly string[] | undefined): { text: string; items: string[] } {
  const lines: string[] = [];
  const items: string[] = [];
  let used = 0;
  (headings ?? []).forEach((h, i) => {
    const clean = h.replace(/\s+/g, ' ').trim();
    const line = `${i + 1}. ${clean}`;
    if (!clean || used + line.length + 1 > HEADINGS_CAP) return;
    lines.push(line);
    items.push(clean);
    used += line.length + 1;
  });
  return { text: lines.join('\n'), items };
}

const ITINERARY_START_RE = /^[ \t]*(?:itinerary|day\s*1\b|ports? of call)/im;

function itineraryWindowFrom(text: string | undefined): string {
  if (!text) return '';
  const m = ITINERARY_START_RE.exec(text);
  if (!m) return '';
  return text.slice(m.index, m.index + MAX_ITINERARY_WINDOW_CHARS).trim();
}

interface Block {
  text: string;
  segments: string[];
  paths?: string[];
}

export function buildFallbackSlice(capture: FallbackCapture, plan: FallbackPlan): FallbackSlice {
  const itineraryWindow = plan.itinerary
    ? clip(itineraryWindowFrom(capture.text) || itineraryWindowFrom(capture.deepText), MAX_ITINERARY_WINDOW_CHARS)
    : '';
  if (plan.fields.length === 0) return { content: '', segments: [], segmentPaths: [], itineraryWindow };

  const anchors = anchorsFor(plan.fields);
  const blocks: Block[] = [];

  // (1) Always: title, url, numbered headings. The URL is shown to the model but is
  // not page text, so it is never evidence.
  const title = clip((capture.title ?? '').replace(/\s+/g, ' ').trim(), TITLE_CAP);
  const head = [`TITLE: ${title}`, `URL: ${clip(capture.url, URL_CAP)}`];
  const headings = headingsBlock(capture.headings);
  if (headings.text) head.push('HEADINGS:', headings.text);
  blocks.push({ text: head.join('\n'), segments: [title, ...headings.items].filter(Boolean) });

  // (2) Anchor windows from the visible text.
  const inText = anchorWindows(capture.text, anchors, ANCHOR_TOTAL_CAP);
  if (inText.text) blocks.push({ text: `TEXT EXCERPTS:\n${inText.text}`, segments: inText.segments });

  // (3) Flights text, only when a date is wanted.
  if (plan.fields.includes('travel_date') && capture.flightsText?.trim()) {
    const flights = clip(capture.flightsText.trim(), FLIGHTS_CAP);
    blocks.push({ text: `FLIGHTS:\n${flights}`, segments: [flights] });
  }

  // (4) deepText windows, only for anchors that found nothing in the visible text.
  if (capture.deepText) {
    const missing = anchors.filter((re) => !inText.hit.has(re));
    const deep = anchorWindows(capture.deepText, missing, DEEP_TOTAL_CAP);
    if (deep.text) blocks.push({ text: `HIDDEN TEXT EXCERPTS:\n${deep.text}`, segments: deep.segments });
  }

  // (4b) Named headings, for the cruise identity fields only: the visible text first, the hidden
  // text only when the visible page names nothing this way.
  if (plan.fields.some((f) => NAME_FIELDS.includes(f))) {
    const named = namedHeadingWindows(capture.text);
    const found = named.text ? named : namedHeadingWindows(capture.deepText);
    if (found.text) blocks.push({ text: `NAMED HEADINGS:\n${found.text}`, segments: found.segments });
  }

  // (5) Pruned API JSON. Decision: the VALUES are evidence (each its own segment),
  // the key paths are not.
  const api = pruneApiJson(capture.apiJson, API_CAP);
  if (api.text) blocks.push({ text: `DATA:\n${api.text}`, segments: api.values, paths: api.paths });

  // Lowest priority is dropped first: add blocks in priority order and skip any
  // that would overflow, then hard-trim as a last line of defence.
  let content = '';
  let segments: string[] = [];
  let paths: (string | undefined)[] = [];
  for (const b of blocks) {
    const next = content ? `${content}\n\n${b.text}` : b.text;
    if (next.length <= MAX_SLICE_CHARS) {
      content = next;
      segments = segments.concat(b.segments);
      paths = paths.concat(b.paths ?? b.segments.map(() => undefined));
    } else if (!content) {
      content = b.text;
      segments = b.segments.slice();
      paths = b.paths ? b.paths.slice() : b.segments.map(() => undefined);
    }
  }
  content = neutralisePageDelimiters(content);
  segments = segments.map(neutralisePageDelimiters);
  if (content.length > MAX_SLICE_CHARS) content = content.slice(0, MAX_SLICE_CHARS);
  // After a hard trim, only entries still wholly present may be used as evidence.
  const keep = segments.map((seg) => content.includes(seg));
  return { content, segments: segments.filter((_, i) => keep[i]), segmentPaths: paths.filter((_, i) => keep[i]), itineraryWindow };
}
