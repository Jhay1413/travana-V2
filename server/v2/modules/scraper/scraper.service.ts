import { createHmac } from 'node:crypto';
import { AppError } from '../../utils/error-handler';
import { encrypt, decrypt, deriveSubkey } from '../../utils/encryption';
import { type Scope } from '../../utils/scope';
import { scraperRepository } from './scraper.repository';
import { getAdapter } from './adapters';
import { extractionAiService, loginConfigAiService } from './extraction/extraction-ai.service';
import { runExtractionSpecDetailed } from './extraction/extraction.interpreter';
import { flightExtractionAiService } from './extraction/flight-extraction-ai.service';
import { itineraryExtractionAiService } from './extraction/itinerary-extraction-ai.service';
import { validateQuote, type Issue, type ValidationResult } from './extraction/extraction.validate';
import { planAiFallback, type FallbackField } from './extraction/fallback-plan';
import { buildFallbackSlice } from './extraction/capture-slice';
import { extractionFallbackAiService } from './extraction/extraction-fallback-ai.service';
import { verifyFallbackFields, type RawFallbackFields } from './extraction/fallback-verify';
import { blamedNames } from './extraction/fallback-blame';
import { pausedAiFields, updateAiEmpty, type AiEmptyUpdate, type FallbackAiStatus } from './extraction/ai-empty';
import { applyFallbackFields, revertFallbackFields, snapshotItinerary } from './extraction/fallback-apply';
import {
  deriveRepairCandidate,
  eligibleRepairFields,
  isRepairableField,
  matchCandidate,
  validateForPromotion,
  valuesAgree,
  type RepairCapture,
  type SpecRun,
} from './extraction/ai-repair';
import {
  addCandidate,
  activeRejections,
  applyRepairedOutcome,
  canonicaliseCapturePath,
  classifyProbationField,
  classifyRepairedField,
  decideRollback,
  graduate,
  newCandidate,
  noteShadowRun,
  normaliseRepaired,
  probationUnproven,
  promotionBlock,
  rollbackLimited,
  specForArchive,
  recordConfirmation,
  recordMiss,
  ruleIdentity,
  shouldRollBack,
  type PromotionThresholds,
  type RepairKeys,
} from './extraction/repair-candidates';
import { usageService } from '../usage/usage.service';
import {
  deriveSpecFromPicks,
  mergePickedIntoSpec,
  type DerivationProblem,
  type MergeResult,
  type PickedField,
  type PickerCaptureContext,
} from './extraction/picker-spec';
import { archiveKeyFor, isCruisePageOnHolidaySpec, pickMostSpecificMatch } from './scraper-matching';
import { applySpecDefaults } from './extraction/spec-defaults';
import { easyjetService } from '../easyjet/easyjet.service';
import type {
  ResolvedScraper,
  ScraperAdapterType,
  ScraperConfig,
  ScraperCredentials,
} from './scraper-engine.types';
import type { ExtractionSpec, FieldRule, RepairCandidate, RepairedField, RepairRejection, RepairRollbackRecord } from './extraction/extraction.types';
import type { ScrapedQuoteJson } from '../easyjet/easyjet.types';
import type { SupplierScraper } from '@shared/schema';

// What we return to clients: never the raw credentials, only whether each is set.
export interface SupplierScraperView {
  id: string;
  supplierKey: string;
  supplierName: string;
  adapterType: string;
  isActive: boolean;
  tourOperatorId: string | null;
  config: ScraperConfig;
  credentials: { hasUsername: boolean; hasPassword: boolean; hasApiKey: boolean; hasAbtaNumber: boolean };
  // True when a stored credentials blob exists but cannot be decrypted with the
  // current EMAIL_ENCRYPTION_KEY. Reported, never fatal.
  credentialsUnreadable: boolean;
  createdAt: Date;
  updatedAt: Date | null;
}

export interface UpsertSupplierScraperInput {
  supplierKey: string;
  supplierName?: string;
  adapterType?: ScraperAdapterType;
  tourOperatorId?: string | null;
  isActive?: boolean;
  config?: Partial<ScraperConfig>;
  // Credentials are optional on update — omit a field to leave it unchanged,
  // send "" to clear it.
  credentials?: ScraperCredentials;
}

// Supplier scrapers are PLATFORM-WIDE — an extraction spec describes how to
// read a portal, which is identical for every agency — so nothing below is
// scoped by organisation.

// What the user's browser captured from a rendered deal page.
/**
 * The only caller facts the capture-import path reads: which agency to meter AI use against. `orgId: null` is a caller
 * with no agency (a Deal finder): nothing is metered and no agency limit is checked. A full Scope fits this shape.
 */
export interface ScraperCallContext {
  orgId: string | null;
  userId?: string | null;
}

export interface ImportPageInput {
  url: string;
  title?: string;
  text: string;
  images?: string[];
  // Index-aligned with `images` — where each sits in the page, for
  // spec.imageContainerIncludes. Absent on pre-v9 captures.
  imageContexts?: string[];
  // Ordered h1/h2 text — where the deal's headline is addressable. Absent on
  // captures from a pre-v7 bookmarklet.
  headings?: string[];
  flightsText?: string;
  apiJson?: unknown;
  // The full DOM text INCLUDING collapsed/hidden nodes and open shadow
  // roots. `text` (innerText) excludes collapsed content — a Royal Caribbean
  // checkout captured with its "View Ports" drawer closed had the whole
  // day-by-day itinerary missing from `text` even though it was in the DOM.
  // Absent on pre-deepText captures.
  deepText?: string;
  // Present when this capture came from the bookmarklet's FIELD PICKER mode
  // rather than "Instant capture". THIS is the fix for the bug where pasting
  // a picker payload into the normal "Capture from supplier page" dialog
  // silently discarded the picks: parseCapture on the client used to rebuild
  // the payload from a whitelist that omitted `picked` entirely, so an agent
  // who'd just told the picker where the price lived got an ordinary import,
  // a success toast, and no rule ever written — `origin: 'picked'` appeared
  // on zero rules across every stored spec despite the picker having been
  // used. See importFromPage below: when present and non-empty, the picks are
  // applied to the supplier's spec BEFORE extraction runs, via the exact same
  // path savePicks uses (applyPickedFields).
  pickerVersion?: number;
  packageType?: ExtractionSpec['packageType'];
  picked?: PickedField[];
  supplierKey?: string;
  adults?: number;
  children?: number;
  infants?: number;
}

// Outcome of applying picks during an import (importFromPage) or a standalone
// picking session (savePicks) — same shape either way, since both go through
// applyPickedFields below.
export interface AppliedPicksResult {
  applied: MergeResult['applied'];
  problems: DerivationProblem[];
  preserved: string[];
}

// What the field-picker bookmarklet posts (EXTRACTION_AUDIT.md §4 Phase 3/picker).
// Same capture shape as ImportPageInput's core fields, plus the picks
// themselves — `pickerVersion` is accepted for forward-compat logging but
// isn't otherwise interpreted, and `packageType` is the type the agent
// declared BEFORE picking (see PickerCaptureContext in picker-spec.ts), which
// rides straight onto the derived spec as authoritative.
export interface SavePicksInput {
  url: string;
  title?: string;
  text: string;
  headings?: string[];
  apiJson?: unknown;
  deepText?: string;
  flightsText?: string;
  pickerVersion?: number;
  packageType?: ExtractionSpec['packageType'];
  picked: PickedField[];
  supplierKey?: string;
}

export interface SavePicksResult {
  supplierKey: string;
  applied: MergeResult['applied'];
  problems: DerivationProblem[];
  preserved: string[];
  // Always false (see scraperService.savePicks) — a picked field is verified
  // against the live capture by deriveSpecFromPicks (a human clicked the
  // actual element on the real page), which is treated as at least as
  // trustworthy as a platform admin's own sign-off, so picked output is
  // immediately usable and never flagged for a review step.
  specNeedsReview: boolean;
}

// Is this supplier behind a login? The manual page-import path is for suppliers
// where driving a headless browser means storing credentials and fighting bot
// protection. A supplier deliberately configured for unattended scraping should
// keep using the automated /scrape path rather than being captured by hand.
function requiresLogin(resolved: ResolvedScraper): boolean {
  const type = resolved.config.auth?.type;
  if (type && type !== 'none') return true;
  const c = resolved.credentials;
  return !!(c.username || c.password || c.apiKey || c.abtaNumber);
}

// Suppliers born from a capture have no credentials and no automated config, so
// the credentialed-only rule can't apply to them — capture is the ONLY way they
// work until someone configures a login.
function isCaptureOnly(resolved: ResolvedScraper): boolean {
  return resolved.config.captureOnly === true;
}

