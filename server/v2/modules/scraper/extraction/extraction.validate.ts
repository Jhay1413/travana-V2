import type { ScrapedQuoteJson } from '../../easyjet/easyjet.types';
import type { ExtractionSpec } from './extraction.types';
import { salesStrength, type MoneyHaystack } from './fallback-money';
import { BOARD_BASIS_VOCAB, TEMPLATE_TOKEN_RE, isFlightAirportValue, parsePortListItinerary } from './extraction.interpreter';

// Post-extraction validator (EXTRACTION_AUDIT.md §4 Phase 1): a PURE function
// that looks at an already-produced ScrapedQuoteJson and says what, if
// anything, looks wrong. No I/O, no throwing, no Express — called from the
// SERVICE layer (scraper.service.ts) so the interpreter stays a pure mapper
// and the controller stays a HTTP translator. Every check below traces back to
// a bug that was actually reproduced (EXTRACTION_AUDIT.md §1); collecting ALL
// issues instead of stopping at the first is what turns a failed import into a
// localised ticket — "which field, which rule" — rather than a bare "no" (this
// is Fellegi–Holt edit-rule localisation).
//
// This never blocks an import (EXTRACTION_AUDIT.md §5, "Hard-fail on
// validation"): agents need the deal in front of them, so the worst this does
// is warn or record an error the caller can render — never throw.

export type IssueLevel = 'error' | 'warn';

export interface Issue {
  code: string;
  level: IssueLevel;
  field?: string;
  message: string;
}

export interface ValidationResult {
  level: 'ok' | 'warn' | 'error';
  issues: Issue[];
}

export interface ValidationContext {
  url: string;
  // The captured page's innerText. Pass '' when it isn't available (e.g. the
  // automated /scrape path, where the rendered DOM lives inside the adapter
  // closure and never reaches this layer) — every check below that needs page
  // text treats an empty string as "no evidence", never as "evidence of
  // absence", so an unavailable text simply skips those checks instead of
  // manufacturing false positives.
  text: string;
  title?: string;
  spec?: ExtractionSpec;
  // The page's h1/h2 text, when the caller has it (the manual capture path
  // only). Used ONLY to narrow CRUISE_ITINERARY_MISSING below: a heading
  // literally titled "Itinerary" can survive a collapsed drawer even when
  // `text` doesn't — the drawer's own section heading sits outside the
  // collapsed content that document.body.innerText excludes, so relying on
  // `text` alone would miss the exact capture this check exists to catch.
  headings?: string[];
  // Whether the spec's picked flights section (spec.flightsSection) was located
  // on this page. Undefined means "not checked" (no evidence), so only an
  // explicit false raises the missed-section warning.
  flightsSectionFound?: boolean;
  // Same, for the direction-specific sections.
  flightsOutboundSectionFound?: boolean;
  flightsReturnSectionFound?: boolean;
  // Whether the spec's picked itinerary section (spec.itinerarySection) was located
  // on this page (undefined = not checked), and its text when it was. The partial
  // port-list comparison reads the section instead of the whole page when given.
  itinerarySectionFound?: boolean;
  itinerarySectionText?: string;
  // Fields whose picked rule resolved empty and whose attached auto-repair `backup` produced the value
  // (runExtractionSpecDetailed's backupFields). The pick still needs a human, so it is still warned about.
  backupFields?: readonly string[];
  // The interpreter derived no_of_nights from the flight dates (the page stated none): traceable warning.
  nightsDerivedFromFlights?: boolean;
}

// ─── Money ────────────────────────────────────────────────────────────────
// A failed price RULE in the interpreter returns 0 (deliberately — 0 makes
// isEmpty(0) true so the rule falls through to a fallback/other source), but
// nothing downstream distinguishes "this deal is free" from "every price rule
// missed". The result today is a £0 quote imported with a success toast
// (EXTRACTION_AUDIT.md §1.2). Zero is never a real deal price, so it is always
// an error, never merely "empty".
// A PICKED TOTAL IS NEVER WITHHELD. A price an agent picked was read off the real page
// by a human, so no arithmetic against another (possibly generated) field may
// discard it. But the arithmetic still proves the two fields CAN'T BOTH be right,
// and a wrong generated per-person price must not slip through unnoticed — so the
// UNVERIFIED field takes the blame (the client withholds the attributed field):
//   - both picked: nothing is checked (both were confirmed by hand).
//   - sales_price picked, price_per_person not: both checks run, blamed on
//     price_per_person. Virgin Voyages: picked "Grand total" £2,013.10 against a
//     generated per-person rule that read the party total £2,065.10.
//   - only price_per_person picked: both checks run, blamed on sales_price.
//   - neither picked: both checks run, blamed on sales_price.
function isPicked(ctx: ValidationContext, key: 'sales_price' | 'price_per_person'): boolean {
  return ctx.spec?.fields?.[key]?.origin === 'picked';
}

function blameUnverifiedPrice(ctx: ValidationContext): 'sales_price' | 'price_per_person' {
  return isPicked(ctx, 'sales_price') && !isPicked(ctx, 'price_per_person') ? 'price_per_person' : 'sales_price';
}

