import type { FallbackField } from './fallback-plan';

// The money half of the AI-fallback verifier: is THIS amount, as the page prints it,
// the deal TOTAL (sales_price) or a PER-PERSON price (price_per_person)? PURE.
//
// Deliberately conservative: a price needs a positive label on the page in the
// context attributed to ITS amount, and no veto word. An unlabelled or oddly
// labelled price stays blank rather than being guessed.
//
// Label grammar for a TOTAL (see TOTAL_LABELS): the word "total" counts only as a whole
// word, with only these words around it:
//   (grand | your | package | holiday)? total (holiday | package)? (price | cost | amount | to pay)?
//   (for N adults|people|guests|passengers)?   then optional ":" / "-" / spaces, then the amount.
//   + an optional "(incl.|including|inc.|with) <flights | transfers | insurance | taxes | fees ...>" clause
//   (components listed there are IN the total; "excl.", "not including", "deposit" never match).
// Anything else between "total" and the amount ("Total flights", "Total paid"), or a word
// directly before it that is not in that set ("Sub total", "Remaining total", "Monthly total"),
// is not a total label.
//
// WEAK labels (bare "price" / "your|final|today's|our price", "now" / "now only", and "N adults|people|
// guests|passengers[, N children]" at the very start of its own line, not under a component heading) use
// the same position rules but rank below a strong label: such an amount is rejected when another
// acceptable amount with an explicit strong total label and a different value sits within +-3 lines.

export type MoneyRejectReason = 'money_context' | 'money_no_total_label' | 'money_not_per_person';

export interface MoneyHaystack {
  flat: string; // the segment's lines joined by one space
  lineStarts: number[];
  lineLens: number[];
  path?: string; // apiJson key path (context only, never evidence)
}

export interface MoneyOccurrence {
  hay: MoneyHaystack;
  start: number;
  end: number;
}

export function lineAt(h: MoneyHaystack, index: number): number {
  let line = 0;
  for (let i = 0; i < h.lineStarts.length; i++) {
    if (h.lineStarts[i] <= index) line = i;
    else break;
  }
  return line;
}

export function lineText(h: MoneyHaystack, i: number): string {
  return h.flat.slice(h.lineStarts[i], h.lineStarts[i] + h.lineLens[i]);
}

const CONTEXT_CHARS = 40;
const MONEY_TOKEN_SOURCE = String.raw`(?:[£$€]\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:GBP|USD|EUR)(?!\p{L}))`;
const moneyTokens = (): RegExp => new RegExp(MONEY_TOKEN_SOURCE, 'giu');

// ─── Label / marker vocabulary ───────────────────────────────────────────────
const PEOPLE = String.raw`(?:adults?|people|guests|passengers)`;
// A label must not be the tail of a longer phrase: nothing but spaces between it and a
// letter, digit or hyphen before it ("Sub total", "Sub-total", "Remaining total").
const NOT_AFTER_WORD = String.raw`(?<![\p{L}\p{N}-]\s*)`;
// "including ..." clauses: components listed there are IN the total. The clause must name a CORE component
// (flights, hotel, accommodation, transfers); a "total" label may alternatively list only taxes / fees /
// charges ("Total incl. taxes"). Add-ons alone (insurance, car hire, parking, baggage, meals) never make a label.
const INCL_CORE = String.raw`(?:flights?|hotel|accommodation|transfers?)`;
const INCL_TAXLIKE = String.raw`(?:taxes|tax|fees|charges)`;
const INCL_ADDON = String.raw`(?:insurance|baggage|luggage|parking|car\s+hire|meals)`;
const inclList = (words: string): string => {
  const item = String.raw`(?:(?:all|airport|return|hold|checked)\s+)?${words}`;
  return String.raw`${item}(?:\s*(?:,|&|and)\s*${item})*`;
};
const INCL_LIST_CORE = String.raw`(?=.*?${INCL_CORE})${inclList(`(?:${INCL_CORE}|${INCL_TAXLIKE}|${INCL_ADDON})`)}`;
const INCL_LIST_TAX = inclList(INCL_TAXLIKE);
const INCL_WORD = String.raw`(?:incl\.?|including|inc\.?|with)`;
const inclClause = (lists: string): string =>
  String.raw`(?:\s*\(\s*${INCL_WORD}\s+(?:${lists})\s*\)|\s+${INCL_WORD}\s+(?:${lists}))`;
