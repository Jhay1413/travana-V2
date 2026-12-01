import type { ScrapedQuoteJson } from '../../easyjet/easyjet.types';
import type { ExtractionSpec } from './extraction.types';
import type { ValidationResult } from './extraction.validate';

// Decides WHICH fields the one AI fallback call may read for an import. PURE: no
// I/O, no AI. The plan only ever names fields that are empty / zero / invalid (or
// flagged as prose); a non-empty price is never put up for replacement, and a
// non-empty value from a picked rule is never touched.

export type FallbackPackageType = NonNullable<ExtractionSpec['packageType']>;

// Quote-level fields the AI may fill. `travel_date` doubles as the cruise sailing
// date (one value -> travel_date + cruise_date). Airport fields are NOT here: the
// quote has no top-level airport fields (they live on quote.flights, which the
// flight refiner owns).
export const HOLIDAY_FALLBACK_FIELDS = [
  'sales_price',
  'price_per_person',
  'travel_date',
  'no_of_nights',
  'accommodation',
  'board_basis',
  'room_type',
  'country',
  'destination',
  'resort',
] as const;

export const CRUISE_FALLBACK_FIELDS = [
  'sales_price',
  'price_per_person',
  'travel_date',
  'no_of_nights',
  'cruise_line',
  'ship_name',
  'cruise_title',
  'cabin_type',
  'embarkation',
  'debarkation',
] as const;

export type FallbackField = (typeof HOLIDAY_FALLBACK_FIELDS)[number] | (typeof CRUISE_FALLBACK_FIELDS)[number];

export interface FallbackPlan {
  packageType: FallbackPackageType;
  fields: FallbackField[];
  // Read the day-by-day itinerary from a separate window (cruise, no picked itinerary section).
  itinerary: boolean;
  // SHADOW fields: already filled by a rule on probation. They are sent to the model and verified
  // exactly like planned fields (so they are also listed in `fields`), but their values are NEVER
  // applied to the quote. Absent when there are none.
  shadow?: FallbackField[];
}

const MONEY_FIELDS: readonly FallbackField[] = ['sales_price', 'price_per_person'];
const PROSE_FIELDS: readonly FallbackField[] = ['accommodation', 'ship_name', 'cruise_title'];
const CODE_FIELDS: readonly FallbackField[] = [
  'accommodation', 'ship_name', 'cruise_line', 'cruise_title', 'resort', 'destination', 'country',
  'cabin_type', 'room_type', 'embarkation', 'debarkation',
];
const REQUIRED: Record<'package-holiday' | 'cruise', readonly FallbackField[]> = {
  'package-holiday': ['accommodation', 'no_of_nights', 'travel_date'],
  cruise: ['cruise_line', 'ship_name', 'travel_date'],
};

const EMPTY_PLAN = (packageType: FallbackPackageType): FallbackPlan => ({ packageType, fields: [], itinerary: false });

function isEmpty(v: unknown): boolean {
  return v === '' || v === 0 || v == null;
}

// The lodge block's own markers (see the interpreter's lodge section): any of them on
// the quote means the page was read as a lodge even when no packageType was declared.
function hasLodgeSignals(quote: ScrapedQuoteJson): boolean {
  return !!(quote.lodge_type || quote.lodge_code || quote.lodge_park_name || quote.cottage_id || quote.hot_tub);
}

export function resolvePackageType(
  quote: ScrapedQuoteJson,
  spec: ExtractionSpec,
  inputType?: ExtractionSpec['packageType'],
): FallbackPackageType {
  // A SPEC-declared type is authoritative. Lodge signals on the quote beat an INPUT-declared
  // type (the interpreter ignores the input type, and lodges get no AI).
  if (spec.packageType) return spec.packageType;
  if (hasLodgeSignals(quote)) return 'lodge';
  if (inputType) return inputType;
  return quote.cruise_line ? 'cruise' : 'package-holiday';
}

// Page evidence that an undeclared "package holiday" is really a cruise: the spec
// declares cruise rules, the quote carries cruise values, or the title / url /
// headings say so. Conservative: any hit stops holiday NAME fields being planned.
const CRUISE_WORDS_RE = /cruise|sailing|voyage/i;
const CRUISE_SPEC_KEYS = ['cruise_line', 'ship_name', 'cruise_title', 'cruise_date', 'cabin_type', 'embarkation', 'debarkation'];
const HOLIDAY_NAME_FIELDS: readonly FallbackField[] = ['accommodation', 'board_basis', 'room_type', 'resort'];

export interface PlanSignals {
  title?: string;
  url?: string;
  headings?: readonly string[];
}

function looksLikeCruise(quote: ScrapedQuoteJson, spec: ExtractionSpec, signals?: PlanSignals): boolean {
  if (quote.ship_name || quote.cruise_title || quote.cabin_type || quote.embarkation) return true;
  if (CRUISE_SPEC_KEYS.some((k) => spec.fields?.[k] != null || spec.constants?.[k] != null)) return true;
  return [signals?.title, signals?.url, ...(signals?.headings ?? [])].some((s) => !!s && CRUISE_WORDS_RE.test(s));
}