function checkMoney(quote: ScrapedQuoteJson, ctx: ValidationContext, issues: Issue[]): void {
  if (!quote.sales_price || quote.sales_price === 0) {
    issues.push({
      code: 'PRICE_ZERO',
      level: 'error',
      field: 'sales_price',
      message: 'sales_price is 0 or missing. A failed price rule returns 0, which today imports as a "successful" £0 quote — zero is never a valid deal price.',
    });
  }

  const hasBoth = quote.sales_price > 0 && quote.price_per_person > 0;
  const bothPicked = isPicked(ctx, 'sales_price') && isPicked(ctx, 'price_per_person');
  if (hasBoth && !bothPicked) {
    const blame = blameUnverifiedPrice(ctx);
    const verifiedNote = blame === 'price_per_person' ? ' sales_price was verified by hand on the page, so price_per_person is the rule to correct.' : '';

    // The Cunard bug: a per-person figure was written into the TOTAL price
    // field, so a family of 4 booking a £1,200pp cruise imported at £1,200
    // total instead of £4,800. price_per_person must reconcile with sales_price
    // for EITHER the paying adults OR the whole party (adults + children): a
    // supplier that gives children a free place prices the total on adults only,
    // and one that averages across everyone prices it on the party. Infants
    // travel free and are excluded. 5% tolerance absorbs single-supplement /
    // rounding differences that are NOT this bug.
    if (quote.adults > 0) {
      const party = quote.adults + (quote.children > 0 ? quote.children : 0);
      const withinTolerance = (travellers: number): boolean =>
        Math.abs(quote.sales_price - quote.price_per_person * travellers) / quote.sales_price <= 0.05;
      if (!withinTolerance(quote.adults) && !withinTolerance(party)) {
        issues.push({
          code: 'PRICE_PARTY_MISMATCH',
          level: 'error',
          field: blame,
          message: `sales_price (${quote.sales_price}) does not reconcile with price_per_person × adults (${quote.price_per_person} × ${quote.adults} = ${quote.price_per_person * quote.adults}) or × all travellers (adults + children) (${quote.price_per_person} × ${party} = ${quote.price_per_person * party}) — looks like a per-person figure was recorded as the total (the Cunard bug).${verifiedNote}`,
        });
      }
    }

    // A total cheaper than what ONE person pays is never legitimate — whichever
    // field is wrong, the pair can't both stand. Blamed the same way.
    if (quote.sales_price < quote.price_per_person) {
      issues.push({
        code: 'PRICE_BELOW_PER_PERSON',
        level: 'error',
        field: blame,
        message: `sales_price (${quote.sales_price}) is less than price_per_person (${quote.price_per_person}) — a total can never be cheaper than one person's share of it.${verifiedNote}`,
      });
    }
  }
}

// ─── Dates ────────────────────────────────────────────────────────────────
// Bans the exact shape EXTRACTION_AUDIT.md §1.6 calls out: z.coerce.date() and
// bare new Date(string) both silently accept garbage ("Route 66" → 1966,
// "Beverly Hills, 90210" → year 90210). Checking the ISO shape explicitly,
// then a sane calendar range, catches what coercion would have laundered into
// a schema-valid-but-wrong date.
const DATE_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

// True when an ISO date is a real calendar date inside the plausible booking
// window (yesterday .. +3 years, compared as UTC calendar days). Shared with the
// AI field fallback's verifier so both apply the very same window.
export function isIsoDateInBookingWindow(iso: string, now: Date = new Date()): boolean {
  const travelMs = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(travelMs)) return false;
  // Compared as CALENDAR DAYS (midnight UTC), not raw instants: today's date at
  // midnight minus 1 day, so "yesterday" is always in range no matter what
  // time of day this check happens to run.
  const todayMidnight = new Date(now);
  todayMidnight.setUTCHours(0, 0, 0, 0);
  const minMs = todayMidnight.getTime() - MS_PER_DAY; // today - 1 day
  const maxDate = new Date(todayMidnight);
  maxDate.setUTCFullYear(maxDate.getUTCFullYear() + 3); // today + 3 years
  return travelMs >= minMs && travelMs <= maxDate.getTime();
}

function checkDates(quote: ScrapedQuoteJson, issues: Issue[]): void {
  if (!DATE_ISO_RE.test(quote.travel_date || '')) {
    issues.push({
      code: 'DATE_NOT_ISO',
      level: 'error',
      field: 'travel_date',
      message: `travel_date "${quote.travel_date}" is not in YYYY-MM-DD form.`,
    });
    return; // nothing further to check against an unparseable date
  }

  if (!isIsoDateInBookingWindow(quote.travel_date)) {
    issues.push({
      code: 'DATE_OUT_OF_RANGE',
      level: 'error',
      field: 'travel_date',
      message: `travel_date "${quote.travel_date}" falls outside the plausible booking window (yesterday .. +3 years).`,
    });
  }
}