const INCL_CLAUSE_TOTAL = inclClause(`${INCL_LIST_CORE}|${INCL_LIST_TAX}`);
const INCL_CLAUSE_PRICE = inclClause(INCL_LIST_CORE);
const TOTAL_CHAIN = String.raw`(?:(?:grand|your|package|holiday)\s+)?total(?:\s+(?:holiday|package))?(?:\s+(?:price|cost|amount|to\s+pay))?(?:\s+for\s+\d+\s+${PEOPLE})?(?:\s*\(\s*(?:for\s+)?\d+\s+${PEOPLE}\s*\))?${INCL_CLAUSE_TOTAL}?`;
const PRICE_CHAIN = String.raw`(?:(?:your|final|today['’]s|our)\s+)?price${INCL_CLAUSE_PRICE}?`;
const NOW_CHAIN = String.raw`now(?:\s+only)?`;
const GUESTS = String.raw`\d+\s+(?:adults?|people|guests|passengers)(?:\s*,\s*\d+\s+(?:adults?|children|child|infants?))*`;
const LEAD_OUT = String.raw`\s*[:\-–]?\s*$`;

export interface TotalLabel {
  name: string;
  // Directly before the amount, on the amount's OWN line.
  before?: RegExp;
  // The whole line ABOVE an amount-only line is just this label.
  above?: RegExp;
  // Directly after the amount, on its own line.
  after?: RegExp;
  // Ranks below a strong label (see header).
  weak?: boolean;
  // `before` counts only when it starts at the line start and no component heading is above the line.
  ownLineStart?: boolean;
}

/** Labels that make an amount THE total for the party (sales_price needs one). */
export const TOTAL_LABELS: readonly TotalLabel[] = [
  {
    name: 'total',
    before: new RegExp(`${NOT_AFTER_WORD}${TOTAL_CHAIN}${LEAD_OUT}`, 'iu'),
    above: new RegExp(String.raw`^\s*${TOTAL_CHAIN}${LEAD_OUT}`, 'iu'),
    after: new RegExp(String.raw`^\s*(?:in\s+)?total(?:\s+price)?(?:\s+for\s+\d+\s+${PEOPLE})?\s*(?:[.,;:)(|·\-–]|$)`, 'iu'),
  },
  {
    name: 'package / holiday price or cost',
    before: new RegExp(String.raw`${NOT_AFTER_WORD}(?:package|holiday)\s+(?:price|cost)${LEAD_OUT}`, 'iu'),
    above: new RegExp(String.raw`^\s*(?:package|holiday)\s+(?:price|cost)${LEAD_OUT}`, 'iu'),
  },
  {
    name: 'for N people',
    before: new RegExp(String.raw`${NOT_AFTER_WORD}(?:price\s+)?for\s+\d+\s+${PEOPLE}${LEAD_OUT}`, 'iu'),
    after: new RegExp(String.raw`^\s*for\s+\d+\s+${PEOPLE}(?!\p{L})`, 'iu'),
  },
  {
    name: 'price',
    weak: true,
    before: new RegExp(`${NOT_AFTER_WORD}${PRICE_CHAIN}${LEAD_OUT}`, 'iu'),
    above: new RegExp(String.raw`^\s*${PRICE_CHAIN}${LEAD_OUT}`, 'iu'),
  },
  {
    name: 'now',
    weak: true,
    before: new RegExp(`${NOT_AFTER_WORD}${NOW_CHAIN}${LEAD_OUT}`, 'iu'),
    above: new RegExp(String.raw`^\s*${NOW_CHAIN}${LEAD_OUT}`, 'iu'),
  },
  {
    // "2 adults £1,200" only as the whole of the line before the amount (an optional bullet aside), and
    // not under a heading like "Room 2" / "Extras": those are room / component rows.
    name: 'N adults',
    weak: true,
    ownLineStart: true,
    before: new RegExp(String.raw`^\s*[•*·\-–]?\s*${GUESTS}${LEAD_OUT}`, 'iu'),
  },
];

