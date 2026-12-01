import type { ExtractionSpec, FieldRule, RepairCandidate, RepairedField, RepairRejection, RepairRollbackRecord } from './extraction.types';

// Bookkeeping for config.repairCandidates / repairedFields. PURE. Candidates count how often a
// rule agrees with later verified AI reads. Keys are hashes, never raw values.

// FUTURE CHANGES MUST NOT TRUST THESE COUNTS AS-IS. Know that:
//  - stored counts (confirmations / misses / keys) can be hand-edited via the admin JSON editor;
//  - the capture URL and page text are client-controlled (any agent can post anything);
//  - captureKey is host+pathname as sent: path variants (case, trailing or duplicate slashes)
//    inflate "pages" (canonicaliseCapturePath below only narrows this, it does not close it);
//  - one actor can create two orgs, so "2 agencies" is not proof of independence.
// That is why promotion re-validates the rule from scratch on the triggering capture, a promoted
// rule is shadow-verified against the AI while on PROBATION, and any one tenant needs DISTINCT
// pages (and for a permanent rejection distinct orgs) to move a rule in or out.
//
// PICKED RULES ARE NEVER REPLACED OR EDITED. A hand-picked rule (origin 'picked') keeps every one of its
// own keys byte-for-byte. When it resolves EMPTY and the AI verified a value, a candidate may be recorded
// and, after the same checks and probation, promoted ONLY as `backup` attached behind the pick
// (repairedFields.<f>.asBackup). The interpreter reads the backup only when the pick is empty; a rollback
// removes the backup and never touches the pick; a human re-pick replaces the whole rule, backup included.
// A non-empty picked value is never planned for the AI, so it never gets a candidate.

/** host + pathname, lower-cased, duplicate slashes collapsed, trailing slashes stripped. No query. */
export function canonicaliseCapturePath(rawUrl: string): string {
  const url = new URL(rawUrl);
  const path = url.pathname.toLowerCase().replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return `${url.hostname.toLowerCase()}${path}`;
}

export const MAX_CANDIDATES_PER_FIELD = 3;
export const MAX_KEYS = 10;

export interface RepairKeys {
  captureKey: string;
  orgKey: string;
}

export function ruleIdentity(rule: FieldRule): string {
  return JSON.stringify([rule.from ?? '', rule.regex ?? '', rule.group ?? 1, rule.urlSegment ?? null, rule.transform ?? '']);
}

function withKey(keys: string[], key: string): string[] {
  return keys.includes(key) || keys.length >= MAX_KEYS ? keys : [...keys, key];
}

// Evidence counts once per new capture+org pair. At the key cap a key that is not recorded
// cannot be told apart from a repeat, so it is not counted (the candidate already has plenty).
function isNewPair(captureKeys: string[], orgKeys: string[], k: RepairKeys): boolean {
  const hasCapture = captureKeys.includes(k.captureKey);
  const hasOrg = orgKeys.includes(k.orgKey);
  if (hasCapture && hasOrg) return false;
  if (!hasCapture && captureKeys.length >= MAX_KEYS) return false;
  if (!hasOrg && orgKeys.length >= MAX_KEYS) return false;
  return true;
}

export function recordConfirmation(c: RepairCandidate, k: RepairKeys, now: string): RepairCandidate {
  const fresh = isNewPair(c.captureKeys, c.orgKeys, k);
  return {
    ...c,
    confirmations: c.confirmations + (fresh ? 1 : 0),
    captureKeys: withKey(c.captureKeys, k.captureKey),
    orgKeys: withKey(c.orgKeys, k.orgKey),
    lastSeenAt: now,
  };
}

// A miss is de-duplicated exactly like a confirmation: once per capture+org pair.
export function recordMiss(c: RepairCandidate, k: RepairKeys, now: string): RepairCandidate {
  const captureKeys = c.missCaptureKeys ?? [];
  const orgKeys = c.missOrgKeys ?? [];
  const fresh = isNewPair(captureKeys, orgKeys, k);
  return {
    ...c,
    misses: c.misses + (fresh ? 1 : 0),
    missCaptureKeys: withKey(captureKeys, k.captureKey),
    missOrgKeys: withKey(orgKeys, k.orgKey),
    lastSeenAt: now,
  };
}