// ─── Cross-field consistency ────────────────────────────────────────────────
// A day-by-day itinerary is the one part of a cruise page with an independent
// ground truth for the sailing's length: N days on the table can only ever
// mean N-1 nights. When the two disagree it usually means the itinerary
// parser or the nights field drifted from the other, not that the sailing
// itself is inconsistent.
//
// It does NOT hold for an itinerary read from a PORT LIST. MSC prints
// "Santa Cruz De Tenerife | Puerto Del Rosario | Funchal (+ 3)" and states no
// day for any port, so the rows carry sequence positions rather than calendar
// days — and when the list is knowably incomplete ("(+ 3)"), the count is
// short by construction. Firing here would mean every MSC cruise raised this
// warning AND CRUISE_ITINERARY_PARTIAL, for the same already-reported cause.
// Two warnings for one fact is how a panel gets ignored, which is the same
// lesson the prose heuristic taught.
function checkItineraryNights(quote: ScrapedQuoteJson, ctx: ValidationContext, issues: Issue[]): void {
  if (!quote.itinerary || quote.itinerary.length === 0) return;
  if (isPartialPortList(quote, ctx)) return;
  const dayCount = new Set(quote.itinerary.map((i) => i.day)).size;
  if (dayCount > 0 && quote.no_of_nights !== dayCount - 1) {
    issues.push({
      code: 'NIGHTS_ITINERARY_MISMATCH',
      level: 'warn',
      field: 'no_of_nights',
      message: `no_of_nights (${quote.no_of_nights}) does not equal the itinerary's day count minus one (${dayCount} days → ${dayCount - 1} nights).`,
    });
  }
}

// ─── Cruise itinerary missing ────────────────────────────────────────────────
// The failure that motivated capturing `deepText` at all: an agent captured a
// Royal Caribbean checkout page without opening the "View Ports" drawer.
// document.body.innerText excludes collapsed content, so the whole day-by-day
// itinerary was absent from `text` — even though it was in the DOM the whole
// time (an image inside the drawer WAS captured, and "Itinerary" was in
// `headings`) — and the cruise imported with no itinerary, silently. The
// interpreter's deepText fallback (extraction.interpreter.ts) recovers this
// when a re-capture sends `deepText`, but an OLDER capture, or one where even
// deepText missed, still needs the loss to be visible rather than silent.
//
// Not every cruise page legitimately has a day-by-day plan to lose — Virgin
// Voyages' summary screen states the ship, the sailing and the cabin and
// never prints one (EXTRACTION_STATUS.md §3.2) — so this only fires when
// there's actual evidence the page HAS one: the spec having bothered to
// declare an itineraryRegex (an author decided this supplier prints one), or
// the word "itinerary" appearing on the page (body text, title or a heading)
// at all. Without that narrowing, a page like Virgin's would be flagged on
// every single import.
const ITINERARY_MENTION_RE = /\bitinerary\b/i;

function checkCruiseItineraryMissing(quote: ScrapedQuoteJson, ctx: ValidationContext, issues: Issue[]): void {
  if (!quote.cruise_line) return; // not a cruise
  if (quote.itinerary && quote.itinerary.length > 0) return;

  // A picked itinerary section that was found on the page is itself evidence of a day-by-day plan.
  const sectionFound = ctx.itinerarySectionFound === true;
  const declaresItinerary = !!ctx.spec?.itineraryRegex || sectionFound;
  const mentionsItinerary =
    ITINERARY_MENTION_RE.test(ctx.text) ||
    ITINERARY_MENTION_RE.test(ctx.title ?? '') ||
    (ctx.headings ?? []).some((h) => ITINERARY_MENTION_RE.test(h));
  if (!declaresItinerary && !mentionsItinerary) return; // may legitimately have no day-by-day plan

  issues.push({
    code: 'CRUISE_ITINERARY_MISSING',
    level: 'warn',
    field: 'itinerary',
    message: sectionFound
      ? "The itinerary section you picked was found on this page, but no days could be read from it. Check that the itinerary is fully expanded in it, or re-pick the section."
      : 'This is a cruise and the page appears to describe a day-by-day itinerary, but none was extracted. ' +
      'The likely cause: the itinerary panel/drawer was collapsed when the page was captured — it is absent ' +
      'from the captured text even though it exists in the DOM. Re-open it (e.g. "View Ports") and re-capture.',
  });
}

// ─── Cruise itinerary partial (the MSC "(+ N)" page) ─────────────────────────
// A page can state MORE ports than it renders. MSC's cruise-summary page
// prints "Santa Cruz De Tenerife | Puerto Del Rosario | Funchal (+ 3)" — three
// ports in the DOM, three more the page itself says exist but that load only
// once "View itinerary" is clicked. The interpreter's parsePortListItinerary
// (extraction.interpreter.ts) is the reader for this shape and already
// separates the visible ports from that hidden count; a capture that never
// opened "View itinerary" therefore produces an itinerary that LOOKS complete
// (no zero-row alarm — CRUISE_ITINERARY_MISSING won't fire) while quietly
// missing half the sailing.
//
// Reaching the hidden count here: the interpreter's `ScrapedQuoteJson` is not
// given a new field for it. Three routes were available — (a) add a field to
// ScrapedQuoteJson, (b) have the interpreter stash it somewhere on the quote,
// or (c) have the validator re-run the same exported, pure parser against the
// page text it already receives. (c) was taken: this validator already
// re-derives its own evidence from `ctx.text` for exactly this reason
// (checkCaptureComplete re-applies the spec's own wait.textMatches the same
// way), the interpreter stays a pure mapper untouched by a validator-only
// concern, and no schema/type migrates for a value that is cheap to
// recompute. The cost is that a sailing recovered ONLY from `deepText` (never
// `ValidationContext`, which — like `text` — only carries the visible page)
// can't be cross-checked this way; that mirrors every other check in this
// file, which reasons about the visible capture, and the real MSC page this
// exists for states its port list directly in the visible text, not behind a
// collapsed drawer.
//
// Guarded to fire only once at least one port WAS extracted: a page with no
// itinerary at all belongs to CRUISE_ITINERARY_MISSING above, and the two
// must never both fire for the same import.
// True when this quote's itinerary came from a PORT LIST that declared more
// ports than were captured. Shared with checkItineraryNights above, which must
// stay silent in that case: the rows are sequence positions, not days, and the
// list is knowably short, so a nights-vs-days comparison is meaningless rather
// than merely wrong.
// With a picked itinerary section the port list is looked for in THAT text: the
// rest of the page (a "Similar cruises" strip) would otherwise be compared against
// this sailing's itinerary.
function itineraryScopeText(ctx: ValidationContext): string {
  return ctx.itinerarySectionFound === true && ctx.itinerarySectionText ? ctx.itinerarySectionText : ctx.text;
}