/** Markers that make an amount a per-person price. */
export const PERSON_MARKERS: readonly { name: string; re: RegExp }[] = [
  { name: 'pp', re: /(?<!\p{L})pp(?!\p{L})/iu },
  { name: 'p.p.', re: /(?<!\p{L})p\.p\.(?!\p{L})/iu },
  { name: 'per person', re: /(?<!\p{L})per\s+person(?!\p{L})/iu },
  { name: '/person', re: /\/\s?person(?!\p{L})/iu },
  { name: 'per adult', re: /(?<!\p{L})per\s+adult(?!\p{L})/iu },
  { name: 'each', re: /(?<!\p{L})each(?!\p{L})/iu },
  { name: 'per head', re: /(?<!\p{L})per\s+head(?!\p{L})/iu },
  { name: 'for 1 adult', re: /(?<!\p{L})for\s+(?:1|one)\s+(?:adult|person|guest|passenger)(?!\p{L})(?!\s*(?:,|&|and)\s*\d)/iu },
];
const PERSON_MARKER_ANY_RE = new RegExp(PERSON_MARKERS.map((m) => m.re.source).join('|'), 'iu');
const PERSON_MARKER_STRIP_RE = new RegExp(PERSON_MARKERS.map((m) => m.re.source).join('|'), 'giu');
const MARKER_LINE_RE = /^\s*(?:pp|p\.p\.|per\s+person|per\s+adult|per\s+head|each|\/\s?person|per\s+night|a\s+night)(?!\p{L})/iu;
const NOW_OR_WAS_LINE_RE = /^\s*(?:now|was)(?!\p{L})/iu;

// Vetoes. A sales_price is also not a per-person / per-night / per-room figure.
const VETO_COMMON_SOURCE = String.raw`(?<!\p{L})(?:pppn|pn|per\s+night|a\s+night|deposit|was|save|saving|savings|discount|reduced|off|balance|from)(?!\p{L})|\/\s?night`;
const VETO_PER_PERSON_RE = new RegExp(VETO_COMMON_SOURCE, 'iu');
const VETO_TOTAL_RE = new RegExp(
  `${VETO_COMMON_SOURCE}|${PERSON_MARKERS.map((m) => m.re.source).join('|')}|(?<!\\p{L})per\\s+(?:child|week|room)(?!\\p{L})`,
  'iu',
);
// "Adult £1,200" / "Child: £800" as a row label with no count in front of it.
const ROW_LABEL_VETO_RE = /(?<!\d\s)(?<!\p{L})(?:adult|child|children|infant)s?\s*[:\-–]?\s*$/iu;
// "Pay £50 today to secure": a payment due now, not the price.
const PAY_TODAY_RE = /(?<!\p{L})pay(?!\p{L})[^.]*?(?<!\p{L})today(?!\p{L})/iu;
// Component / plan words AFTER the amount (same line up to the next amount, or the line below):
// "£400 flights", "£60 for insurance", "£900 per month", "£90 x 10 instalments".
const COMPONENT_AFTER_RE =
  /(?<!\p{L})(?:flights?|extras?|tax(?:es)?|insurance|transfers?|car\s+hire|fees?|supplements?|excursions?|only|per\s+month|monthly|instal+ments?|per\s+week)(?!\p{L})|(?<![\p{L}\p{N}])x\s*\d+/iu;
// A heading line that makes the "Total" under it a section total: "Flights / Total / £400".
const COMPONENT_HEADING_RE =
  /^\s*(?:(?:flights?|extras?|insurance|car\s+hire|transfers?|taxes|tax|fees?|deposit|payment\s+plan|upgrades?|excursions?|supplements?)(?!\p{L})|(?:hotel|accommodation|rooms?|cabins?|options?)(?:\s+(?:\d+|[a-z](?!\p{L})))?\s*[:\-–]?\s*(?:(?:costs?|price|total|charges)\s*[:\-–]?\s*)?$)/iu;
const ROOM_VOCAB_RE =
  /(?<!\p{L})(?:rooms?|suites?|deluxe|superior|standard|doubles?|twins?|singles?|triples?|family|studios?|apartments?|villas?|bungalows?|cabins?|staterooms?|balcony|sea\s+view|ocean\s+view|garden\s+view|pool\s+view|inside|outside|upgrades?|supplements?)(?!\p{L})/iu;
