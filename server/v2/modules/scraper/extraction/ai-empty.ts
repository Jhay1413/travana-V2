import type { AiEmptyEntry, AiEmptyState } from './extraction.types';

// Stops asking the AI for an OPTIONAL field it keeps saying the page does not state for a supplier. PURE
// bookkeeping for config.aiEmpty. Hashed canonical page / org keys only: no page content, no raw URL.
// TUNABLE BY THE PRODUCT OWNER. Safety rules (the config is shared by every agency, so a pause affects all):
//  - only the optional fields in PAUSABLE_FIELDS can ever be paused: never money, dates, nights, accommodation,
//    cruise line, ship (nor anything the plan REQUIRES), because pausing those would blind every tenant to a
//    page that merely lacked the value once;
//  - only an answer where the model said "not stated" (null / absent) counts: a value the verifier REJECTED
//    is not an empty answer and neither counts nor resets anything;
//  - a pause needs the streak on >= AI_EMPTY_MIN_PAGES distinct pages AND from >= AI_EMPTY_MIN_ORGS distinct
//    agencies: one tenant cannot pause a field for the others;
//  - a field with pending repair candidates or an auto-repair entry is exempt (it must keep gathering evidence).

// Consecutive "asked, answered, nothing verified" imports before the field is paused...
export const AI_EMPTY_PAUSE_AFTER = 3;
// ...provided they came from at least this many distinct pages (one page re-imported proves nothing)...
export const AI_EMPTY_MIN_PAGES = 2;
// ...and from at least this many distinct agencies...
export const AI_EMPTY_MIN_ORGS = 2;
// ...and for how long the field is then left out of the AI plan.
export const AI_EMPTY_PAUSE_DAYS = 14;
export const MAX_AI_EMPTY_PAGE_KEYS = 10;
export const MAX_AI_EMPTY_ORG_KEYS = 10;

/** The ONLY fields that may ever be paused. Everything else (money, dates, nights, accommodation, line, ship) never is. */
export const PAUSABLE_FIELDS: readonly string[] = [
  'board_basis',
  'room_type',
  'country',
  'destination',
  'resort',
  'cabin_type',
  'cruise_title',
  'embarkation',
  'debarkation',
];
const PAUSABLE = new Set<string>(PAUSABLE_FIELDS);

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** What the fallback service really did: asked and got an answer, replayed a remembered answer, or had no AI. */
export type FallbackAiStatus = 'answered' | 'cached' | 'unavailable';

function isEntry(v: unknown): v is AiEmptyEntry {
  const e = v as Partial<AiEmptyEntry> | null;
  return !!e && typeof e === 'object' && typeof e.streak === 'number' && Array.isArray(e.pageKeys);
}

/** Fields currently paused: pausedUntil still in the future. An expired pause is simply not paused. */
export function pausedAiFields(state: AiEmptyState | undefined, nowMs: number): string[] {
  if (!state || typeof state !== 'object') return [];
  return Object.entries(state)
    .filter(([f, e]) => PAUSABLE.has(f) && isEntry(e) && typeof e.pausedUntil === 'string' && Date.parse(e.pausedUntil) > nowMs)
    .map(([f]) => f);
}

export interface AiEmptyUpdate {
  set: Record<string, AiEmptyEntry>;
  drop: string[];
}

/**
 * The aiEmpty changes after one import.
 *  - `planned`: the fields put to the AI as real targets (never shadow fields).
 *  - `exempt`: fields that must never be paused or counted (rules on probation / auto-repaired).
 *  - `verified`: the planned fields for which the AI returned a value that passed verification.
 *  - `notStated`: the planned fields the model answered null / absent. A field neither verified nor notStated
 *    (a value the verifier rejected) says nothing and changes nothing.
 *  - `status`: unavailable (no key, usage limit, timeout, error, bad reply) says NOTHING and changes nothing.
 * A cache hit counts only when its page is new to the streak (the same page replayed is not a new miss).
 */
export function updateAiEmpty(args: {
  state: AiEmptyState | undefined;
  planned: readonly string[];
  exempt: ReadonlySet<string>;
  verified: ReadonlySet<string>;
  notStated: ReadonlySet<string>;
  status: FallbackAiStatus | null;
  pageKey: string;
  orgKey: string;
  now: string;
}): AiEmptyUpdate {
  const out: AiEmptyUpdate = { set: {}, drop: [] };
  if (args.status !== 'answered' && args.status !== 'cached') return out;
  const nowMs = Date.parse(args.now);
  const state = args.state && typeof args.state === 'object' ? args.state : {};
  for (const field of args.planned) {
    if (args.exempt.has(field) || !PAUSABLE.has(field)) continue;
    const stored = state[field];
    const had = isEntry(stored);
    if (args.verified.has(field)) {
      if (had) out.drop.push(field); // a verified value ends the streak (and any pause)
      continue;
    }
    if (!args.notStated.has(field)) continue; // rejected value: not an empty answer
    // An expired pause starts over: three more empty answers are needed to pause again.
    const expired = had && typeof stored.pausedUntil === 'string' && Date.parse(stored.pausedUntil) <= nowMs;
    const prev = had && !expired ? stored : undefined;
    if (args.status === 'cached' && prev?.pageKeys.includes(args.pageKey)) continue;
    const streak = (prev?.streak ?? 0) + 1;
    const pageKeys = prev?.pageKeys.includes(args.pageKey) || (prev?.pageKeys.length ?? 0) >= MAX_AI_EMPTY_PAGE_KEYS
      ? (prev?.pageKeys ?? [])
      : [...(prev?.pageKeys ?? []), args.pageKey];
    const prevOrgs = prev?.orgKeys ?? [];
    const orgKeys = prevOrgs.includes(args.orgKey) || prevOrgs.length >= MAX_AI_EMPTY_ORG_KEYS ? prevOrgs : [...prevOrgs, args.orgKey];
    const pause = streak >= AI_EMPTY_PAUSE_AFTER && new Set(pageKeys).size >= AI_EMPTY_MIN_PAGES && new Set(orgKeys).size >= AI_EMPTY_MIN_ORGS;
    out.set[field] = {
      streak,
      pageKeys,
      orgKeys,
      lastAt: args.now,
      ...(pause ? { pausedUntil: new Date(nowMs + AI_EMPTY_PAUSE_DAYS * MS_PER_DAY).toISOString() } : {}),
    };
  }
  return out;
}