function isPartialPortList(quote: ScrapedQuoteJson, ctx: ValidationContext): boolean {
  const extracted = quote.itinerary?.length ?? 0;
  const scope = itineraryScopeText(ctx);
  if (!extracted || !scope) return false;
  const portList = parsePortListItinerary(scope);
  if (!portList.ports.length) return false;
  return portList.ports.length + portList.hiddenCount > extracted;
}

function checkCruiseItineraryPartial(quote: ScrapedQuoteJson, ctx: ValidationContext, issues: Issue[]): void {
  if (!quote.cruise_line) return; // not a cruise
  const extractedCount = quote.itinerary?.length ?? 0;
  if (extractedCount === 0) return; // CRUISE_ITINERARY_MISSING's territory, not this check's

  const scope = itineraryScopeText(ctx);
  if (!scope) return;
  const portList = parsePortListItinerary(scope);
  if (!portList.ports.length) return; // no port-list shape on this page — nothing to compare against

  const declaredCount = portList.ports.length + portList.hiddenCount;
  if (declaredCount > extractedCount) {
    issues.push({
      code: 'CRUISE_ITINERARY_PARTIAL',
      level: 'warn',
      field: 'itinerary',
      message:
        `The page's port list states ${declaredCount} ports of call but only ${extractedCount} were captured ` +
        `(the MSC "(+ ${portList.hiddenCount})" shape — extra ports load only once "View itinerary" is opened). ` +
        'Re-open the itinerary panel/drawer so the full list renders, then re-capture.',
    });
  }
}

// Cunard: the title said "28-night", the body said "27 nights", the sailing
// calendar (the ground truth) also said 27 — the title was simply wrong. Two
// independently-read counts disagreeing is a signal worth surfacing even
// before anyone can say which one is right.
const NIGHTS_WORDING_RE = /\b(\d{1,2})[-\s]nights?\b/i;

function nightsFromWording(s: string | undefined): number | null {
  if (!s) return null;
  const m = NIGHTS_WORDING_RE.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  return n > 0 && n < 100 ? n : null;
}

function checkNightsSourceConflict(quote: ScrapedQuoteJson, ctx: ValidationContext, issues: Issue[]): void {
  const titleNights = nightsFromWording(ctx.title) ?? nightsFromWording(quote.quote_title) ?? nightsFromWording(quote.cruise_title);
  const bodyNights = nightsFromWording(ctx.text);
  if (titleNights != null && bodyNights != null && titleNights !== bodyNights) {
    issues.push({
      code: 'NIGHTS_SOURCE_CONFLICT',
      level: 'warn',
      field: 'no_of_nights',
      message: `The title states ${titleNights} nights but the page body states ${bodyNights} nights — they disagree (the Cunard bug: title said 28, body/calendar said 27).`,
    });
  }
}

// ─── Prose detection ────────────────────────────────────────────────────────
// The worst class of extraction bug isn't a missing value, it's a WRONG one
// that reads as plausible: TUI's arrival-airport rule used `group: 0` (the
// whole match) and returned "to your hotel, and back to the airport at the
// end of your stay" as an airport name (EXTRACTION_AUDIT.md §1.3); a
// marketing sentence has landed in a ship name, a hotel name, a quote title.
// None of these fields is ever legitimately a sentence, so anything that
// LOOKS like prose — long, multi-word, or a stock phrase repeated all over
// the page (a nav link, a footer line, a filter label) — is flagged.
//
// The word-count limit is deliberately low (3, not the ~5-6 a real proper
// noun can reach — "Independence of the Seas", "Barcelo Bavaro Palace"). The
// real bug this catches (EXTRACTION_STATUS.md §3.1, Royal Caribbean)
// is `ship_name` matching "Thrilling onboard activities" — three words,
// 27 characters, well under the 60-char length gate, and (in isolation, with
// no page text to check repetition against) the ONLY signal available that
// it's a fragment of marketing copy and not a name is that it reads as a
// phrase, not a noun. This is a warning, not a hard-fail, so the occasional
// false positive on a genuinely 3-word proper noun costs a flagged-for-review
// quote, never a blocked import — an acceptable trade against silently
// importing "Thrilling onboard activities" as a ship's name.
const PROSE_LENGTH_LIMIT = 60;
// Word count alone cannot separate prose from a real name, and tuning it down
// to catch short marketing phrases destroys the check. Measured against the
// values this pipeline actually produced: a limit of 3 flagged SEVEN of ten
// correct values — "Freedom of the Seas", "Southern Caribbean & Aruban
// Nights", "3-Day The Bahamas from Miami, FL", "Plaza Prague Hotel" — while
// STILL missing "IMPORTANT NOTICE" and "Best room". A warning that fires on
// most valid imports is worse than no warning: it teaches agents to ignore the
// panel, which then hides the real failures. Keep the word limit loose enough
// that no genuine ship, hotel or voyage name trips it.
const PROSE_WORD_LIMIT = 7;
const PROSE_REPEAT_LIMIT = 3;