const SALE_LEAD_RE = /^\s*(?:now|was|sale|offer)(?!\p{L})/iu;
const BEFORE_CAP = 400;
const AFTER_CHARS = 80;

// ─── apiJson key paths ───────────────────────────────────────────────────────
// The LAST path segment decides (or its parent when the leaf is just amount / value /
// gbp / formatted); the whole path must also be free of anything that is not the total.
const DATA_WRAPPER_LEAF_RE = /^(?:amount|value|gbp|formatted)$/i;
const DATA_TOTAL_NAMES = new Set(['total', 'totalprice', 'totalcost', 'grandtotal', 'totalamount', 'packageprice', 'holidayprice']);
const DATA_VETO_WORDS_RE =
  /sub|tax|flight|extra|insurance|paid|due|balance|lowest|from|passenger|count|deposit|was|original|discount|saving|per[\s_.-]?person|adult|child|night|car|hire|hotel|room|transfer|outbound|inbound|return|upgrade|month|instal/i;
const DATA_PP_RE = /(?<![A-Za-z])pp(?![A-Za-z])|[a-z]PP(?![A-Za-z])/;
const DATA_VETO_PERSON_RE = /deposit|was|original|discount|saving|night|from|count|passenger|number|qty/i;

function pathSegments(path: string): string[] {
  return path.split(/[.[\]]+/).filter(Boolean);
}

// Every NON-leaf path segment (array indices ignored) must be a neutral container; a total
// under "excursions", "options[2]", "cabin", "fare" ... is a component, not the deal total.
const DATA_PARENT_ALLOW = new Set(['price', 'prices', 'pricing', 'booking', 'summary', 'totals', 'package', 'holiday', 'quote', 'basket', 'data', 'result', 'results', 'deal', 'offer']);

interface DataPath {
  leaf: string; // raw leaf name (parent of a wrapper leaf like amount / value)
  parents: string[];
}

function dataPath(path: string): DataPath {
  const segs = pathSegments(path).filter((s) => !/^\d+$/.test(s));
  let end = segs.length - 1;
  if (end > 0 && DATA_WRAPPER_LEAF_RE.test(segs[end])) end -= 1;
  return { leaf: segs[end] ?? '', parents: segs.slice(0, Math.max(0, end)) };
}

const normaliseName = (s: string): string => s.toLowerCase().replace(/[\s_-]/g, '');
const parentsAllowed = (parents: readonly string[]): boolean => parents.every((p) => DATA_PARENT_ALLOW.has(normaliseName(p)));
const isPersonLeaf = (leaf: string): boolean => /per[\s_.-]?(?:person|pax|adult)/i.test(leaf) || DATA_PP_RE.test(leaf) || /^pp$/i.test(leaf);

function dataReject(field: FallbackField, path: string): MoneyRejectReason | null {
  const { leaf, parents } = dataPath(path);
  if (field === 'price_per_person') {
    if (!isPersonLeaf(leaf) || !parentsAllowed(parents)) return 'money_not_per_person';
    return DATA_VETO_PERSON_RE.test(path) ? 'money_context' : null;
  }
  if (DATA_VETO_WORDS_RE.test(path) || DATA_PP_RE.test(path)) return 'money_context';
  return DATA_TOTAL_NAMES.has(normaliseName(leaf)) && parentsAllowed(parents) ? null : 'money_no_total_label';
}

// ─── Context for one amount ──────────────────────────────────────────────────
// Words belong to the NEAREST amount. Between two amounts on a line, a gap is split:
// a marker glued to the left amount ("£1,200pp") and anything before a separator
// (, ; · | or a bracket) go left; the rest is the right amount's leading label
// ("Total £2,400 Deposit £50": "Deposit" belongs to £50).
function splitGap(gap: string): { left: string; right: string } {
  let left = '';
  let rest = gap;
  const glued = /^(?:pp|p\.p\.)(?!\p{L})/iu.exec(rest);
  if (glued) {
    left = glued[0];
    rest = rest.slice(glued[0].length);
  }
  const sep = /[,;·|()]/.exec(rest);
  if (sep) {
    left += rest.slice(0, sep.index);
    rest = rest.slice(sep.index + 1);
  }
  return { left, right: rest };
}