// Turns a deal URL into a supplier identity: key/name from the registrable
// domain's main label, and a deepLink host pattern that also matches the
// portal's subdomains.
//   https://www.easyjet.com/…            → easyjet      | easyjet.com
//   https://trade.jet2holidays.com/…     → jet2holidays | jet2holidays.com
//   https://www.hoseasons.co.uk/agents   → hoseasons    | hoseasons.co.uk
export function supplierIdentityFromUrl(url: string): { key: string; name: string; hostIncludes: string } {
  const host = new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  const labels = host.split('.');
  // Compound public suffixes (co.uk, com.au, …) take two labels, everything else one.
  const suffixLen = labels.length > 2 && /^(co|com|org|net|gov|ac)$/.test(labels[labels.length - 2]) ? 2 : 1;
  const nameLabels = labels.slice(0, Math.max(1, labels.length - suffixLen));
  const rawKey = nameLabels[nameLabels.length - 1] || host;
  const key = rawKey.replace(/[^a-z0-9-]/g, '') || 'supplier';
  return {
    key,
    name: key.charAt(0).toUpperCase() + key.slice(1),
    hostIncludes: labels.slice(Math.max(0, labels.length - suffixLen - 1)).join('.'),
  };
}

// When the user pastes a login form (auth.loginFormHtml) but hasn't supplied the
// CSS selectors, derive them from the HTML via AI once, at save time — so the
// login is ready to run and the user never hand-writes selectors. No-op for
// no-login suppliers or when selectors are already present.
async function ensureLoginSelectors(config: ScraperConfig): Promise<void> {
  const auth = config.auth;
  if (!auth || auth.type === 'none') return;
  if (!auth.loginFormHtml) return;
  if (auth.usernameSelector && auth.passwordSelector) return;
  const sel = await loginConfigAiService.generateFromHtml(auth.loginFormHtml, auth.loginUrl);
  let identityHost = auth.identityHost;
  if (!identityHost && auth.loginUrl) {
    try {
      identityHost = new URL(auth.loginUrl).pathname;
    } catch {
      /* leave as-is */
    }
  }
  config.auth = {
    ...auth,
    usernameSelector: auth.usernameSelector || sel.usernameSelector,
    passwordSelector: auth.passwordSelector || sel.passwordSelector,
    submitSelector: auth.submitSelector || sel.submitSelector,
    abtaSelector: auth.abtaSelector || sel.abtaSelector,
    formSelector: auth.formSelector || sel.formSelector,
    errorSelector: auth.errorSelector || sel.errorSelector,
    uppercaseCredentials: auth.uppercaseCredentials ?? sel.uppercaseCredentials,
    identityHost,
  };
}

// Credentials that can't be decrypted are reported as ABSENT, never as a fatal
// error. They're only meaningful to the automated /scrape path; the capture
// flow doesn't use them at all — the agent is already signed in to the supplier
// in their own browser — so a stale blob (a rotated EMAIL_ENCRYPTION_KEY, a
// config copied between environments) must not stop an import that never needed
// them. The path that DOES need credentials fails at login with a message about
// the credentials, which is where the problem is actionable.
function decryptCredentials(row: SupplierScraper): { credentials: ScraperCredentials; unreadable: boolean } {
  if (!row.encrypted_credentials) return { credentials: {}, unreadable: false };
  try {
    return { credentials: JSON.parse(decrypt(row.encrypted_credentials)) as ScraperCredentials, unreadable: false };
  } catch {
    console.warn(
      `[scraper] credentials for "${row.supplier_key}" could not be decrypted (rotated EMAIL_ENCRYPTION_KEY, or a config copied between environments) — treating them as unset`,
    );
    return { credentials: {}, unreadable: true };
  }
}