// What actually separates the two classes is VOCABULARY. Ships, hotels and
// voyages are named after places, people and adjectives; they are never named
// after the things a brochure says about them. Every word here appeared in a
// real mis-extraction ("Thrilling onboard ACTIVITIES", "Non-stop
// ENTERTAINMENT", "IMPORTANT NOTICE", "BEST room choice according to…"), and
// none appears in any correct value this pipeline has produced.
const MARKETING_LEXICON =
  /\b(activities|activity|included|includes|including|options?|entertainment|programmes?|programs?|experience|enjoy|discover|save|offer|available|choice|notice|best|thrilling|award-winning)\b/i;

function countOccurrences(haystack: string, needle: string): number {
  if (!haystack || !needle) return 0;
  const hay = haystack.toLowerCase();
  const n = needle.toLowerCase();
  let count = 0;
  let idx = 0;
  while ((idx = hay.indexOf(n, idx)) !== -1) {
    count += 1;
    idx += n.length;
  }
  return count;
}

export function looksLikeProse(value: string, pageText: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.length > PROSE_LENGTH_LIMIT) return true;
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount >= PROSE_WORD_LIMIT) return true;
  // A brochure word in an identity field is the strongest single signal, and
  // the only one that catches a SHORT stock phrase like "Thrilling onboard
  // activities" (3 words, 27 chars) without flagging "Freedom of the Seas".
  if (MARKETING_LEXICON.test(trimmed)) return true;
  // Repetition is evidence of a stock phrase (a nav link, a footer line) - but a real name repeats too:
  // a hotel, resort or airport is printed in the title, the flight rows and the breadcrumbs ("Corfu" 22x,
  // "Valmar Corfu by Louis Hotels" 4x on one Jet2 page). So a value shaped like a proper noun is exempt.
  if (pageText && !isProperNounShape(trimmed) && countOccurrences(pageText, trimmed) > PROSE_REPEAT_LIMIT) return true;
  return false;
}

// Lower-case words a proper name may contain between capitalised ones ("Freedom of the Seas",
// "Valmar Corfu by Louis Hotels", "Santa Cruz de Tenerife").
const NAME_CONNECTORS = new Set([
  'of', 'the', 'by', 'de', 'del', 'della', 'di', 'da', 'do', 'du', 'des', 'la', 'le', 'las', 'los', 'el', 'and', 'y', 'et',
  'in', 'at', 'on', 'von', 'van', 'der', 'den', 'al', 'a', '&',
]);

// Title-cased words (every word starts upper-case or is a connector) with at least one lower-case letter,
// so a SHOUTED phrase ("IMPORTANT NOTICE") and a sentence fragment ("Best room", "to your hotel") are not.
// Common UI / commerce words. A Title-Case value made up ONLY of these ("Free Cancellation", "Book Now",
// "Terms And Conditions") is page boilerplate, not a name, however capitalised: it never earns the
// repetition exemption. One word outside the lexicon ("Valmar Corfu by Louis Hotels") keeps it.
export const UI_STOP_WORDS: ReadonlySet<string> = new Set([
  'free', 'cancellation', 'price', 'prices', 'pricing', 'match', 'guarantee', 'all', 'inclusive', 'your', 'holiday',
  'holidays', 'summary', 'terms', 'and', 'conditions', 'book', 'now', 'low', 'deposit', 'atol', 'protected', 'customer',
  'reviews', 'check', 'availability', 'room', 'only', 'half', 'full', 'board', 'manage', 'my', 'booking', 'cookie',
  'cookies', 'settings', 'read', 'more', 'view', 'details', 'select', 'continue', 'total', 'flights', 'flight',
  'included', 'save', 'offer', 'offers', 'deal', 'deals', 'from', 'per', 'person', 'night', 'nights', 'privacy',
  'policy', 'contact', 'us', 'help', 'sign', 'login', 'log', 'out', 'search', 'home', 'menu', 'back', 'next', 'close',
  'show', 'hide', 'see', 'get', 'best', 'great', 'special', 'important', 'information', 'add', 'remove', 'edit', 'pay',
  'later', 'today', 'accept', 'decline', 'cancel', 'confirm', 'quote', 'quotes', 'plus', 'extra', 'extras', 'self',
  'catering', 'bed', 'breakfast', 'dinner', 'lunch', 'meals', 'transfers', 'transfer', 'baggage', 'luggage',
]);