const PUNCT_ONLY_RE = /^[\s:.,;()\-–—|/]*$/;
const hasAmount = (s: string): boolean => moneyTokens().test(s);
const isAmountOnlyLine = (s: string): boolean => hasAmount(s) && PUNCT_ONLY_RE.test(s.replace(moneyTokens(), '').replace(PERSON_MARKER_STRIP_RE, ''));

interface MoneyContext {
  before: string; // own line, before the amount (UNCLIPPED, cut at the neighbouring amount)
  after: string; // own line, after the amount (cut at the neighbouring amount)
  above: string; // label line above an amount-only line (used for vetoes and markers)
  creditedAbove: string; // `above`, but only when it may serve as a TOTAL label
  below: string; // line below an amount-only line (markers; component words)
  // This amount is one of several prices (stacked / "Now" / "Sale" / a range): ambiguous.
  stacked: boolean;
  // The same-line text before the amount was longer than BEFORE_CAP: not read, so rejected.
  capHit: boolean;
  // `before` starts at the line start (not cut at a previous amount).
  atLineStart: boolean;
  // The nearest line above is a component heading ("Room 2", "Extras", "Insurance", "Cabin A").
  headingAbove: boolean;
  // ...or a room / upgrade style line ("Room 2: Deluxe", "Sea view upgrade"): an occupancy row, not a deal total.
  roomAbove: boolean;
}

const SEPARATOR_ONLY_GAP_RE = /^[\s\-–—/]*$/;

function amountSpan(o: MoneyOccurrence): { aStart: number; aEnd: number } {
  const evidenceText = o.hay.flat.slice(o.start, o.end);
  const found = moneyTokens().exec(evidenceText);
  const aStart = o.start + (found?.index ?? 0);
  return { aStart, aEnd: aStart + (found ? found[0].length : evidenceText.length) };
}

function moneyContext(o: MoneyOccurrence): MoneyContext {
  const h = o.hay;
  const { aStart, aEnd } = amountSpan(o);
  const li = lineAt(h, aStart);
  const ls = h.lineStarts[li];
  const line = lineText(h, li);
  const a0 = aStart - ls;
  const a1 = aEnd - ls;
  const tokens = [...line.matchAll(moneyTokens())].map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  const k = tokens.findIndex((t) => t.start <= a0 && t.end >= a1);

  // The label grammar, "not after a word" and the vetoes all run on the UNCLIPPED text
  // before the amount (from the line start or the previous amount), so a long label chain
  // cannot push "Was" / "Deposit" out of view.
  let before: string;
  let after: string;
  let stacked = false;
  // A dash / slash straight after the previous amount is a separator ("Was £1,500 - Now £1,200"), not part of the label.
  if (k > 0) before = splitGap(line.slice(tokens[k - 1].end, a0)).right.replace(/^\s*[-–—/]\s*/, ' ');
  else before = line.slice(0, a0);
  if (k >= 0 && k < tokens.length - 1) {
    const gap = line.slice(a1, tokens[k + 1].start);
    after = splitGap(gap).left.slice(0, AFTER_CHARS);
    // No separator text between two amounts, or a Now / Was / Sale / Offer lead-in on the next one.
    // A second amount whose OWN leading label is empty (even after a separator: "£1,800 | £1,500",
    // "£1,800 (£1,500)") is a competing price, unless it carries a per-person marker of its own.
    const nextLabel = splitGap(gap).right;
    const nextEnd = tokens[k + 1].end;
    const nextAfter = line.slice(nextEnd, k + 2 < tokens.length ? tokens[k + 2].start : nextEnd + AFTER_CHARS);
    stacked =
      SEPARATOR_ONLY_GAP_RE.test(gap) || SALE_LEAD_RE.test(nextLabel) || (PUNCT_ONLY_RE.test(nextLabel) && !PERSON_MARKER_ANY_RE.test(nextAfter));
  } else {
    after = line.slice(a1, a1 + AFTER_CHARS);
  }
  const capHit = before.length > BEFORE_CAP;

  let above = '';
  let creditedAbove = '';
  let below = '';
  const alone = PUNCT_ONLY_RE.test(before) && PUNCT_ONLY_RE.test(after.replace(PERSON_MARKER_STRIP_RE, ''));
  if (alone) {
    const last = h.lineStarts.length - 1;
    const n1 = li < last ? lineText(h, li + 1) : '';
    // Line above: a label for THIS amount, unless it is a marker hanging under the amount above it.
    if (li > 0) {
      const p1 = lineText(h, li - 1);
      const markerUnderPrevious = MARKER_LINE_RE.test(p1) && li > 1 && isAmountOnlyLine(lineText(h, li - 2));
      if (!hasAmount(p1) && !markerUnderPrevious) {
        above = p1.slice(-CONTEXT_CHARS);
        // A label only credits this amount when no other price follows it: another amount on the next
        // line (unless that line carries a per-person marker: "£1,200pp", "per person £1,200") or a
        // "Now" / "Was" line is stacking: "Total price / £1,500 / Now / £1,200" is ambiguous.
        const stackedBelow = n1 !== '' && ((hasAmount(n1) && !PERSON_MARKER_ANY_RE.test(n1)) || NOW_OR_WAS_LINE_RE.test(n1));
        // ...and a section heading above the label ("Flights / Total / £400") makes it a section total.
        const sectionTotal = li > 1 && COMPONENT_HEADING_RE.test(lineText(h, li - 2));
        if (!stackedBelow && !sectionTotal) creditedAbove = above;
      }
    }
    // Line below: a marker for THIS amount, unless it is a label for the amount below it.
    if (li < last) {
      const labelForNext = li + 2 <= last && isAmountOnlyLine(lineText(h, li + 2));
      if (!labelForNext && !hasAmount(n1)) below = n1.slice(0, CONTEXT_CHARS);
    }
  }
  const headingAbove = li > 0 && COMPONENT_HEADING_RE.test(lineText(h, li - 1));
  return { before, after, above, creditedAbove, below, stacked, capHit, atLineStart: !(k > 0), headingAbove, roomAbove: li > 0 && ROOM_VOCAB_RE.test(lineText(h, li - 1)) };
}