export function newCandidate(rule: FieldRule, strategy: string, k: RepairKeys, now: string): RepairCandidate {
  // The derivation read itself agrees by construction (it was re-verified on its capture), so it counts as the first confirmation.
  return { rule, strategy, confirmations: 1, misses: 0, captureKeys: [k.captureKey], orgKeys: [k.orgKey], firstSeenAt: now, lastSeenAt: now };
}

function score(c: RepairCandidate): number {
  return c.confirmations - c.misses;
}

// Drops the worst (confirmations - misses) candidates, oldest lastSeenAt first on a tie.
export function evict(list: RepairCandidate[]): RepairCandidate[] {
  const out = [...list];
  while (out.length > MAX_CANDIDATES_PER_FIELD) {
    let worst = 0;
    for (let i = 1; i < out.length; i++) {
      if (score(out[i]) < score(out[worst]) || (score(out[i]) === score(out[worst]) && out[i].lastSeenAt < out[worst].lastSeenAt)) worst = i;
    }
    out.splice(worst, 1);
  }
  return out;
}

/** A candidate with real evidence (>= 2 confirmations from >= 2 pages) that spam must not push out. */
export function isEstablished(c: RepairCandidate): boolean {
  return c.confirmations >= 2 && new Set(c.captureKeys).size >= 2;
}

// Adds a newcomer. When full, the victim is the worst evictable candidate; an established
// candidate is never evicted by a newcomer with FEWER confirmations (so the newcomer is dropped).
export function addCandidate(list: RepairCandidate[], candidate: RepairCandidate): RepairCandidate[] {
  if (list.length < MAX_CANDIDATES_PER_FIELD) return [...list, candidate];
  const pool = [...list, candidate];
  const evictable = pool.filter((c) => c === candidate || !(isEstablished(c) && c.confirmations > candidate.confirmations));
  let victim = evictable[0];
  for (const c of evictable) {
    if (score(c) < score(victim) || (score(c) === score(victim) && c.lastSeenAt < victim.lastSeenAt)) victim = c;
  }
  return pool.filter((c) => c !== victim);
}

// ─── Auto-promotion policy ───────────────────────────────────────────────────
// TUNABLE BY THE PRODUCT OWNER. A candidate goes live automatically when it has at least this
// many confirmations from at least this many distinct (canonical) pages and agencies, and
// too few misses (see missesBlockPromotion). PROMOTE_MIN_AGENCIES = 1 is DELIBERATE: "any
// agency" may trigger a promotion alone, so the safeguards are (1) the pages minimum
// (re-importing the same canonical page never adds a page), (2) fresh system validation on the
// triggering import, (3) PROBATION: a new rule is shadow-verified against the AI on later
// imports and only graduates after PROBATION_MIN_AGREEMENTS agreements on PROBATION_MIN_PAGES
// distinct pages (or is rolled back after PROBATION_MAX_SHADOW_RUNS runs without graduating),
// and (4) automatic rollback after ROLLBACK_AFTER_FAILURES failures from at least
// ROLLBACK_MIN_PAGES distinct pages. Everything reads the constants or takes
// PromotionThresholds, so changing one is a one-line edit.
export const PROMOTE_MIN_CONFIRMATIONS = 3;
export const PROMOTE_MIN_PAGES = 2;
export const PROMOTE_MIN_AGENCIES = 1;
// Failures of a promoted rule (each from a different canonical page) before it is rolled back.
export const ROLLBACK_AFTER_FAILURES = 2;
export const ROLLBACK_MIN_PAGES = 2;
// A rolled-back rule is only REJECTED for good (hash kept) when its failures came from at least
// this many distinct orgs (and pages), or when it is rolled back a second time.
export const REJECT_MIN_ORGS = 2;
export const REJECTION_EXPIRY_DAYS = 90;
export const MAX_REJECTIONS_PER_FIELD = 5;
// After this many rollbacks of the same rule within the expiry window (any orgs, unproven
// probations included) the rule is not re-promoted until the window passes. A pause, not a rejection.
export const MAX_ROLLBACKS_PER_RULE = 3;
// Probation of a freshly promoted rule (shadow verification against the AI).
export const PROBATION_MIN_AGREEMENTS = 3;
export const PROBATION_MIN_PAGES = 2;
export const PROBATION_MAX_SHADOW_RUNS = 15;