// A value made only of UI words, or exactly a board-basis term ("Half Board", "Room Only").
function isBoilerplate(words: readonly string[], value: string): boolean {
  const lower = value.toLowerCase().replace(/\s+/g, ' ');
  if (BOARD_BASIS_VOCAB.some((t) => t.toLowerCase() === lower)) return true;
  const significant = words.map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter((w) => w && !NAME_CONNECTORS.has(w));
  return significant.length > 0 && significant.every((w) => UI_STOP_WORDS.has(w));
}

function isProperNounShape(value: string): boolean {
  if (!/\p{Ll}/u.test(value)) return false;
  const words = value.split(/\s+/).filter(Boolean);
  if (!words.every((w, i) => /^[\p{Lu}\d]/u.test(w) || (i > 0 && NAME_CONNECTORS.has(w.toLowerCase())))) return false;
  return !isBoilerplate(words, value);
}

const PROSE_IDENTITY_FIELDS = ['ship_name', 'accommodation', 'quote_title', 'cruise_title'] as const;

function checkProseFields(quote: ScrapedQuoteJson, ctx: ValidationContext, issues: Issue[]): void {
  for (const field of PROSE_IDENTITY_FIELDS) {
    const value = quote[field];
    if (typeof value === 'string' && looksLikeProse(value, ctx.text)) {
      issues.push({
        code: 'FIELD_LOOKS_LIKE_PROSE',
        level: 'warn',
        field,
        message: `${field} ("${value}") reads like marketing prose or a stock phrase, not a name — e.g. "Thrilling onboard activities" or "IMPORTANT NOTICE" landing in an identity field.`,
      });
    }
  }

  quote.flights?.forEach((flight, i) => {
    for (const key of ['departing_airport_name', 'arrival_airport_name'] as const) {
      const value = flight[key];
      if (value && looksLikeProse(value, ctx.text)) {
        issues.push({
          code: 'FIELD_LOOKS_LIKE_PROSE',
          level: 'warn',
          field: `flights[${i}].${key}`,
          message: `flights[${i}].${key} ("${value}") reads like marketing prose, not an airport name — e.g. TUI's "to your hotel, and back to the airport at the end of your stay" (a group:0 capture-the-whole-match bug).`,
        });
      }
    }
  });
}

// ─── A code is not a name ────────────────────────────────────────────────────
// A generated spec once set ship_name to "150013" (the page URL's shipCode param) while the real ship,
// "Marella Discovery 2", was printed on the page. The value is non-empty, so nothing noticed. A name
// field holding an id-like token is flagged so the AI fallback may read the real name.
const CODE_NAME_FIELDS = [
  'accommodation', 'ship_name', 'cruise_line', 'cruise_title', 'resort', 'destination', 'country',
  'cabin_type', 'room_type', 'embarkation', 'debarkation',
] as const;

function urlParamValues(url: string): string[] {
  try {
    return [...new URL(url).searchParams.values()].map((v) => v.trim().toLowerCase()).filter(Boolean);
  } catch {
    return [];
  }
}

// Cabin / room category codes ("1A", "B2") are legitimate values, so those two fields skip the SHAPE rule
// and keep only the URL-parameter rule (and the template-placeholder rule below).
const NO_SHAPE_RULE_FIELDS: ReadonlySet<string> = new Set(['cabin_type', 'room_type']);
export const hasCodeShapeRule = (field: string): boolean => !NO_SHAPE_RULE_FIELDS.has(field);

// No letters at all; or ONE token mixing digits with at most 2 letters ("ZO03", "L34386") - both SHAPE rules,
// skipped when `shape` is false; or a query-param value of the capture URL that the visible page text
// never prints.
export function looksLikeCode(value: string, url: string, pageText: string, shape = true): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (shape) {
    if (!/\p{L}/u.test(trimmed)) return true;
    const letters = trimmed.match(/\p{L}/gu)?.length ?? 0;
    if (!/\s/.test(trimmed) && /\d/.test(trimmed) && letters <= 2) return true;
  }
  const lower = trimmed.toLowerCase();
  return !!pageText && urlParamValues(url).includes(lower) && !pageText.toLowerCase().includes(lower);
}

function checkCodeFields(quote: ScrapedQuoteJson, ctx: ValidationContext, issues: Issue[]): void {
  const record = quote as unknown as Record<string, unknown>;
  for (const field of CODE_NAME_FIELDS) {
    const value = record[field];
    if (typeof value !== 'string') continue;
    if (TEMPLATE_TOKEN_RE.test(value)) {
      issues.push({
        code: 'FIELD_LOOKS_LIKE_CODE',
        level: 'warn',
        field,
        message: `${field} ("${value}") contains unrendered template text (e.g. UA_only, {{...}}, undefined), not a name.`,
      });
    } else if (looksLikeCode(value, ctx.url, ctx.text, hasCodeShapeRule(field))) {
      issues.push({
        code: 'FIELD_LOOKS_LIKE_CODE',
        level: 'warn',
        field,
        message: `${field} ("${value}") is an id-like code, not a name - e.g. a URL parameter such as shipCode=150013 read instead of the ship's printed name.`,
      });
    }
  }
}

// A cruise port that is a bare IATA code from the quote's own flights ("TFS") was read from the flights
// block, not the sailing. The interpreter swaps in the itinerary's port when it has one; this fires only
// when it had none to swap in. A port that merely shares an airport's NAME (Barcelona, Southampton) is
// normal and never warned about.
const BARE_IATA_RE = /^[A-Za-z]{3}$/;