export type LabelStrength = 'strong' | 'weak' | null;

function totalLabelStrength(ctx: MoneyContext): LabelStrength {
  let weak = false;
  for (const l of TOTAL_LABELS) {
    // A weak same-line label under a component heading ("Flights / Price £400") is a section price.
    const sameLine = l.weak ? !ctx.headingAbove && !!l.before?.test(ctx.before) : !!l.before?.test(ctx.before);
    const hit = l.ownLineStart
      ? ctx.atLineStart && !ctx.headingAbove && !ctx.roomAbove && !!l.before?.test(ctx.before)
      : sameLine || !!(l.above?.test(ctx.creditedAbove) || l.after?.test(ctx.after));
    if (!hit) continue;
    if (!l.weak) return 'strong';
    weak = true;
  }
  return weak ? 'weak' : null;
}

const COMPETITOR_LINES = 3;
const amountValue = (token: string): number => Number(token.replace(/[^\d.]/g, ''));

// Weak labels also lose to a per-person / nightly marker nearby (6 lines above, 2 below, same segment).
const NIGHTLY_RE = /(?<!\p{L})(?:nightly|pppn|per\s+night|a\s+night)(?!\p{L})|\/\s?night/iu;
const DISTANT_MARKER_RE = new RegExp(`${PERSON_MARKERS.map((m) => m.re.source).join('|')}|${NIGHTLY_RE.source}`, 'iu');
const DISTANT_MARKER_STRIP_RE = new RegExp(DISTANT_MARKER_RE.source, 'giu');
const MARKER_LINES_ABOVE = 6;
const MARKER_LINES_BELOW = 2;
// "for the excursion" / "for insurance" after a weak amount: a component, not the deal ("for 2 adults" is fine).
const FOR_WORD_AFTER_RE = /^\s*for\s+(?!\d)(?!(?:the\s+|your\s+|our\s+|this\s+)?(?:holiday|package|trip|booking|stay)(?!\p{L}))\p{L}/iu;
const OWN_PRICE_WORD_RE = /(?<!\p{L})(?:price|cost)(?!\p{L})/iu;