export interface PromotionThresholds {
  minConfirmations: number;
  minPages: number;
  minAgencies: number;
}
export const DEFAULT_PROMOTION_THRESHOLDS: PromotionThresholds = {
  minConfirmations: PROMOTE_MIN_CONFIRMATIONS,
  minPages: PROMOTE_MIN_PAGES,
  minAgencies: PROMOTE_MIN_AGENCIES,
};

export type PromotionBlock =
  | 'not_planned'
  | 'no_verified_value'
  | 'live_rule_picked'
  | 'previously_rejected'
  | 'few_confirmations'
  | 'few_pages'
  | 'few_agencies'
  | 'has_misses'
  | 'rollback_limit';

/**
 * Misses block promotion when they match or outweigh the confirmations, or (while a candidate
 * is still thin, < 3 confirmations) as soon as there are 2. One stray miss never blocks a
 * well-confirmed candidate. Misses are counted once per capture+org pair (recordMiss).
 */
export function missesBlockPromotion(c: Pick<RepairCandidate, 'confirmations' | 'misses'>): boolean {
  return c.misses >= c.confirmations || (c.confirmations < 3 && c.misses >= 2);
}

/**
 * Why a candidate may NOT be promoted on this import, or null when it may (system validation
 * is a separate, later step). Reads only counts, never trusts them as proof on their own.
 */
export function promotionBlock(
  candidate: RepairCandidate,
  ctx: { plannedThisImport: boolean; aiValueKept: boolean; liveRule: FieldRule | undefined; rejected: boolean; rollbackLimited?: boolean },
  thresholds: PromotionThresholds = DEFAULT_PROMOTION_THRESHOLDS,
): PromotionBlock | null {
  if (!ctx.plannedThisImport) return 'not_planned';
  if (!ctx.aiValueKept) return 'no_verified_value';
  // A picked rule is never replaced. A repair may only sit BEHIND it as `backup` (the caller checks the pick
  // really was empty here); a pick that already has a backup is left alone.
  if (ctx.liveRule?.origin === 'picked' && ctx.liveRule.backup) return 'live_rule_picked';
  if (ctx.rejected) return 'previously_rejected';
  if (ctx.rollbackLimited) return 'rollback_limit';
  if (missesBlockPromotion(candidate)) return 'has_misses';
  if (candidate.confirmations < thresholds.minConfirmations) return 'few_confirmations';
  if (new Set(candidate.captureKeys).size < thresholds.minPages) return 'few_pages';
  if (new Set(candidate.orgKeys).size < thresholds.minAgencies) return 'few_agencies';
  return null;
}

// ─── Monitoring a promoted rule ──────────────────────────────────────────────
export type RepairedOutcome = 'success' | 'failure' | 'agreement' | 'neutral';

/**
 * How a GRADUATED rule did on one later import. Failure: the field had to go to the AI
 * fallback (the rule came back empty or invalid). Success: it produced a value, was not
 * planned, and validation holds no error on it. Anything else says nothing either way.
 */
export function classifyRepairedField(args: { planned: boolean; value: unknown; errorOnField: boolean }): RepairedOutcome {
  if (args.planned) return 'failure';
  const empty = args.value === '' || args.value === 0 || args.value == null;
  if (!empty && !args.errorOnField) return 'success';
  return 'neutral';
}

/**
 * How a rule ON PROBATION did: only the AI's verified opinion counts. A planned field is a
 * failure; a verified AI value equal to the rule's is an agreement, a different one a failure
 * (disagreement); no verifiable AI value is no evidence. "Produced a value" is never a success.
 */