function toView(row: SupplierScraper): SupplierScraperView {
  const { credentials: creds, unreadable } = decryptCredentials(row);
  return {
    id: row.id,
    supplierKey: row.supplier_key,
    supplierName: row.supplier_name,
    adapterType: row.adapter_type,
    isActive: row.is_active,
    tourOperatorId: row.tour_operator_id,
    config: (row.config as ScraperConfig) ?? ({} as ScraperConfig),
    credentials: {
      hasUsername: !!creds.username,
      hasPassword: !!creds.password,
      hasApiKey: !!creds.apiKey,
      hasAbtaNumber: !!creds.abtaNumber,
    },
    credentialsUnreadable: unreadable,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Shared by importFromPage and savePicks: turns click-verified field picks
// into a merged extraction spec, with the SAME pre-merge archive either path
// needs. Factored out specifically so the two entry points cannot drift —
// the whole reason importFromPage needed this fix in the first place is that
// a second, independent path (parseCapture's client-side whitelist) silently
// dropped `picked` while this one worked fine; duplicating the merge/archive
// logic instead of sharing it would just create a new place for the same
// class of bug to happen again.
//
// A verified pick is always merged in, even over a rule on a spec a platform
// admin already approved: deriveSpecFromPicks re-checks every candidate rule
// against THIS capture before it's trusted, so a human clicking the actual
// field on the real page outranks an AI-generated rule someone signed off on
// without it ever being checked against the page it now needs to match.
// (This used to be gated — only a platform admin could overwrite an existing
// rule on an approved spec, and anyone else's pick was silently rejected into
// `problems` instead — which is itself a likely cause of "I picked it but it
// still doesn't scrape.")
//
// Deliberately does NOT call `resolved.persistConfig` — the two callers
// persist at different points (savePicks persists the merged spec directly;
// importFromPage needs the merged spec in hand before it can pass it to
// runExtractionSpec, then persists it itself) so persistence stays their call.
async function applyPickedFields(
  resolved: ResolvedScraper,
  picked: PickedField[],
  ctx: Omit<PickerCaptureContext, 'headings'> & { headings?: string[] },
): Promise<{ spec: ExtractionSpec; result: AppliedPicksResult }> {
  const existingSpec = resolved.config.extraction;
  const deepLink = resolved.config.deepLink;

  // Every candidate rule is re-verified against THIS capture inside
  // deriveSpecFromPicks — an unverifiable pick becomes a DerivationProblem,
  // never a guessed rule (see picker-spec.ts's module comment).
  const { spec: pickedSpec, derived, problems: derivationProblems } = deriveSpecFromPicks(picked, ctx);
  const problems: DerivationProblem[] = [...derivationProblems];

  const hostIncludes = archiveKeyFor(deepLink);

  // Archive the PRE-merge spec before writing, reusing the same archiveSpec
  // path approveSpec/remove use, so a bad picking session is recoverable —
  // the archive keeps whatever `approved` status it already had.
  if (existingSpec && hostIncludes) {
    const archived = await scraperRepository.findArchivedSpec(hostIncludes);
    await scraperRepository.archiveSpec({
      hostIncludes,
      supplierKey: resolved.supplierKey,
      extraction: existingSpec,
      approved: archived?.approved === true,
    });
  }

  const { spec: mergedSpec, applied, preserved } = mergePickedIntoSpec(existingSpec, pickedSpec, derived);

  // Silent-discard guard (EXTRACTION_AUDIT.md — "one paste should do both
  // things", and the bug this whole fix exists for): picks were POSTED, but
  // nothing was applied and nothing was reported as a problem either. That
  // combination must never look like an empty, quiet success — surface it so
  // a future regression in deriveSpecFromPicks is visible instead of
  // indistinguishable from "nothing to do".
  if (picked.length > 0 && applied.length === 0 && problems.length === 0) {
    problems.push({
      field: '(all picked fields)',
      reason: 'none of the picked fields could be verified against this capture — nothing was applied. This should not happen; treat it as a bug.',
    });
  }

  return { spec: mergedSpec, result: { applied, problems, preserved } };
}

// ─── AI field fallback ───────────────────────────────────────────────────────
// validate -> plan -> usage check -> slice -> ONE AI read (+ itinerary read in
// parallel) -> verify against the slice -> fill ONLY the planned fields ->
// re-validate -> take back any AI value named by an issue that was NOT there
// before -> re-validate. Never throws and never blocks the import; if anything
// throws after values were written, the quote is restored to its regex result.

function issueKey(i: Issue): string {
  return `${i.code}|${i.field ?? ''}`;
}

function restoreQuote(quote: ScrapedQuoteJson, snapshot: ScrapedQuoteJson): void {
  const target = quote as unknown as Record<string, unknown>;
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, snapshot);
}

interface AiFallbackArgs {
  quote: ScrapedQuoteJson;
  spec: ExtractionSpec;
  input: ImportPageInput;
  title: string;
  /** Null for a caller with no agency (a Deal finder): nothing is metered and no agency usage limit is checked. */
  orgId: string | null;
  supplierName: string;
  validation: ValidationResult;
  revalidate: () => ValidationResult;
  // Fields whose rule is on probation: sent to the AI to be verified, never applied.
  shadowFields?: FallbackField[];
  // The interpreter's cruise_line came only from the tour-operator substitution.
  cruiseLineFromOperator?: boolean;
  // config.specDefaults.packageType: honoured only when neither the spec nor the capture declares one.
  packageTypeHint?: ExtractionSpec['packageType'];
  // Fields the AI has repeatedly answered empty for this supplier (config.aiEmpty): not planned.
  pausedFields?: FallbackField[];
}

// What recordRepairCandidates needs from a fallback run. Internal only: never returned to clients or logged.
interface RepairInput {
  // Fields the regex spec FAILED on (not shadow fields).
  planned: string[];
  // Verified AI values for the fields the AI still filled (post-revert), with their page evidence.
  evidence: Record<string, { value: string | number; evidence: string }>;
  // Verified AI values for SHADOW fields (rules on probation). Never applied to the quote.
  shadow: Record<string, { value: string | number; evidence: string }>;
  // The AI was actually asked and answered (or an identical earlier answer was replayed). A usage limit, a missing
  // key, a timeout or a bad reply is "no evidence", never a verdict.
  aiCalled: boolean;
  // What the fallback service really did; null when it was not consulted for fields.
  aiStatus: FallbackAiStatus | null;
  // Planned (non-shadow) fields for which the AI returned a value that passed verification.
  verified: string[];
  // Planned (non-shadow) fields the model answered null / absent ("not stated"). A rejected value is neither.
  notStated: string[];
}

export const CRUISE_ON_HOLIDAY_NOTE = 'This looks like a cruise page but no cruise supplier is set up for this site, so it was imported as a holiday.';

// A /cruise/ URL read by a spec declared package-holiday (no cruise supplier row exists for the site yet) is
// imported as a holiday. Say so, without blocking: the cruise section is missing for this reason.
function withCruiseOnHolidayWarning(active: boolean, v: ValidationResult): ValidationResult {
  if (!active) return v;
  const issue: Issue = {
    code: 'CRUISE_PAGE_ON_HOLIDAY_SPEC',
    level: 'warn',
    message: 'This looks like a cruise page but no cruise supplier is set up for this site, so it was read with a package-holiday spec.',
  };
  return { level: v.level === 'error' ? 'error' : 'warn', issues: [...v.issues, issue] };
}

async function runAiFieldFallback(args: AiFallbackArgs): Promise<{ validation: ValidationResult; aiFilled: string[]; repair?: RepairInput }> {
  const { quote, spec, input, orgId, supplierName } = args;
  const unchanged: { validation: ValidationResult; aiFilled: string[]; repair?: RepairInput } = { validation: args.validation, aiFilled: [] };
  let snapshot: ScrapedQuoteJson | null = null;
  try {
    const plan = planAiFallback(quote, args.validation, spec, input.packageType ?? args.packageTypeHint, { title: args.title, url: input.url, headings: input.headings }, args.shadowFields, args.pausedFields, args.cruiseLineFromOperator);
    const shadowSet = new Set<string>(plan.shadow ?? []);
    const planned = plan.fields.filter((f) => !shadowSet.has(f));
    // Which fields the regex spec failed on, for repair monitoring even when the AI is skipped.
    unchanged.repair = { planned, evidence: {}, shadow: {}, aiCalled: false, aiStatus: null, verified: [], notStated: [] };
    if (plan.fields.length === 0 && !plan.itinerary) return unchanged;

    // Metered: skip when the org is over its AI limit. A failing check must not
    // take the import's own safety net down, so it fails OPEN.
    // No org (a Deal finder import) = Travana pays and nothing is metered: there is no ledger to check.
    try {
      const check = orgId ? await usageService.checkAiAllowed(orgId) : { allowed: true };
      if (!check.allowed) return unchanged;
    } catch (err) {
      console.error('[scraper] AI usage check failed (continuing):', err instanceof Error ? err.name : 'error');
    }

    const startedAt = Date.now();
    const slice = buildFallbackSlice(
      { title: args.title, url: input.url, headings: input.headings, text: input.text, flightsText: input.flightsText, deepText: input.deepText, apiJson: input.apiJson },
      plan,
    );
    const report: { status?: FallbackAiStatus } = {};
    // No org = nothing is recorded against any agency (the AI services meter only when given an org id).
    const context = { supplierName, orgId: orgId ?? undefined, report };
    const [raw, days] = await Promise.all([
      plan.fields.length > 0 ? extractionFallbackAiService.extractFields(slice, plan, context) : Promise.resolve({}),
      plan.itinerary && slice.itineraryWindow
        ? itineraryExtractionAiService.extractItineraryFromSection(slice.itineraryWindow, supplierName, orgId ?? undefined)
        : Promise.resolve([]),
    ]);
    // "Asked" comes from the service's real outcome: no key / usage / timeout / bad reply is 'unavailable' (a
    // caller that does not report, e.g. a test double, is read as having answered).
    const aiStatus: FallbackAiStatus | null = plan.fields.length > 0 ? (report.status ?? 'answered') : null;
    const aiAnswered = aiStatus === 'answered' || aiStatus === 'cached';
    unchanged.repair.aiCalled = aiAnswered;
    unchanged.repair.aiStatus = aiStatus;

    const verified = verifyFallbackFields(raw, slice, new Date());
    const verifiedNames = planned.filter((f) => verified.fields[f as keyof typeof verified.fields] !== undefined);
    const notStatedNames = planned.filter((f) => (raw as RawFallbackFields)[f as FallbackField] == null);
    // Shadow values are verified exactly like planned ones but kept apart: never applied.
    const shadow: RepairInput['shadow'] = {};
    const applicable = { ...verified.fields };
    for (const name of shadowSet) {
      const value = verified.fields[name as keyof typeof verified.fields];
      const proof = (raw as RawFallbackFields)[name as FallbackField]?.evidence;
      if (value !== undefined && proof) shadow[name] = { value, evidence: proof };
      delete applicable[name as keyof typeof applicable];
    }
    snapshot = structuredClone(quote);
    const application = applyFallbackFields(quote, applicable, plan);
    if (days.length > 0) {
      snapshotItinerary(quote, application);
      if (itineraryExtractionAiService.applyVerifiedItinerary(quote, days, slice.itineraryWindow)) application.names.push('itinerary');
    }

    let validation = args.validation;
    if (application.names.length > 0) {
      validation = args.revalidate();
      const before = new Set(args.validation.issues.map(issueKey));
      const freshIssues = (v: ValidationResult): Issue[] => v.issues.filter((i) => !before.has(issueKey(i)));

      const blame = blamedNames(freshIssues(validation), application.names);
      if (blame.size > 0) {
        revertFallbackFields(quote, application, blame);
        validation = args.revalidate();
        // The issue must actually be gone. If it is still blamed on a value we kept,
        // the targeted revert was not the cause: take back every AI value.
        if (blamedNames(freshIssues(validation), application.names).size > 0) {
          revertFallbackFields(quote, application, new Set(application.names));
          validation = args.revalidate();
        }
      }
    }

    console.log(
      `[scraper] AI field fallback supplier=${supplierName} targeted=${plan.fields.length}${plan.itinerary ? '+itinerary' : ''} filled=${application.names.length} rejected=${verified.rejected.length} slice=${slice.content.length} cache=${aiStatus === 'cached' ? 'hit' : 'miss'} ms=${Date.now() - startedAt}`,
    );
    const evidence: RepairInput['evidence'] = {};
    for (const name of application.names) {
      const value = verified.fields[name as keyof typeof verified.fields];
      const proof = (raw as RawFallbackFields)[name as FallbackField]?.evidence;
      if (value !== undefined && proof) evidence[name] = { value, evidence: proof };
    }
    return { validation, aiFilled: application.names, repair: { planned, evidence, shadow, aiCalled: aiAnswered, aiStatus, verified: verifiedNames, notStated: notStatedNames } };
  } catch (err) {
    // Whatever was written before the failure is taken back: the import keeps the regex result.
    if (snapshot) restoreQuote(quote, snapshot);
    console.error('[scraper] AI field fallback failed (extraction result kept):', err instanceof Error ? err.name : 'error');
    return unchanged;
  }
}

// ─── AI repair: candidates, probation, promotion, rollback ───────────────────
// After an import, for each field the AI still filled: score the stored candidate rules
// for that field against this capture (confirm / miss), and when none confirmed derive a
// new candidate; promote one that met the thresholds and passes fresh validation; shadow-verify
// promoted rules on probation; roll back rules that fail. It never changes the import result.
// Hashes only: no raw org id / URL / page content is stored or logged.
const REPAIR_KEY_PURPOSE = 'scraper-repair-candidate-keys';

function repairHash(key: Buffer, label: string, value: string): string {
  return createHmac('sha256', key).update(`${label}:${value}`).digest('hex').slice(0, 16);
}

interface RepairMaintenanceArgs {
  supplierId: string;
  supplierKey: string;
  hostIncludes: string;
  spec: ExtractionSpec;
  repair: RepairInput;
  aiFilled: string[];
  capture: RepairCapture;
  orgId: string | null;
  config: ScraperConfig;
  // Values the regex spec produced BEFORE the AI fallback, for the monitored (auto-repaired) fields.
  preFallback: Record<string, unknown>;
  firstIssues: Issue[];
  // Fields that were sent to the AI as shadow fields on this import.
  shadowFields: string[];
  // Picked fields whose attached auto-repair backup produced the value on this import.
  backupFields: string[];
  // Full run of a spec over this capture (interpreter + validateQuote); used only by fresh promotion validation.
  run: (spec: ExtractionSpec) => SpecRun;
  thresholds?: PromotionThresholds;
}

// Fields with at least one stored repair candidate: they are never paused (they still need to be read).
function pendingCandidateFields(config: ScraperConfig): string[] {
  const stored = config.repairCandidates;
  if (!stored || typeof stored !== 'object') return [];
  return Object.entries(stored).filter(([, list]) => Array.isArray(list) && list.length > 0).map(([f]) => f);
}

function isRepairedEntry(v: unknown): v is RepairedField {
  const e = v as Partial<RepairedField> | null;
  return !!e && typeof e === 'object' && typeof e.failures === 'number' && typeof e.successes === 'number' && typeof e.promotedAt === 'string';
}

// Everything the repair feature does after an import, in one isolated try/catch:
//  1. monitor auto-promoted rules (probation shadow checks, success / failure counters, rollback);
//  2. record candidates for fields the AI still filled;
//  3. promote a candidate that met the thresholds AND passes FRESH system validation on this capture.
// Counters and candidates are written in ONE repository call; a promotion or rollback is one
// further guarded UPDATE (rare). Promotion affects only FUTURE imports. Logs carry fixed reason
// codes, never page content.
async function maintainRepairState(args: RepairMaintenanceArgs): Promise<void> {
  try {
    const { spec, repair, config } = args;
    const repairedFields = config.repairedFields && typeof config.repairedFields === 'object' ? config.repairedFields : {};
    const rejectedByField = config.repairRejected && typeof config.repairRejected === 'object' ? config.repairRejected : {};
    const rollbacksByField = config.repairRollbacks && typeof config.repairRollbacks === 'object' ? config.repairRollbacks : {};
    const key = deriveSubkey(REPAIR_KEY_PURPOSE);
    const keys: RepairKeys = {
      captureKey: repairHash(key, 'capture', canonicaliseCapturePath(args.capture.url)),
      // Callers with no agency (Deal finders) count together as one "agency" for the distinct-agency rules.
      orgKey: repairHash(key, 'org', args.orgId ?? 'no-org'),
    };
    const ruleHash = (rule: FieldRule): string => repairHash(key, 'rule', ruleIdentity(rule));
    const now = new Date().toISOString();
    const nowMs = Date.parse(now);

    // AI-empty streaks: only an import where the AI really answered says anything about a field. Fields with an
    // auto-repair entry (probation or graduated) are exempt: they are monitored by the repair bookkeeping instead.
    const aiEmpty: AiEmptyUpdate = updateAiEmpty({
      state: config.aiEmpty,
      planned: repair.planned,
      // Auto-repaired fields and fields with pending repair candidates keep being asked: they must gather evidence.
      exempt: new Set([...Object.keys(repairedFields), ...pendingCandidateFields(config)]),
      verified: new Set(repair.verified),
      notStated: new Set(repair.notStated),
      orgKey: keys.orgKey,
      status: repair.aiStatus,
      pageKey: keys.captureKey,
      now,
    });
    const aiEmptyChanged = Object.keys(aiEmpty.set).length > 0 || aiEmpty.drop.length > 0;
    const hasWork = args.aiFilled.length > 0 || Object.keys(repairedFields).length > 0 || aiEmptyChanged;
    if (!hasWork) return;
    const rejectedHashes = (field: string): Set<string> => new Set(activeRejections(rejectedByField[field], nowMs).map((r) => r.ruleHash));

    // 1. Monitor auto-repaired fields.
    const counters: Record<string, RepairedField> = {};
    const drop: string[] = [];
    const rollbacks: {
      field: string;
      liveRule: FieldRule;
      previousRule: FieldRule | null;
      asBackup?: boolean;
      rejections?: RepairRejection[];
      rollbacks?: RepairRollbackRecord[];
    }[] = [];
    const rolledBack = new Set<string>();
    for (const [field, raw] of Object.entries(repairedFields)) {
      const live = spec.fields?.[field];
      // A human edited / picked / regenerated the field (or the entry is junk): forget it, never touch extraction.
      // A backup entry lives on a PICKED rule: it stays valid only while the pick still carries our backup (a
      // re-pick replaces the whole rule, so the backup and this entry are both gone).
      const asBackup = isRepairedEntry(raw) && raw.asBackup === true;
      const stillOurs = asBackup ? live?.origin === 'picked' && live.backup?.origin === 'ai-repaired' : live?.origin === 'ai-repaired';
      if (!isRepairableField(field) || !live || !stillOurs || !isRepairedEntry(raw)) {
        drop.push(field);
        continue;
      }
      const before = normaliseRepaired(raw);
      const planned = repair.planned.includes(field);
      let after = before;
      if (before.probation) {
        // Shadow verification: only the AI's verified opinion counts, never "produced a value".
        const asked = repair.aiCalled && args.shadowFields.includes(field);
        const proof = repair.shadow[field];
        let evidence: 'agree' | 'disagree' | 'none' = !proof ? 'none' : valuesAgree(field, args.preFallback[field], proof.value) ? 'agree' : 'disagree';
        // A backup behind a pick that filled a field the AI, asked and answering, cannot verify is a failure: on a page
        // where the pick is correctly empty (a room not chosen yet) nothing else would ever catch it. AI unavailable is not asked.
        if (before.asBackup && asked && !proof && args.backupFields.includes(field)) evidence = 'disagree';
        after = applyRepairedOutcome(before, classifyProbationField({ planned, shadowEvidence: evidence }), keys);
        if (asked) after = noteShadowRun(after);
        after = graduate(after);
      } else {
        let outcome = classifyRepairedField({
          planned,
          value: args.preFallback[field],
          errorOnField: args.firstIssues.some((i) => i.field === field && i.level === 'error'),
        });
        // A backup only earns a success when it is what produced the value (the pick matching again says nothing about it).
        if (asBackup && outcome === 'success' && !args.backupFields.includes(field)) outcome = 'neutral';
        after = applyRepairedOutcome(before, outcome, keys);
      }

      const previous = (raw.previousRule ?? null) as FieldRule | null;
      const reason: 'failures' | 'probation_unproven' | null = shouldRollBack(after) ? 'failures' : probationUnproven(after) ? 'probation_unproven' : null;
      if (reason) {
        const decision = decideRollback({
          reason,
          entry: after,
          ruleHash: ruleHash(asBackup && live.backup ? live.backup : live),
          now,
          rollbacks: rollbacksByField[field],
          rejections: rejectedByField[field],
        });
        rollbacks.push({
          field,
          liveRule: live,
          previousRule: previous,
          ...(asBackup ? { asBackup: true } : {}),
          ...(decision.reject ? { rejections: decision.rejections } : {}),
          rollbacks: decision.rollbacks, // every rollback is recorded (an unproven one flagged): it feeds the rollback_limit pause
        });
        rolledBack.add(field);
        console.log('[scraper] repair rollback decided supplier=' + args.supplierKey + ' field=' + field + ' reason=' + reason + (decision.reject ? ' rejected' : ''));
      } else if (JSON.stringify(after) !== JSON.stringify(before)) {
        counters[field] = after;
      }
    }

    // 2. Candidates for fields the AI still filled (never a field that is auto-repaired or just rolled back).
    const fields = eligibleRepairFields(args.aiFilled, repair.planned, spec).filter((f) => !(f in repairedFields) && !rolledBack.has(f));
    const entries: Record<string, RepairCandidate[]> = {};
    const lists: Record<string, RepairCandidate[]> = {};
    for (const field of fields) {
      const proof = repair.evidence[field];
      if (!proof) continue;
      const rejected = rejectedHashes(field);
      const stored = config.repairCandidates?.[field];
      const original: RepairCandidate[] = Array.isArray(stored) ? stored : [];
      let list = original.filter((c) => !rejected.has(ruleHash(c.rule)));
      let touched = list.length !== original.length;
      let confirmed = false;
      let inconclusive = false;
      list = list.map((candidate) => {
        const outcome = matchCandidate(candidate.rule, field, args.capture, proof.value);
        if (outcome === 'confirm') {
          confirmed = true;
          touched = true;
          return recordConfirmation(candidate, keys, now);
        }
        if (outcome === 'miss') {
          touched = true;
          return recordMiss(candidate, keys, now);
        }
        // Not provable on this page (the interpreter yields the value without any rule):
        // neither a confirmation nor a miss, and no new candidate for this field.
        inconclusive = true;
        return candidate;
      });
      if (!confirmed && !inconclusive) {
        const derived = deriveRepairCandidate({ field, evidence: proof.evidence, aiValue: proof.value, capture: args.capture });
        if (derived && !rejected.has(ruleHash(derived.rule)) && !list.some((c) => ruleIdentity(c.rule) === ruleIdentity(derived.rule))) {
          const next = addCandidate(list, newCandidate(derived.rule, derived.strategy, keys, now));
          touched = touched || next.length !== list.length || next.some((c, i) => c !== list[i]);
          list = next;
        }
      }
      lists[field] = list;
      if (touched) entries[field] = list;
    }

    // 3. Promotion: thresholds on the (updated) counts, then fresh validation on this capture.
    const promotions: { field: string; rule: FieldRule; previousRule: FieldRule | null; asBackup: boolean }[] = [];
    for (const field of Object.keys(lists)) {
      const proof = repair.evidence[field];
      const live = spec.fields?.[field];
      const rejected = rejectedHashes(field);
      for (const candidate of lists[field]) {
        const block = promotionBlock(
          candidate,
          {
            plannedThisImport: repair.planned.includes(field),
            aiValueKept: !!proof,
            liveRule: live,
            rejected: rejected.has(ruleHash(candidate.rule)),
            rollbackLimited: rollbackLimited(rollbacksByField[field], ruleHash(candidate.rule), nowMs),
          },
          args.thresholds,
        );
        if (block) continue;
        // A hand-picked rule is never replaced: the repair is attached BEHIND it as a backup instead.
        const asBackup = live?.origin === 'picked';
        const verdict = validateForPromotion({ field, storedRule: candidate.rule, spec, capture: args.capture, aiValue: proof.value, run: args.run, asBackup });
        if (!verdict.ok) {
          console.log('[scraper] repair promotion refused supplier=' + args.supplierKey + ' field=' + field + ' reason=' + verdict.reason);
          continue;
        }
        promotions.push({ field, rule: verdict.rule, previousRule: asBackup ? null : (live ?? null), asBackup });
        delete entries[field]; // promotion removes the candidate list itself
        break;
      }
    }

    // ONE batched write for candidates, counters and AI-empty streaks.
    if (Object.keys(entries).length > 0 || Object.keys(counters).length > 0 || drop.length > 0 || aiEmptyChanged) {
      await scraperRepository.upsertRepairCandidates(args.supplierId, entries, { set: counters, drop }, ...(aiEmptyChanged ? [aiEmpty] : []));
    }
    if (rollbacks.length === 0 && promotions.length === 0) return;

    // Archive the PRE-PROMOTION spec only (keeps the archive's approved flag, as a picking session does).
    // A rollback deliberately does NOT archive: the archive already holds the pre-promotion spec,
    // and archiving the bad ai-repaired spec would let a later delete/recreate restore it as approved.
    if (promotions.length > 0 && args.hostIncludes) {
      const archived = await scraperRepository.findArchivedSpec(args.hostIncludes);
      await scraperRepository.archiveSpec({
        hostIncludes: args.hostIncludes,
        supplierKey: args.supplierKey,
        // Never archive another field's live ai-repaired rule as if it were approved.
        extraction: specForArchive(spec, repairedFields),
        approved: archived?.approved === true,
      });
    }
    for (const r of rollbacks) {
      const done = await scraperRepository.rollbackRepairedRule(args.supplierId, {
        field: r.field,
        liveRule: r.liveRule,
        previousRule: r.previousRule,
        ...(r.asBackup ? { asBackup: true } : {}),
        ...(r.rejections ? { rejections: r.rejections } : {}),
        ...(r.rollbacks ? { rollbacks: r.rollbacks } : {}),
      });
      console.log('[scraper] repair rollback supplier=' + args.supplierKey + ' field=' + r.field + (done ? '' : ' (lost race, no change)'));
    }
    for (const promo of promotions) {
      const done = await scraperRepository.promoteRepairedRule(args.supplierId, {
        field: promo.field,
        rule: promo.rule,
        previousRule: promo.previousRule,
        promotedAt: now,
        ...(promo.asBackup ? { asBackup: true, livePick: spec.fields?.[promo.field] } : {}),
      });
      console.log('[scraper] repair promoted supplier=' + args.supplierKey + ' field=' + promo.field + (done ? '' : ' (lost race, no change)'));
    }
  } catch (err) {
    console.error('[scraper] repair candidate recording failed (import unaffected):', err instanceof Error ? err.name : 'error');
  }
}

/**
 * Monthly usage: one "scrape" event per deal handed to an agency. The type is the supplier's name, else the URL's
 * host. Nothing without an agency (the deal finder). Never throws: the agent already has the deal.
 */
async function recordScrapeUsage(
  scope: ScraperCallContext & { branchId?: string | null },
  userId: string | null,
  url: string,
  supplierName?: string,
): Promise<void> {
  if (!scope.orgId) return;
  try {
    const type = (supplierName?.trim() || new URL(url).hostname).toLowerCase().slice(0, 40);
    await usageService.recordUsage({
      orgId: scope.orgId,
      metric: 'scrape',
      type,
      source: userId ? 'manual' : 'auto',
      userId,
      branchId: scope.branchId ?? null,
    });
  } catch (err) {
    console.error('[scraper] could not record usage:', err instanceof Error ? err.message : err);
  }
}

export const scraperService = {
  async list(scope: Scope): Promise<SupplierScraperView[]> {
    const rows = await scraperRepository.findAll();
    return rows.map(toView);
  },

  /** Active suppliers for a picker: key and name only (no config, credentials or tenant data). */
  async listActiveOptions(): Promise<{ supplierKey: string; supplierName: string }[]> {
    const rows = await scraperRepository.findAllActive();
    return rows.map((row) => ({ supplierKey: row.supplier_key, supplierName: row.supplier_name }));
  },

  async getById(id: string, scope: Scope): Promise<SupplierScraperView> {
    const row = await scraperRepository.findById(id);
    if (!row) throw new AppError('Supplier scraper not found', 404);
    return toView(row);
  },

  async create(input: UpsertSupplierScraperInput, scope: Scope, userId?: string): Promise<SupplierScraperView> {
    const existing = await scraperRepository.findBySupplierKey(input.supplierKey);
    if (existing) throw new AppError(`A scraper for "${input.supplierKey}" already exists for this organization`, 409);

    // No supplier presets: a new scraper self-configures. It starts from whatever
    // config the caller supplies (usually empty) and the DOM adapter learns its
    // login selectors + extraction spec on the first run.
    const config: ScraperConfig = { ...((input.config as ScraperConfig | undefined) ?? ({} as ScraperConfig)) };
    // New suppliers default to the generic config-driven DOM adapter (which
    // self-learns login + extraction). easyJet's API adapter is opt-in only.
    const adapterType = input.adapterType || config.adapterType || 'dom';
    config.adapterType = adapterType;
    // Turn a pasted login form into selectors so login is ready on the first run.
    await ensureLoginSelectors(config);
    const creds = input.credentials ?? {};

    const row = await scraperRepository.create({
      supplier_key: input.supplierKey,
      supplier_name: input.supplierName || input.supplierKey,
      adapter_type: adapterType,
      tour_operator_id: input.tourOperatorId ?? null,
      is_active: input.isActive ?? true,
      config,
      encrypted_credentials: encrypt(JSON.stringify(creds)),
      created_by_user_id: userId ?? null,
    });
    return toView(row);
  },

  async update(id: string, input: UpsertSupplierScraperInput, scope: Scope): Promise<SupplierScraperView> {
    const existing = await scraperRepository.findById(id);
    if (!existing) throw new AppError('Supplier scraper not found', 404);

    // Merge credentials: only overwrite the fields actually provided, so the UI
    // can update the username without knowing the stored password.
    const patch: Record<string, unknown> = {};
    if (input.supplierName !== undefined) patch.supplier_name = input.supplierName;
    if (input.adapterType !== undefined) patch.adapter_type = input.adapterType;
    if (input.tourOperatorId !== undefined) patch.tour_operator_id = input.tourOperatorId;
    if (input.isActive !== undefined) patch.is_active = input.isActive;
    if (input.config !== undefined) {
      const merged = { ...(existing.config as ScraperConfig), ...(input.config as ScraperConfig) };
      // Merge auth deeply so a newly-pasted login form doesn't drop other auth
      // settings, then derive selectors from any new form HTML.
      if (input.config.auth || (existing.config as ScraperConfig)?.auth) {
        merged.auth = { ...((existing.config as ScraperConfig)?.auth ?? {}), ...(input.config.auth ?? {}) } as ScraperConfig['auth'];
      }
      await ensureLoginSelectors(merged);
      patch.config = merged;
    }
    if (input.credentials !== undefined) {
      const current = decryptCredentials(existing).credentials;
      const merged: ScraperCredentials = { ...current };
      for (const key of ['username', 'password', 'apiKey', 'abtaNumber'] as const) {
        if (input.credentials[key] !== undefined) merged[key] = input.credentials[key];
      }
      patch.encrypted_credentials = encrypt(JSON.stringify(merged));
    }

    const row = await scraperRepository.update(id, patch);
    if (!row) throw new AppError('Supplier scraper not found', 404);
    return toView(row);
  },

  // Marks an AI-generated extraction spec as reviewed. Specs are learned from a
  // SINGLE page and are routinely overfitted to that one deal (a literal board
  // basis, one hotel's name, one airport code), so they carry specNeedsReview
  // until a human has read them. Imports are never blocked by this — the flag
  // exists so nobody mistakes an unreviewed spec for a trusted one.
  async approveSpec(id: string, scope: Scope, approve: boolean): Promise<SupplierScraperView> {
    const existing = await scraperRepository.findById(id);
    if (!existing) throw new AppError('Supplier scraper not found', 404);

    const config = (existing.config as ScraperConfig) ?? ({} as ScraperConfig);
    if (!config.extraction) {
      throw new AppError('This supplier has no extraction spec yet — capture a deal page first.', 400);
    }

    const row = await scraperRepository.mergeConfig(id, { specNeedsReview: !approve });
    if (!row) throw new AppError('Supplier scraper not found', 404);

    // Approving is the moment the spec becomes worth protecting: archive it so
    // it survives this supplier being deleted and re-captured later.
    await scraperRepository.archiveSpec({
      hostIncludes: archiveKeyFor(config.deepLink),
      supplierKey: existing.supplier_key,
      extraction: config.extraction,
      approved: approve,
    });
    return toView(row);
  },

  async remove(id: string, scope: Scope): Promise<void> {
    const existing = await scraperRepository.findById(id);
    if (!existing) throw new AppError('Supplier scraper not found', 404);

    // Archive before deleting. A spec is AI-generated then hand-corrected, and
    // deleting the supplier used to throw that away — the next capture asked the
    // AI again and reproduced the same overfitted rules.
    const config = (existing.config as ScraperConfig) ?? ({} as ScraperConfig);
    if (config.extraction) {
      await scraperRepository.archiveSpec({
        hostIncludes: archiveKeyFor(config.deepLink),
        supplierKey: existing.supplier_key,
        extraction: config.extraction,
        approved: config.specNeedsReview !== true,
      });
    }
    await scraperRepository.remove(id);
  },

  // Builds a ResolvedScraper from a row, wiring persistConfig so an adapter can
  // save config it learns on the first run. Accumulates: a run that learns BOTH
  // login selectors and an extraction spec persists each over the latest merged
  // config (not the original), so neither clobbers the other.
  toResolved(row: SupplierScraper): ResolvedScraper {
    let latest = ((row.config as ScraperConfig) ?? {}) as ScraperConfig;
    // Restore any saved login session (decrypt; ignore if unreadable/corrupt).
    let sessionCookies: unknown[] | undefined;
    if (row.session_state) {
      try {
        const parsed = JSON.parse(decrypt(row.session_state));
        if (Array.isArray(parsed) && parsed.length > 0) sessionCookies = parsed;
      } catch {
        /* stale/undecryptable session — ignore, a fresh login will replace it */
      }
    }
    const resolved: ResolvedScraper = {
      id: row.id,
      supplierKey: row.supplier_key,
      supplierName: row.supplier_name,
      config: latest,
      credentials: decryptCredentials(row).credentials,
      sessionCookies,
      persistConfig: async (patch) => {
        // Atomic DB-side merge: the in-memory snapshot may be stale (picks saved
        // mid-scrape), so never write it back wholesale.
        const saved = await scraperRepository.mergeConfig(row.id, patch as Record<string, unknown>);
        latest = saved ? (((saved.config as ScraperConfig) ?? {}) as ScraperConfig) : { ...latest, ...patch };
        resolved.config = latest;
      },
      persistSession: async (cookies) => {
        const hasCookies = Array.isArray(cookies) && cookies.length > 0;
        await scraperRepository.update(row.id, {
          session_state: hasCookies ? encrypt(JSON.stringify(cookies)) : null,
          session_saved_at: hasCookies ? new Date() : null,
        });
      },
    };
    return resolved;
  },

  // Resolves a specific supplier the user chose from the dropdown.
  async resolveByKey(supplierKey: string, scope: ScraperCallContext): Promise<ResolvedScraper> {
    const row = await scraperRepository.findBySupplierKey(supplierKey);
    if (!row) throw new AppError(`No supplier scraper "${supplierKey}" for this organization`, 404);
    if (!row.is_active) throw new AppError(`Supplier scraper "${row.supplier_name}" is disabled`, 400);
    return this.toResolved(row);
  },

  // Finds the org's active scraper whose deep-link pattern matches the URL.
  async resolveForUrl(url: string, scope: ScraperCallContext): Promise<ResolvedScraper> {
    let host: string;
    let pathname: string;
    try {
      const parsed = new URL(url);
      host = parsed.hostname;
      pathname = parsed.pathname;
    } catch {
      throw new AppError('Invalid URL', 400);
    }

    const rows = await scraperRepository.findAllActive();
    // Several suppliers can share a host (TUI holidays / TUI cruises): the most
    // specific deepLink wins, independent of the order rows come back in.
    const match = pickMostSpecificMatch(rows, host, pathname);

    if (!match) {
      throw new AppError(
        'No active supplier scraper for this organization matches that link. Add or enable one in supplier settings.',
        404,
      );
    }

    return this.toResolved(match);
  },

  // Builds a quote from a page the USER's browser captured, instead of one this
  // server rendered. Same supplier resolution, same extraction spec, same output
  // shape as scrapeFromUrl — only the source of the DOM differs. Because the
  // capture comes from a real, already-authenticated browser, this path needs no
  // credentials, no proxy, and no bot evasion, and returns in milliseconds.
  //
  // Restricted to credentialed suppliers on purpose (see requiresLogin).
  // Finds or creates the supplier a captured page belongs to. Matching is by the
  // captured URL, so the user never picks from a list: a known portal resolves
  // to its existing config, and an unrecognised one gets a supplier created from
  // its domain, ready for the spec to be learned below.
  async resolveOrCreateForCapture(
    url: string,
    scope: ScraperCallContext,
    userId?: string,
  ): Promise<{ resolved: ResolvedScraper; created: boolean }> {
    try {
      return { resolved: await this.resolveForUrl(url, scope), created: false };
    } catch (err) {
      // Anything other than "no supplier matches this link" is a real failure
      // (disabled supplier, bad URL, DB error) and must not create a duplicate.
      if (!(err instanceof AppError) || err.statusCode !== 404) throw err;
    }

    let identity: ReturnType<typeof supplierIdentityFromUrl>;
    try {
      identity = supplierIdentityFromUrl(url);
    } catch {
      throw new AppError('The captured page has an invalid URL, so no supplier could be identified', 400);
    }

    // A supplier for this portal may already exist but be invisible to URL
    // matching because it has no deepLink (hand-made configs often don't).
    // ADOPT it — give it the deepLink it was missing — rather than creating a
    // near-duplicate that splits the same portal across two suppliers.
    const existing = await scraperRepository.findBySupplierKey(identity.key);
    if (existing && !(existing.config as ScraperConfig)?.deepLink?.hostIncludes) {
      const row = await scraperRepository.mergeConfig(existing.id, {
        deepLink: { hostIncludes: identity.hostIncludes, pathIncludes: '' },
      });
      if (row) return { resolved: this.toResolved(row), created: false };
    }

    // Otherwise the key is taken by a supplier that genuinely points elsewhere
    // (a second portal on another domain) — suffix rather than collide.
    let key = identity.key;
    for (let n = 2; await scraperRepository.findBySupplierKey(key); n++) key = `${identity.key}-${n}`;

    const row = await scraperRepository.create({
      supplier_key: key,
      supplier_name: identity.name,
      adapter_type: 'dom',
      is_active: true,
      config: {
        adapterType: 'dom',
        deepLink: { hostIncludes: identity.hostIncludes, pathIncludes: '' },
        // Created from a capture: no login is configured, and until one is this
        // supplier can only be imported by capturing pages.
        auth: { type: 'none' },
        captureOnly: true,
        // The spec below is AI-generated from a single page — flag it so it gets
        // a human read before anyone trusts it in bulk.
        specNeedsReview: true,
      } as ScraperConfig,
      encrypted_credentials: encrypt(JSON.stringify({})),
      created_by_user_id: userId ?? null,
    });

    return { resolved: this.toResolved(row), created: true };
  },

  async importFromPage(
    input: ImportPageInput,
    scope: ScraperCallContext,
    userId?: string,
  ): Promise<{
    quote: ScrapedQuoteJson;
    // Post-extraction validation (EXTRACTION_AUDIT.md §4 Phase 1) — never
    // throws and never blocks the import (agents need the deal in front of
    // them); the caller renders these issues alongside the quote.
    validation: ValidationResult;
    supplierKey: string;
    supplierName: string;
    created: boolean;
    specGenerated: boolean;
    // True when the spec used has not been approved yet — the caller warns, but
    // the import still goes through.
    specNeedsReview: boolean;
    // A previously archived spec was restored instead of asking the AI.
    specRestored: boolean;
    // Present only when `input.picked` carried at least one field picker
    // result. See applyPickedFields — picks are merged into the spec BEFORE
    // extraction runs, so `quote` above already reflects them; this reports
    // what happened to the picks themselves (same shape savePicks returns),
    // so the caller can never mistake "picks were posted" for "picks were
    // silently dropped" (the bug this whole feature exists to close).
    picks?: AppliedPicksResult;
    // Field names the AI fallback filled from the page (plus 'itinerary'). Empty
    // when nothing was AI-read; the controller only exposes it when non-empty.
    aiFilled: string[];
    // Plain sentences the controller appends to the response message (e.g. why the cruise section is missing).
    // The controller only formats them; the wording lives here.
    notes: string[];
  }> {
    // An explicit supplier still wins (re-importing into a known config), but
    // the default is to work it out from the captured URL.
    let resolved: ResolvedScraper;
    let created = false;
    if (input.supplierKey) {
      resolved = await this.resolveByKey(input.supplierKey, scope);
    } else {
      ({ resolved, created } = await this.resolveOrCreateForCapture(input.url, scope, userId));
    }

    if (!requiresLogin(resolved) && !isCaptureOnly(resolved)) {
      throw new AppError(
        `"${resolved.supplierName}" is configured for automated scraping, so it does not need a manual capture — ` +
          'import it with the normal Import button and the server will scrape it directly.',
        400,
      );
    }

    // Guard: the capture must come from the chosen supplier's own site. Only
    // reachable when a supplier was named explicitly — auto-detection matches on
    // the URL by definition — but without it, naming the wrong supplier would
    // run its spec over a foreign page and, if it had none, LEARN one from it.
    const deepLink = resolved.config.deepLink;
    if (deepLink?.hostIncludes) {
      let host: string;
      try {
        host = new URL(input.url).hostname;
      } catch {
        throw new AppError('The captured page has an invalid URL', 400);
      }
      if (!host.includes(deepLink.hostIncludes)) {
        throw new AppError(
          `That capture came from "${host}", which isn't ${resolved.supplierName}'s site. ` +
            'Capture the deal again from the right portal.',
          400,
        );
      }
    }

    // A capture from the wrong tab (a dashboard, a search page) produces a spec
    // or a quote built on nothing — reject it rather than return a junk quote.
    if (input.text.trim().length < 200) {
      throw new AppError(
        'The captured page had almost no text — make sure the deal page is open and fully loaded (with the price showing), then capture again.',
        400,
      );
    }

    // Measurement only: lengths, never content.
    let importHost = 'invalid-url';
    try {
      importHost = new URL(input.url).hostname;
    } catch {
      /* keep placeholder */
    }
    let apiJsonLength = 0;
    try {
      apiJsonLength = input.apiJson === undefined ? 0 : (JSON.stringify(input.apiJson)?.length ?? 0);
    } catch {
      apiJsonLength = -1;
    }
    console.log(
      `[scraper] import payload host=${importHost} supplier=${resolved.supplierKey} text=${input.text.length} deepText=${input.deepText?.length ?? 0} flightsText=${input.flightsText?.length ?? 0} apiJson=${apiJsonLength}`,
    );

    // Contexts are index-aligned with the RAW images array, so pair them before
    // filtering. A length mismatch (an older bookmarklet, a truncated payload)
    // drops them entirely rather than pairing a URL with someone else's context.
    const contexts = input.imageContexts?.length === input.images?.length ? input.imageContexts : undefined;
    const images = (input.images ?? [])
      .map((src, i) => ({ src, context: contexts?.[i] }))
      .filter((i) => i.src && !i.src.startsWith('data:'));
    const title = input.title ?? '';

    // First capture for this supplier: learn the extraction spec from THIS page
    // and persist it, exactly as the automated DOM path does on its first run —
    // so every later import is pure interpretation with no AI cost.
    // A spec that already exists is NEVER regenerated — least of all an approved
    // one. When there is none, a previously archived spec for this host is
    // restored in preference to asking the AI: the archive holds work a human
    // has already corrected, and regenerating reliably reproduces the same
    // overfitted rules that correction removed.
    let spec = resolved.config.extraction;
    let specGenerated = false;
    let specRestored = false;

    if (!spec) {
      const archived = await scraperRepository.findArchivedSpec(archiveKeyFor(resolved.config.deepLink));
      if (archived?.extraction) {
        spec = archived.extraction as ScraperConfig['extraction'];
        specRestored = true;
        if (resolved.persistConfig) {
          await resolved.persistConfig({ extraction: spec, specNeedsReview: !archived.approved });
        }
      }
    }

    if (!spec) {
      specGenerated = true;
      const defaults = resolved.config.specDefaults;
      spec = await extractionAiService.generateSpecFromDom(
        {
          title,
          text: input.text,
          url: input.url,
          apiJson: input.apiJson,
          headings: input.headings,
          deepText: input.deepText,
        },
        resolved.supplierName,
        defaults?.packageType,
      );
      spec = applySpecDefaults(spec, defaults);
      // A freshly-learned spec is derived from ONE page, so it can be overfitted
      // to that deal (a literal board basis, this hotel's name, one airport).
      // Flag it for a human read; clearing the flag is the approve action.
      if (resolved.persistConfig) await resolved.persistConfig({ extraction: spec, specNeedsReview: true });
    }

    // "One paste should do both things": when this capture came from the
    // field-picker bookmarklet, apply the picks to the supplier's spec BEFORE
    // extraction runs, via the exact same derive → merge → protect → archive
    // path savePicks uses (applyPickedFields) — so the imported deal reflects
    // the picks immediately instead of the agent having to visit a separate
    // screen (SupplierScraperPicksDialog) that a normal capture flow gives no
    // reason to know about. This never blocks the import: a pick that fails
    // to derive is reported as a problem, not a failed capture (see
    // applyPickedFields's own silent-discard guard).
    let picks: AppliedPicksResult | undefined;
    if (input.picked && input.picked.length > 0) {
      const applied = await applyPickedFields(resolved, input.picked, {
        url: input.url,
        title,
        text: input.text,
        headings: input.headings,
        deepText: input.deepText,
        flightsText: input.flightsText,
        packageType: input.packageType,
      });
      spec = applied.spec;
      if (resolved.persistConfig) {
        // Deliberately NOT forcing specNeedsReview here — a verified pick
        // never makes a spec need MORE review than it already did. Leave
        // whatever was set above (true for a spec this same call just
        // generated/restored as unreviewed, unchanged otherwise) so a pick
        // applied on top of an already-approved spec doesn't get re-flagged
        // just because picking touched it.
        await resolved.persistConfig({ extraction: applied.spec });
      }
      picks = applied.result;
    }

    const { quote, flightsSection, directionSections, itinerarySection, backupFields, cruiseLineFromOperator, nightsDerivedFromFlights } = runExtractionSpecDetailed(
      spec,
      {
        title,
        text: input.text,
        url: input.url,
        apiJson: input.apiJson,
        images,
        headings: input.headings,
        flightsText: input.flightsText,
        deepText: input.deepText,
      },
      new Date().toISOString(),
    );
    // Occupancy from the quote form overrides whatever was parsed, when provided.
    if (input.adults != null) quote.adults = input.adults;
    if (input.children != null) quote.children = input.children;
    if (input.infants != null) quote.infants = input.infants;

    // A picked flights section the text parsers couldn't read (or that holds a
    // connection) gets a verified AI pass; it never fails the import.
    const aiContext = { supplierName: resolved.supplierName, orgId: scope.orgId ?? undefined };
    await flightExtractionAiService.refineQuoteFlights(quote, spec, flightsSection, aiContext);
    await flightExtractionAiService.refineDirectionFlights(quote, spec, directionSections, aiContext);
    // Likewise a picked itinerary section that was found but yielded no days.
    await itineraryExtractionAiService.refineQuoteItinerary(quote, spec, itinerarySection, aiContext);

    // Post-extraction validation (EXTRACTION_AUDIT.md §4 Phase 1). Real page
    // text IS available on this path (the agent's own browser captured it), so
    // this also doubles as the wait.textMatches post-hoc capture gate: the
    // length check above only catches an (almost) BLANK page, not one that
    // rendered fully but was captured before the price replaced its loading
    // state — checkCaptureComplete inside validateQuote catches that shape by
    // re-checking the spec's own wait.textMatches against the captured text.
    const cruiseOnHolidaySpec = isCruisePageOnHolidaySpec(spec, input.url);
    const runValidation = (): ValidationResult =>
      withCruiseOnHolidayWarning(cruiseOnHolidaySpec, validateQuote(quote, {
        url: input.url,
        text: input.text,
        title,
        spec,
        headings: input.headings,
        flightsSectionFound: flightsSection ? flightsSection.found : undefined,
        flightsOutboundSectionFound: directionSections.outbound ? directionSections.outbound.found : undefined,
        flightsReturnSectionFound: directionSections.return ? directionSections.return.found : undefined,
        itinerarySectionFound: itinerarySection ? itinerarySection.found : undefined,
        itinerarySectionText: itinerarySection?.text ?? undefined,
        backupFields,
        nightsDerivedFromFlights,
      }));
    const firstValidation = runValidation();

    // One AI read of whatever the spec failed to extract (verified against the
    // page, empty fields only) — see runAiFieldFallback.
    // Values of auto-repaired fields as the regex spec produced them (the AI fallback may overwrite them).
    const preFallback: Record<string, unknown> = {};
    for (const f of Object.keys(resolved.config.repairedFields ?? {})) preFallback[f] = (quote as unknown as Record<string, unknown>)[f];
    // Rules on probation are shadow-verified: the AI is asked about them, but never overrides them.
    const shadowFields: FallbackField[] = [];
    if (resolved.id && !specGenerated) {
      for (const [f, e] of Object.entries(resolved.config.repairedFields ?? {})) {
        if (!isRepairableField(f) || !e || e.probation !== true) continue;
        const live = spec.fields?.[f];
        // A backup behind a picked rule is only checked on imports where it is what filled the field.
        const onProbation = e.asBackup === true ? live?.origin === 'picked' && live.backup?.origin === 'ai-repaired' && backupFields.includes(f) : live?.origin === 'ai-repaired';
        if (onProbation) shadowFields.push(f as FallbackField);
      }
    }
    // Fields the AI keeps answering empty for this supplier are left out of the plan for a while. Fields with an
    // auto-repair entry are never paused.
    const pending = pendingCandidateFields(resolved.config);
    const pausedFields = pausedAiFields(resolved.config.aiEmpty, Date.now()).filter(
      (f) => isRepairableField(f) && !(f in (resolved.config.repairedFields ?? {})) && !pending.includes(f),
    ) as FallbackField[];
    const { validation, aiFilled, repair } = await runAiFieldFallback({
      quote,
      spec,
      input,
      title,
      orgId: scope.orgId || null,
      supplierName: resolved.supplierName,
      validation: firstValidation,
      revalidate: runValidation,
      shadowFields,
      pausedFields,
      cruiseLineFromOperator,
      packageTypeHint: resolved.config.specDefaults?.packageType,
    });

    // Repair bookkeeping: candidates, monitoring, auto-promotion / rollback. Awaited inside its own
    // try/catch (nothing on this path offers post-response work); every error is swallowed and the
    // response below is built from values captured before it ran. Skipped when this very import
    // generated the spec, and when there is no stored row to write to.
    // Also skipped for a cruise URL read by a package-holiday spec (a TUI cruise before its own supplier
    // row exists): such a page must never record candidates for, or promote rules into, a holiday spec.
    if (repair && resolved.id && !specGenerated && !isCruisePageOnHolidaySpec(spec, input.url)) {
      const scrapedAt = new Date().toISOString();
      const run = (candidateSpec: ExtractionSpec): SpecRun => {
        const detailed = runExtractionSpecDetailed(
          candidateSpec,
          { title, text: input.text, url: input.url, apiJson: input.apiJson, images, headings: input.headings, flightsText: input.flightsText, deepText: input.deepText },
          scrapedAt,
        );
        const q = detailed.quote;
        if (input.adults != null) q.adults = input.adults;
        if (input.children != null) q.children = input.children;
        if (input.infants != null) q.infants = input.infants;
        const v = validateQuote(q, {
          url: input.url,
          text: input.text,
          title,
          spec: candidateSpec,
          headings: input.headings,
          flightsSectionFound: detailed.flightsSection ? detailed.flightsSection.found : undefined,
          flightsOutboundSectionFound: detailed.directionSections.outbound ? detailed.directionSections.outbound.found : undefined,
          flightsReturnSectionFound: detailed.directionSections.return ? detailed.directionSections.return.found : undefined,
          itinerarySectionFound: detailed.itinerarySection ? detailed.itinerarySection.found : undefined,
          itinerarySectionText: detailed.itinerarySection?.text ?? undefined,
          backupFields: detailed.backupFields,
        });
        return { quote: q as unknown as Record<string, unknown>, issues: v.issues.map((i) => ({ code: i.code, field: i.field })) };
      };
      await maintainRepairState({
        supplierId: resolved.id,
        supplierKey: resolved.supplierKey,
        hostIncludes: archiveKeyFor(resolved.config.deepLink),
        spec,
        repair,
        aiFilled,
        capture: { url: input.url, title, text: input.text, headings: input.headings, flightsText: input.flightsText, deepText: input.deepText },
        orgId: scope.orgId || null,
        config: resolved.config,
        preFallback,
        firstIssues: firstValidation.issues,
        shadowFields,
        backupFields,
        run,
      });
    }

    void recordScrapeUsage(scope, scope.userId ?? userId ?? null, input.url, resolved.supplierName);

    return {
      quote,
      validation,
      aiFilled,
      notes: cruiseOnHolidaySpec ? [CRUISE_ON_HOLIDAY_NOTE] : [],
      supplierKey: resolved.supplierKey,
      supplierName: resolved.supplierName,
      created,
      specGenerated,
      specRestored,
      specNeedsReview: resolved.config.specNeedsReview === true,
      picks,
    };
  },

  // Resolves the supplier for the URL, then runs its adapter. Falls back to the
  // env-based easyJet path when the org has no matching DB config yet (e.g.
  // before the table is seeded), so imports keep working during the migration.
  async scrapeFromUrl(
    url: string,
    scope: Scope,
    occupancy?: { adults?: number; children?: number; infants?: number },
    supplierKey?: string,
  ): Promise<{ quote: ScrapedQuoteJson; validation: ValidationResult }> {
    let resolved: ResolvedScraper;
    try {
      // Explicit supplier chosen in the UI → use it directly; otherwise match by URL.
      resolved = supplierKey
        ? await this.resolveByKey(supplierKey, scope)
        : await this.resolveForUrl(url, scope);
    } catch (err) {
      const noMatch = err instanceof AppError && err.statusCode === 404;
      // 42P01 = undefined_table: the migration hasn't been applied yet.
      const tableMissing = (err as { code?: string })?.code === '42P01';
      const looksEasyJet = url.includes('easyjet.com') && url.includes('/holidays/');
      const hasEnvCreds = !!process.env.EASYJET_TRADE_USERNAME && !!process.env.EASYJET_TRADE_PASSWORD;
      if ((noMatch || tableMissing) && looksEasyJet && hasEnvCreds) {
        // Env-configured easyJet (buildDefaultContext) as a transitional fallback.
        const quote = await easyjetService.scrapeQuoteFromLink({ url, ...occupancy });
        void recordScrapeUsage(scope, scope.userId, url);
        // No rendered-DOM text or spec reaches this layer on this path either —
        // see the ValidationContext.text comment — so text is '' here too.
        return { quote, validation: validateQuote(quote, { url, text: '' }) };
      }
      throw err;
    }

    // Default to the generic DOM adapter — easyJet's API adapter is a special
    // case used only when adapterType is explicitly 'easyjet'.
    const adapter = getAdapter((resolved.config.adapterType || 'dom') as ScraperAdapterType);
    if (!adapter) {
      throw new AppError(`No scraper adapter registered for type "${resolved.config.adapterType}"`, 500);
    }
    const quote = await adapter.scrape(url, resolved, occupancy);
    // Post-extraction validation (EXTRACTION_AUDIT.md §4 Phase 1). Unlike
    // importFromPage, the rendered page's innerText lives inside the adapter's
    // own closure (dom.adapter.ts) and never reaches this layer, so text is ''
    // here — every text-dependent check (prose repetition, capture-complete,
    // currency-from-text/symbol) degrades to "no evidence" rather than false
    // positives (see the ValidationContext.text comment in extraction.validate.ts).
    const validation = validateQuote(quote, { url, text: '', spec: resolved.config.extraction });
    void recordScrapeUsage(scope, scope.userId, url, resolved.supplierName);
    return { quote, validation };
  },

  // Stores a field-picker mapping into a supplier's extraction spec. Unlike
  // importFromPage/generateSpecFromDom (which each own the WHOLE spec —
  // either restoring one wholesale or generating one from scratch), a picker
  // session only ever verifies the handful of fields an agent clicked
  // (deriveSpecFromPicks — picker-spec.ts). Storing that wholesale would
  // DELETE the AI's rules for every other field, `constants` (tour_operator),
  // `wait.textMatches` (the CAPTURE_INCOMPLETE validation gate),
  // `itineraryRegex`, `luggageRegex` and the image config — mergePickedIntoSpec
  // exists specifically to merge instead of replace.
  //
  // Access control (EXTRACTION_AUDIT.md §1.5) gated scraper MUTATIONS behind
  // requirePlatformAdmin because supplier_scraper is platform-wide — one
  // tenant's bad edit breaks every tenant. Picking is different: it's an
  // ordinary agent's workflow while looking at a deal page, not a config-
  // management action, so gating it the same way would make the feature
  // unusable for the people it's built for. The route (scraper.routes.ts)
  // stays open to any authenticated agent, and a verified pick is now allowed
  // to overwrite an existing rule — even one on a spec a platform admin
  // already approved — without needing admin sign-off first (see
  // applyPickedFields): deriveSpecFromPicks re-checks every pick against the
  // live capture before it's trusted, so a human clicking the actual field on
  // the real page is treated as at least as strong a verification as an
  // AI-generated rule someone signed off on without seeing the page it now
  // has to match. For the same reason, picked output is never flagged for
  // review either — specNeedsReview is unconditionally false: a picked spec
  // has already been reviewed, by the person who picked it.
  async savePicks(input: SavePicksInput, scope: Scope, userId?: string): Promise<SavePicksResult> {
    let resolved: ResolvedScraper;
    if (input.supplierKey) {
      resolved = await this.resolveByKey(input.supplierKey, scope);
    } else {
      ({ resolved } = await this.resolveOrCreateForCapture(input.url, scope, userId));
    }

    // Same ownership guard as importFromPage: naming a supplier explicitly
    // must not let a page from a foreign site rewrite that supplier's spec.
    const deepLink = resolved.config.deepLink;
    if (deepLink?.hostIncludes) {
      let host: string;
      try {
        host = new URL(input.url).hostname;
      } catch {
        throw new AppError('The captured page has an invalid URL', 400);
      }
      if (!host.includes(deepLink.hostIncludes)) {
        throw new AppError(
          `That capture came from "${host}", which isn't ${resolved.supplierName}'s site. ` +
            'Capture the deal again from the right portal.',
          400,
        );
      }
    }

    if (input.text.trim().length < 200) {
      throw new AppError(
        'The captured page had almost no text — make sure the deal page is open and fully loaded (with the price showing), then capture again.',
        400,
      );
    }

    const title = input.title ?? '';

    // Derive → merge → archive, shared with importFromPage via
    // applyPickedFields so the two entry points cannot drift.
    const { spec: mergedSpec, result } = await applyPickedFields(resolved, input.picked, {
      url: input.url,
      title,
      text: input.text,
      headings: input.headings,
      deepText: input.deepText,
      flightsText: input.flightsText,
      packageType: input.packageType,
    });

    if (resolved.persistConfig) {
      await resolved.persistConfig({ extraction: mergedSpec, specNeedsReview: false });
    }

    return {
      supplierKey: resolved.supplierKey,
      applied: result.applied,
      problems: result.problems,
      preserved: result.preserved,
      specNeedsReview: false,
    };
  },
};
