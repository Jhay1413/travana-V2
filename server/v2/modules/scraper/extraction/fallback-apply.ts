import type { ScrapedQuoteJson } from '../../easyjet/easyjet.types';
import type { FallbackPlan } from './fallback-plan';
import type { VerifiedFallback } from './fallback-verify';

// Writes verified AI values onto the quote, and can take them back. PURE: no I/O.
//
// QUOTE SHAPE: the cruise block (cruise_line, ship_name, cruise_date, ...) is only
// emitted by the interpreter when cruise_line is non-empty, and the client
// (json-import-handler isCruiseFormat) only routes a deal to its cruise importer
// when BOTH cruise_line and ship_name keys are present. So when the AI supplies
// cruise_line for a cruise page that had no block, the block is materialised here
// with the same empty defaults the interpreter uses, and a verified date is
// written to travel_date AND cruise_date (the interpreter keeps them equal).

type Writable = Record<string, unknown>;

interface Saved {
  had: boolean;
  value: unknown;
  owner: string;
}

const CRUISE_BLOCK_DEFAULTS: readonly (readonly [string, string | boolean])[] = [
  ['ship_name', ''],
  ['cruise_title', ''],
  ['embarkation', ''],
  ['debarkation', ''],
  ['cabin_type', ''],
  ['cabin_number', ''],
  ['cruise_only', false],
  ['cruise_extras', ''],
];

export interface FallbackApplication {
  // Field names the caller should report as AI-read (plan order; cruise_date follows travel_date).
  names: string[];
  saved: Map<string, Saved>;
}

function isEmpty(v: unknown): boolean {
  return v === '' || v === 0 || v == null;
}

function remember(app: FallbackApplication, rec: Writable, key: string, owner: string): void {
  if (!app.saved.has(key)) app.saved.set(key, { had: key in rec, value: rec[key], owner });
}

export function applyFallbackFields(quote: ScrapedQuoteJson, verified: VerifiedFallback['fields'], plan: FallbackPlan): FallbackApplication {
  const rec = quote as unknown as Writable;
  const app: FallbackApplication = { names: [], saved: new Map() };
  const put = (key: string, value: unknown, owner: string): void => {
    remember(app, rec, key, owner);
    rec[key] = value;
  };

  const previousDate = quote.travel_date;
  for (const field of plan.fields) {
    if (plan.shadow?.includes(field)) continue; // shadow fields are verified only, never applied
    const value = verified[field];
    if (value === undefined) continue;
    put(field, value, field);
    app.names.push(field);
  }

  // Only a cruise_line written by THIS call creates / back-fills the cruise block; a
  // quote the AI did not change is left exactly as the interpreter produced it.
  const wroteLine = plan.packageType === 'cruise' && verified.cruise_line !== undefined;
  if (wroteLine) {
    for (const [key, fallback] of CRUISE_BLOCK_DEFAULTS) {
      if (rec[key] === undefined) put(key, fallback, 'cruise_line');
    }
    if (!quote.cruise_title && quote.quote_title) put('cruise_title', quote.quote_title, 'cruise_line');
    if (verified.travel_date === undefined && isEmpty(rec.cruise_date) && quote.travel_date) put('cruise_date', quote.travel_date, 'cruise_line');
  }
  if (plan.packageType === 'cruise' && quote.cruise_line && verified.travel_date !== undefined) {
    put('cruise_date', verified.travel_date, 'travel_date');
    app.names.splice(app.names.indexOf('travel_date') + 1, 0, 'cruise_date');
  }

  // check_in_date_time mirrors the travel date in the interpreter's output.
  if (verified.travel_date !== undefined && (isEmpty(quote.check_in_date_time) || quote.check_in_date_time === previousDate)) {
    put('check_in_date_time', verified.travel_date, 'travel_date');
  }
  return app;
}

/** Remembers the itinerary-related keys before the itinerary helper rewrites them. */
export function snapshotItinerary(quote: ScrapedQuoteJson, app: FallbackApplication): void {
  const rec = quote as unknown as Writable;
  remember(app, rec, 'itinerary', 'itinerary');
  remember(app, rec, 'debarkation', 'itinerary');
}

/** Restores every key owned by one of `names` to its pre-fallback value (or removes it). */
export function revertFallbackFields(quote: ScrapedQuoteJson, app: FallbackApplication, names: ReadonlySet<string>): void {
  const rec = quote as unknown as Writable;
  for (const [key, saved] of app.saved) {
    if (!names.has(saved.owner)) continue;
    if (saved.had) rec[key] = saved.value;
    else delete rec[key];
  }
  app.names = app.names.filter((n) => !names.has(n) && !(n === 'cruise_date' && names.has('travel_date')));
  // A cruise block must keep both keys the client detects it by.
  if (names.has('ship_name') && quote.cruise_line && rec.ship_name === undefined) rec.ship_name = '';
}