export function classifyProbationField(args: { planned: boolean; shadowEvidence: 'agree' | 'disagree' | 'none' }): RepairedOutcome {
  if (args.planned) return 'failure';
  if (args.shadowEvidence === 'agree') return 'agreement';
  if (args.shadowEvidence === 'disagree') return 'failure';
  return 'neutral';
}

/** A repaired-field entry with every counter defaulted (asBackup stays optional: absent unless true). */
export type NormalisedRepaired = Required<Omit<RepairedField, 'asBackup'>> & { asBackup?: boolean };

/** Defaults for entries written before probation existed (they count as graduated). */
export function normaliseRepaired(entry: RepairedField): NormalisedRepaired {
  return {
    ...entry,
    failurePages: entry.failurePages ?? [],
    failureOrgs: entry.failureOrgs ?? [],
    probation: entry.probation === true,
    agreements: entry.agreements ?? 0,
    agreementPages: entry.agreementPages ?? [],
    shadowRuns: entry.shadowRuns ?? 0,
  };
}

/**
 * Applies one outcome. Failures are consecutive and only count from a canonical page not
 * already in the streak; a success or agreement resets the streak. An agreement counts once per
 * distinct page.
 */
export function applyRepairedOutcome(entry: RepairedField, outcome: RepairedOutcome, keys: RepairKeys): NormalisedRepaired {
  const e = normaliseRepaired(entry);
  if (outcome === 'success') return { ...e, successes: e.successes + 1, failures: 0, failurePages: [], failureOrgs: [] };
  if (outcome === 'agreement') {
    const fresh = !e.agreementPages.includes(keys.captureKey);
    return {
      ...e,
      agreements: e.agreements + (fresh ? 1 : 0),
      agreementPages: withKey(e.agreementPages, keys.captureKey),
      failures: 0,
      failurePages: [],
      failureOrgs: [],
    };
  }
  if (outcome === 'failure') {
    if (e.failurePages.includes(keys.captureKey)) return e; // the same page failing again says nothing new
    return {
      ...e,
      failures: e.failures + 1,
      failurePages: withKey(e.failurePages, keys.captureKey),
      failureOrgs: withKey(e.failureOrgs, keys.orgKey),
    };
  }
  return e;
}

/** An imported shadow run: the AI was actually asked about a probation field. */
export function noteShadowRun(entry: NormalisedRepaired): NormalisedRepaired {
  return { ...entry, shadowRuns: entry.shadowRuns + 1 };
}

/** Probation ends after enough agreements on enough distinct pages. */
export function graduate(entry: NormalisedRepaired): NormalisedRepaired {
  if (entry.probation && entry.agreements >= PROBATION_MIN_AGREEMENTS && entry.agreementPages.length >= PROBATION_MIN_PAGES) {
    return { ...entry, probation: false };
  }
  return entry;
}

export function probationUnproven(entry: NormalisedRepaired): boolean {
  return entry.probation && entry.shadowRuns >= PROBATION_MAX_SHADOW_RUNS;
}

export function shouldRollBack(entry: RepairedField, limit: number = ROLLBACK_AFTER_FAILURES, minPages: number = ROLLBACK_MIN_PAGES): boolean {
  const e = normaliseRepaired(entry);
  return e.failures >= limit && new Set(e.failurePages).size >= minPages;
}

// ─── Rejections ──────────────────────────────────────────────────────────────
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Rejections (and rollback records) older than REJECTION_EXPIRY_DAYS are ignored: nothing is permanent. */
export function activeRejections<T extends { rolledBackAt: string }>(list: readonly T[] | undefined, nowMs: number): T[] {
  return (list ?? []).filter((r) => {
    const at = Date.parse(r.rolledBackAt);
    return Number.isFinite(at) && nowMs - at <= REJECTION_EXPIRY_DAYS * MS_PER_DAY;
  });
}