function checkCruisePortIsAirport(quote: ScrapedQuoteJson, issues: Issue[]): void {
  if (!quote.cruise_line || !quote.flights?.length) return;
  for (const field of ['embarkation', 'debarkation'] as const) {
    const value = quote[field];
    if (typeof value === 'string' && BARE_IATA_RE.test(value.trim()) && isFlightAirportValue(value, quote.flights)) {
      issues.push({
        code: 'CRUISE_PORT_IS_AIRPORT',
        level: 'warn',
        field,
        message: `${field} ("${value}") is an airport code from this quote's flights, not a cruise port - the sailing's own port is on the itinerary.`,
      });
    }
  }
}

// ─── Capture completeness ────────────────────────────────────────────────────
// A spec's own wait.textMatches already exists to tell the AUTOMATED /scrape
// path when the priced quote has rendered (dom.adapter.ts waits for it before
// reading the DOM). The manual capture path has no such wait — the agent's own
// browser sends whatever it captured — so this re-applies the same field as a
// post-hoc gate: if the text the spec expects to see once the page is ready
// never appears, the capture was probably taken before the price finished
// loading. Only evaluated when real page text is available (ctx.text) — an
// empty ctx.text means "not supplied" here, not "the page was blank", so it
// must never fabricate this error for a caller that has no text to check.
// A pound amount of at least £100 (3+ digits before any decimals, thousands commas allowed), or the same
// with a GBP suffix. Three digits, not two: a still-loading page routinely shows small furniture such as
// "£5 off" or a "£10 deposit", while a real holiday or cruise total is never under £100. "£" and its digits
// may sit on separate lines (some portals print them that way).

const AMOUNT_RE = /£\s?\d{1,3}(?:,\d{3})+|£\s?\d{3,}|\b\d{3,}(?:[.,]\d+)?\s?GBP\b/i;

export function pageShowsAmount(text: string): boolean {
  return AMOUNT_RE.test(text);
}

// True when the page prints an amount under a STRONG deal-total label ("Total price £3810.00") - the same
// check the AI money verifier applies. Weak labels ("price", "now", "2 adults") and from / pp / deposit /
// save amounts do not count: a half-loaded page shows those.
export function pageShowsStrongTotal(text: string): boolean {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (lines.length === 0) return false;
  const lineStarts: number[] = [];
  const lineLens: number[] = [];
  let at = 0;
  for (const l of lines) {
    lineStarts.push(at);
    lineLens.push(l.length);
    at += l.length + 1;
  }
  const hay: MoneyHaystack = { flat: lines.join(' '), lineStarts, lineLens };
  const token = /(?:[£$€]\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:GBP|USD|EUR)(?!\p{L}))/giu;
  for (const m of hay.flat.matchAll(token)) {
    const start = m.index ?? 0;
    if (salesStrength({ hay, start, end: start + m[0].length }) === 'strong') return true;
  }
  return false;
}

function checkCaptureComplete(quote: ScrapedQuoteJson, ctx: ValidationContext, issues: Issue[]): void {
  const textMatches = ctx.spec?.wait?.textMatches;
  if (!textMatches || !ctx.text) return;
  let re: RegExp | null = null;
  try {
    re = new RegExp(textMatches, 'i');
  } catch {
    return; // an invalid stored pattern is a spec problem, not a capture one
  }
  if (re.test(ctx.text)) return;
  // The pattern missing is only evidence of an unfinished capture when no price was read AND none is on the
  // page under a strong total label. A spec that extracted a price, or a page that plainly prints "Total
  // price £3810.00", is a loaded page (a stray "from £299pp" is not): the pattern is what drifted (a portal re-laying its price, or
  // the same spec reading a different kind of page). That is a spec-review signal, not a reason to refuse the
  // import — and CAPTURE_INCOMPLETE would also switch the AI fallback off.
  if (quote.sales_price > 0 || quote.price_per_person > 0 || pageShowsStrongTotal(ctx.text)) {
    issues.push({
      code: 'WAIT_PATTERN_STALE',
      level: 'warn',
      message: `The spec's ready-pattern (/${textMatches}/) did not match, although the page shows a price — the spec has probably drifted from the page's layout.`,
    });
    return;
  }
  issues.push({
    code: 'CAPTURE_INCOMPLETE',
    level: 'error',
    message: `The captured page never showed the pattern the spec expects once the deal has fully rendered (/${textMatches}/) — the price hadn't finished loading. Re-open the deal, wait for the price to show, then capture again.`,
  });
}

// ─── Coverage ────────────────────────────────────────────────────────────────
// A spec is trusted indefinitely once learned, with nothing to notice when it
// degrades (EXTRACTION_AUDIT.md thesis). A high fraction of the spec's OWN
// declared field rules resolving empty is the cheapest available drift
// signal: it doesn't need a ground truth, just the spec's own promises.
const SPEC_COVERAGE_WARN_THRESHOLD = 0.4;

function isResolvedEmpty(v: unknown): boolean {
  return v === '' || v === 0 || v == null;
}