function distantMarker(o: MoneyOccurrence): boolean {
  const h = o.hay;
  const li = lineAt(h, amountSpan(o).aStart);
  const last = h.lineStarts.length - 1;
  for (let i = Math.max(0, li - MARKER_LINES_ABOVE); i <= Math.min(last, li + MARKER_LINES_BELOW); i++) {
    if (i === li || !DISTANT_MARKER_RE.test(lineText(h, i))) continue;
    // A marker belongs to ANOTHER amount only when the line is nothing but amount(s) + marker(s)
    // ("£1,200pp", "per person £599", "(£1,200 per person)"), or is a bare marker directly below
    // another amount-only line. Any other wording makes it a general statement about the page.
    const text = lineText(h, i);
    const bare = text.replace(moneyTokens(), '').replace(DISTANT_MARKER_STRIP_RE, '').replace(/[\s:.,;()\-–—|/]/g, '') === '';
    const gluedToAmount = bare && hasAmount(text);
    const bareUnderOther = bare && !hasAmount(text) && i > 0 && i - 1 !== li && isAmountOnlyLine(lineText(h, i - 1));
    if (!gluedToAmount && !bareUnderOther) return true;
  }
  return false;
}

// A weak label loses to another amount with a different value that is not vetoed and either carries a
// strong label ANYWHERE in the segment, a weak label within +-3 lines (option list), or, on the same
// line, a price word of its own ("Our price £1,200 Their price £1,500").
function hasCompetingTotal(o: MoneyOccurrence): boolean {
  const h = o.hay;
  const { aStart, aEnd } = amountSpan(o);
  const own = amountValue(h.flat.slice(aStart, aEnd));
  const li = lineAt(h, aStart);
  for (let i = 0; i < h.lineStarts.length; i++) {
    const near = Math.abs(i - li) <= COMPETITOR_LINES;
    for (const m of lineText(h, i).matchAll(moneyTokens())) {
      const start = h.lineStarts[i] + (m.index ?? 0);
      if (start === aStart || amountValue(m[0]) === own) continue;
      const other = { hay: h, start, end: start + m[0].length };
      const strength = salesStrength(other);
      if (strength === 'strong') return true;
      if (strength === 'vetoed' || !near) continue;
      if (strength === 'weak' || (i === li && OWN_PRICE_WORD_RE.test(moneyContext(other).before))) return true;
    }
  }
  return false;
}

// 'vetoed': a veto word / layout rule applies; otherwise the strength of the label (null: none).
export function salesStrength(o: MoneyOccurrence): LabelStrength | 'vetoed' {
  const ctx = moneyContext(o);
  if (ctx.capHit) return 'vetoed';
  const around = `${ctx.above} ${ctx.before} £ ${ctx.after} ${ctx.below}`;
  if (ctx.stacked || COMPONENT_AFTER_RE.test(`${ctx.after} ${ctx.below}`)) return 'vetoed';
  if (VETO_TOTAL_RE.test(around) || ROW_LABEL_VETO_RE.test(`${ctx.above} ${ctx.before}`) || PAY_TODAY_RE.test(around)) return 'vetoed';
  const strength = totalLabelStrength(ctx);
  if (strength === 'weak' && (FOR_WORD_AFTER_RE.test(ctx.after) || FOR_WORD_AFTER_RE.test(ctx.below) || distantMarker(o))) return 'vetoed';
  return strength;
}

function salesReject(o: MoneyOccurrence): MoneyRejectReason | null {
  const strength = salesStrength(o);
  if (strength === 'vetoed') return 'money_context';
  if (strength === 'strong') return null;
  if (strength === 'weak') return hasCompetingTotal(o) ? 'money_context' : null;
  return 'money_no_total_label';
}

/** Null when the amount is acceptable for `field`; otherwise the reason it is not. */
export function moneyContextReject(field: FallbackField, o: MoneyOccurrence): MoneyRejectReason | null {
  if (o.hay.path !== undefined) return dataReject(field, o.hay.path);
  if (field !== 'price_per_person') return salesReject(o);

  const ctx = moneyContext(o);
  if (ctx.capHit) return 'money_context';
  const around = `${ctx.above} ${ctx.before} £ ${ctx.after} ${ctx.below}`;
  const marked = PERSON_MARKER_ANY_RE.test(`${ctx.above} ${ctx.before}`) || PERSON_MARKER_ANY_RE.test(`${ctx.after} ${ctx.below}`);
  if (!marked) return 'money_not_per_person';
  return VETO_PER_PERSON_RE.test(around) || PAY_TODAY_RE.test(around) ? 'money_context' : null;
}