/** Has this rule been rolled back MAX_ROLLBACKS_PER_RULE times inside the window? (a pause, any orgs) */
export function rollbackLimited(rollbacks: readonly RepairRollbackRecord[] | undefined, ruleHash: string, nowMs: number): boolean {
  return activeRejections(rollbacks, nowMs).filter((r) => r.ruleHash === ruleHash).length >= MAX_ROLLBACKS_PER_RULE;
}

export interface RollbackDecision {
  reject: boolean;
  rollbacks: RepairRollbackRecord[]; // updated rollback history (hashes only, max 5)
  rejections: RepairRejection[]; // updated rejection list (max 5)
}

/**
 * What a rollback leaves behind. A rule is REJECTED (never recorded/promoted again, until the
 * entry expires) only when its failures came from >= REJECT_MIN_ORGS distinct orgs AND >=
 * ROLLBACK_MIN_PAGES distinct pages, or when it is rolled back AGAIN with a failure org that was
 * not behind an earlier rollback (one org alone can flap a rule, never reject it). Every
 * rollback, including an unproven probation (flagged, and never a rejection), is recorded; the
 * record count drives the MAX_ROLLBACKS_PER_RULE pause.
 */
export function decideRollback(args: {
  reason: 'failures' | 'probation_unproven';
  entry: RepairedField;
  ruleHash: string;
  now: string;
  rollbacks: readonly RepairRollbackRecord[] | undefined;
  rejections: readonly RepairRejection[] | undefined;
}): RollbackDecision {
  const nowMs = Date.parse(args.now);
  const rollbacks = activeRejections(args.rollbacks, nowMs);
  const rejections = activeRejections(args.rejections, nowMs);
  const e = normaliseRepaired(args.entry);
  const unproven = args.reason === 'probation_unproven';
  const record: RepairRollbackRecord = {
    ruleHash: args.ruleHash,
    rolledBackAt: args.now,
    orgKeys: e.failureOrgs.slice(0, MAX_KEYS),
    ...(unproven ? { unproven: true } : {}),
  };
  const history = [...rollbacks, record].slice(-MAX_REJECTIONS_PER_FIELD);
  if (unproven) return { reject: false, rollbacks: history, rejections };
  const second = rollbacks.some((r) => r.ruleHash === args.ruleHash && !r.unproven && e.failureOrgs.some((o) => !(r.orgKeys ?? []).includes(o)));
  const distinct = new Set(e.failureOrgs).size >= REJECT_MIN_ORGS && new Set(e.failurePages).size >= ROLLBACK_MIN_PAGES;
  const reject = second || distinct;
  return {
    reject,
    rollbacks: history,
    rejections: reject ? [...rejections.filter((r) => r.ruleHash !== args.ruleHash), { ruleHash: args.ruleHash, rolledBackAt: args.now }].slice(-MAX_REJECTIONS_PER_FIELD) : rejections,
  };
}

/**
 * The spec to ARCHIVE before a promotion: the live spec with every auto-repaired field put back
 * to its previousRule (removed when there was none), so the archive never holds an unmonitored
 * ai-repaired rule that a later delete/recreate would restore as approved.
 */
export function specForArchive(spec: ExtractionSpec, repairedFields: Record<string, RepairedField> | undefined): ExtractionSpec {
  const entries = Object.entries(repairedFields ?? {});
  if (entries.length === 0) return spec;
  const fields: Record<string, FieldRule> = { ...spec.fields };
  for (const [field, entry] of entries) {
    if (entry.asBackup) {
      // The pick itself is the human's and stays; only the attached repair is taken off.
      const pick = fields[field];
      if (pick?.origin === 'picked' && pick.backup?.origin === 'ai-repaired') {
        const { backup: _repair, ...rest } = pick;
        fields[field] = rest;
      }
      continue;
    }
    if (fields[field]?.origin !== 'ai-repaired') continue; // a human changed it since: keep theirs
    if (entry.previousRule) fields[field] = entry.previousRule;
    else delete fields[field];
  }
  return { ...spec, fields };
}

/** The thresholds currently in force (exposed so tests can assert the tunables). */
export function promoteThresholdsForTest(): PromotionThresholds {
  return { ...DEFAULT_PROMOTION_THRESHOLDS };
}