function checkSpecCoverage(quote: ScrapedQuoteJson, ctx: ValidationContext, issues: Issue[]): void {
  const fields = ctx.spec?.fields;
  if (!fields) return;
  const keys = Object.keys(fields);
  if (keys.length === 0) return;

  const record = quote as unknown as Record<string, unknown>;
  const emptyCount = keys.filter((key) => isResolvedEmpty(record[key])).length;
  const fraction = emptyCount / keys.length;

  if (fraction > SPEC_COVERAGE_WARN_THRESHOLD) {
    issues.push({
      code: 'SPEC_COVERAGE_LOW',
      level: 'warn',
      message: `${emptyCount}/${keys.length} of the spec's declared field rules (${Math.round(fraction * 100)}%) resolved empty — the spec may have drifted from the page's current layout.`,
    });
  }
}

// ─── Picked fields that stopped matching ────────────────────────────────────
// A field an agent picked on the page was verified once, against that one page.
// If the supplier later rewords the layout the rule silently yields nothing, so
// say which field and when it was picked rather than leaving a blank. Warning
// only — never blocks an import.
function checkPickedFieldsMissed(quote: ScrapedQuoteJson, ctx: ValidationContext, issues: Issue[]): void {
  const fields = ctx.spec?.fields;
  if (!fields) return;
  const record = quote as unknown as Record<string, unknown>;
  for (const [key, rule] of Object.entries(fields)) {
    if (rule.origin !== 'picked' || !(isResolvedEmpty(record[key]) || ctx.backupFields?.includes(key))) continue;
    // 0 is a normal answer for these party counts ("0 Children"), so a picked
    // count that resolved to 0 is not treated as a missed pick. A rule that
    // truly stopped matching also yields 0 here — accepted: a silent 0 for a
    // child/infant count is far less harmful than nagging on every adults-only deal.
    if ((key === 'children' || key === 'infants') && record[key] === 0) continue;
    const when = rule.pickedAt && !Number.isNaN(Date.parse(rule.pickedAt)) ? ` on ${rule.pickedAt.slice(0, 10)}` : '';
    issues.push({
      code: 'PICKED_FIELD_MISSED',
      level: 'warn',
      field: key,
      message: ctx.backupFields?.includes(key)
        ? `The field "${key}" you picked${when} no longer matches this page; an automatic backup rule filled it in. Re-pick it with the field picker.`
        : `The field "${key}" you picked${when} no longer matches this page, so it was left blank. Re-pick it with the field picker.`,
    });
  }
}

// ─── Picked flights section that was not found ─────────────────────────────
// The section was located by its heading line when the agent picked it. If the
// supplier renamed or removed that heading the parsers silently fall back to the
// whole page, so say so. Warning only — never blocks an import.
function checkFlightsSectionMissed(ctx: ValidationContext, issues: Issue[]): void {
  const checks = [
    { section: ctx.spec?.itinerarySection, found: ctx.itinerarySectionFound, field: 'itinerary_section', noun: 'itinerary section' },
    { section: ctx.spec?.flightsSection, found: ctx.flightsSectionFound, field: 'flights_section', noun: 'flights section' },
    { section: ctx.spec?.flightsOutboundSection, found: ctx.flightsOutboundSectionFound, field: 'flights_outbound_section', noun: 'outbound flights section' },
    { section: ctx.spec?.flightsReturnSection, found: ctx.flightsReturnSectionFound, field: 'flights_return_section', noun: 'return flights section' },
  ];
  for (const { section, found, field, noun } of checks) {
    if (!section || section.origin !== 'picked' || found !== false) continue;
    const when = section.pickedAt && !Number.isNaN(Date.parse(section.pickedAt)) ? ` on ${section.pickedAt.slice(0, 10)}` : '';
    issues.push({
      code: 'PICKED_FIELD_MISSED',
      level: 'warn',
      field,
      message: `The ${noun} you picked${when} wasn't found on this page — re-pick it with the field picker.`,
    });
  }
}

function overallLevel(issues: Issue[]): 'ok' | 'warn' | 'error' {
  if (issues.some((i) => i.level === 'error')) return 'error';
  if (issues.length > 0) return 'warn';
  return 'ok';
}

export function validateQuote(quote: ScrapedQuoteJson, ctx: ValidationContext): ValidationResult {
  const issues: Issue[] = [];

  checkMoney(quote, ctx, issues);
  checkDates(quote, issues);
  checkItineraryNights(quote, ctx, issues);
  checkCruiseItineraryMissing(quote, ctx, issues);
  checkCruiseItineraryPartial(quote, ctx, issues);
  checkNightsSourceConflict(quote, ctx, issues);
  checkProseFields(quote, ctx, issues);
  checkCodeFields(quote, ctx, issues);
  if (ctx.nightsDerivedFromFlights === true && quote.no_of_nights > 0) {
    // Never planned by the AI fallback: a trace for the agent, not a failure.
    issues.push({
      code: 'NIGHTS_DERIVED_FROM_FLIGHTS',
      level: 'warn',
      field: 'no_of_nights',
      message: `The page states no nights, so ${quote.no_of_nights} was worked out from the flight dates - check it against the booking.`,
    });
  }
  checkCruisePortIsAirport(quote, issues);
  checkCaptureComplete(quote, ctx, issues);
  checkSpecCoverage(quote, ctx, issues);
  checkPickedFieldsMissed(quote, ctx, issues);
  checkFlightsSectionMissed(ctx, issues);

  return { level: overallLevel(issues), issues };
}