// The interpreter substitutes the TOUR OPERATOR as the cruise line when no rule, constant or static fallback
// produced one (so the cruise block is still emitted). That value says nothing about the sailing: a portal can
// sell several lines. The interpreter reports it as a FACT (`cruiseLineFromOperator`), not a shape guess: a
// line that equals the operator because the supplier IS the line (Celebrity, MSC, ...) never sets the flag.
// For planning it counts as EMPTY so the AI may read the real line; if nothing verifiable comes back the
// quote keeps it (apply only writes verified values).

export function planAiFallback(
  quote: ScrapedQuoteJson,
  validation: ValidationResult,
  spec: ExtractionSpec,
  inputPackageType?: ExtractionSpec['packageType'],
  signals?: PlanSignals,
  shadowFields?: readonly FallbackField[],
  // Fields the AI has repeatedly answered empty for this supplier (config.aiEmpty): simply not planned.
  // Validation errors still show to the agent. Never affects shadow fields (rules on probation).
  pausedFields?: readonly FallbackField[],
  // The interpreter's cruise_line came only from the tour-operator substitution (see above).
  cruiseLineFromOperator?: boolean,
): FallbackPlan {
  const packageType = resolvePackageType(quote, spec, inputPackageType);
  if (packageType === 'lodge') return EMPTY_PLAN(packageType);
  if (validation.issues.some((i) => i.code === 'CAPTURE_INCOMPLETE')) return EMPTY_PLAN(packageType);

  const scope: readonly FallbackField[] = packageType === 'cruise' ? CRUISE_FALLBACK_FIELDS : HOLIDAY_FALLBACK_FIELDS;
  const inScope = new Set<FallbackField>(scope);
  const record: Record<string, unknown> = { ...(quote as unknown as Record<string, unknown>) };
  if (cruiseLineFromOperator === true && spec.fields?.cruise_line?.origin !== 'picked') record.cruise_line = '';
  const wanted = new Set<FallbackField>();
  const want = (f: FallbackField): void => {
    if (inScope.has(f)) wanted.add(f);
  };

  for (const issue of validation.issues) {
    switch (issue.code) {
      case 'PRICE_ZERO':
        want('sales_price');
        if (isEmpty(quote.price_per_person)) want('price_per_person');
        break;
      case 'DATE_NOT_ISO':
      case 'DATE_OUT_OF_RANGE':
        want('travel_date');
        break;
      case 'PICKED_FIELD_MISSED':
        // cruise_date is the same value as travel_date.
        if (issue.field === 'cruise_date') want('travel_date');
        else if (issue.field) want(issue.field as FallbackField);
        break;
      case 'FIELD_LOOKS_LIKE_PROSE':
        // Only the identity fields; flights[i].* are the flight refiner's.
        if (PROSE_FIELDS.includes(issue.field as FallbackField)) want(issue.field as FallbackField);
        break;
      case 'FIELD_LOOKS_LIKE_CODE':
      case 'CRUISE_PORT_IS_AIRPORT':
        // An id-like code (or an airport) where a name belongs: planned like prose, for the in-scope fields only.
        if (issue.field && CODE_FIELDS.includes(issue.field as FallbackField)) want(issue.field as FallbackField);
        break;
      case 'SPEC_COVERAGE_LOW':
        for (const f of scope) if (isEmpty(record[f])) want(f);
        break;
      default:
        break;
    }
  }
  for (const f of REQUIRED[packageType]) if (isEmpty(record[f])) want(f);

  const cruiseLike = packageType === 'package-holiday' && !spec.packageType && !inputPackageType && looksLikeCruise(quote, spec, signals);
  const paused = new Set<FallbackField>(pausedFields ?? []);
  const fields = scope.filter(
    (f) => wanted.has(f) && !paused.has(f) && !isProtectedPick(f, record, spec) && !(cruiseLike && HOLIDAY_NAME_FIELDS.includes(f)),
  );
  const itinerary =
    packageType === 'cruise' &&
    !spec.itinerarySection &&
    validation.issues.some((i) => i.code === 'CRUISE_ITINERARY_MISSING');

  // A rule on probation produced a value, so the plan would not name it: add it as a shadow field. A picked
  // rule is never a shadow field, except when its value came from an auto-repair `backup` behind it.
  const shadow = (shadowFields ?? []).filter(
    (f) => inScope.has(f) && !fields.includes(f) && !isEmpty(record[f]) && (spec.fields?.[f]?.origin !== 'picked' || !!spec.fields?.[f]?.backup),
  );
  return shadow.length > 0 ? { packageType, fields: [...fields, ...shadow], itinerary, shadow } : { packageType, fields, itinerary };
}

// A non-empty value that came from a picked rule is the agent's own and is never replaced.
// Money is empty-only by construction: only PRICE_ZERO (sales_price == 0), an empty
// per-person price, or an empty-field trigger can name a price, so a non-empty price
// is also dropped here regardless of which trigger asked for it.
function isProtectedPick(field: FallbackField, record: Record<string, unknown>, spec: ExtractionSpec): boolean {
  if (MONEY_FIELDS.includes(field) && !isEmpty(record[field])) return true;
  const ruleKeys: string[] = field === 'travel_date' ? ['travel_date', 'cruise_date'] : [field];
  return ruleKeys.some((k) => spec.fields?.[k]?.origin === 'picked' && !isEmpty(record[k === 'cruise_date' ? 'travel_date' : k]));
}
