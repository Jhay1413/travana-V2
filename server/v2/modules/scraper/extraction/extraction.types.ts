// ─── Declarative DOM extraction spec ─────────────────────────────────────────
//
// A supplier's "how to read the page" is stored as DATA (this spec), generated
// by AI from a captured DOM and applied by a fixed, trusted interpreter
// (extraction.interpreter.ts). No supplier code is executed — the interpreter
// only runs regexes/transforms the spec declares, so a new supplier is added by
// config alone and a compromised spec can't run arbitrary code.

export type FieldSource = 'text' | 'title' | 'url' | 'images' | 'headings' | 'deepText';
export type FieldTransform = 'number' | 'date' | 'titleCase' | 'trim' | 'lower' | 'upper';

export interface FieldRule {
  // Where to read: page innerText (default), page title, the deep-link URL, the
  // captured image URLs, the page's h1/h2 headings (one per line, document
  // order — anchor a rule with ^ + a line count rather than by wording, since a
  // headline is arbitrary prose), or "deepText" — the full DOM text INCLUDING
  // collapsed/hidden nodes and open shadow roots. Prefer "text"; reach for
  // "deepText" ONLY for a value that genuinely never appears in the visible
  // text (a cruise itinerary sitting inside a collapsed drawer — see
  // extraction.interpreter.ts's itinerary fallback for the real case this
  // covers), because deepText also contains inactive tabs, other cabin grades
  // and pre-rendered alternatives that a loose rule can match by mistake.
  // Optional so a pure-API override rule can be just { jsonPath: "…" } — e.g.
  // the easyjet adapter's config overrides, where there is no captured DOM.
  from?: FieldSource;
  // API-first: if the page's captured API JSON has this value, use it. Dot/bracket
  // path e.g. "offers[0].price". If it's absent/empty, the regex below (on the
  // DOM) is used as the fallback — this is how API data and DOM data merge.
  jsonPath?: string;
  regex?: string; // applied to the source; the capture group is the value
  group?: number; // capture group index (default 1)
  urlSegment?: number; // for from:'url' — take this path segment before regex/transform
  transform?: FieldTransform;
  // Map the extracted value onto a canonical one (e.g. {"Express transfers":
  // "Shared Transfer"}). Applied after transform, before fallback.
  // Keys are matched case-insensitively (whitespace collapsed), so a page that
  // prints "COACH TRANSFERS" still hits a "coach transfers" key.
  map?: Record<string, string>;
  fallback?: string | number; // used when nothing matches
  // Text/deepText regex rules only: collect the capture group from EVERY match
  // (not just the first), drop case-insensitive duplicates and join them with
  // this separator, e.g. " + " for a booking with several rooms. The form has a
  // single room-type field, so several rooms are carried as "Double + Twin".
  joinAll?: string;

  // ─── Provenance (picker-spec.ts / EXTRACTION_AUDIT.md §4 Phase 3) ──────────
  // All four below are metadata ONLY — the interpreter never reads them when
  // running a rule. They record where a rule came from, for the review UI and
  // for mergePickedIntoSpec's `replaced` reporting, without changing runtime
  // behaviour. A spec stored before these existed simply has them undefined,
  // which is indistinguishable from 'generated' — exactly the backwards
  // compatibility this needs.
  origin?: 'picked' | 'generated' | 'ai-repaired'; // 'ai-repaired' = a candidate replacement derived from a verified AI read (never written into `extraction` yet); 'picked' = a human clicked the element and it verified; 'generated' = the AI wrote it from one example page
  verifiedValue?: string; // the exact value the agent's click reproduced at pick time (deriveSpecFromPicks only stores a rule that verifies against it)
  strategy?: string; // which derivation strategy produced this rule (see DerivationStrategy in picker-spec.ts) — 'url-param' | 'label-anchored' | 'heading-position' | 'title-prefix' | 'title-segment' | 'url-path-slug' | 'value-pattern-line' | 'line-offset'
  pickedAt?: string; // ISO timestamp of when the pick was made

  // A repair attached BEHIND a hand-picked rule (origin 'ai-repaired'). The interpreter uses it ONLY when the
  // rule itself resolves empty (one level: a backup's own backup is ignored). Written only by the auto-repair
  // promotion; a human pick never carries one. Unrelated to `fallback` above, which is a static default value
  // used after both the rule and its backup came back empty.
  backup?: FieldRule;
}

// A picked region of the captured text (see ExtractionSpec.flightsSection and
// ExtractionSpec.itinerarySection).
export interface PickedSectionSpec {
  startLabel: string;
  endLabel?: string;
  origin: 'picked';
  pickedAt: string;
  sampleText?: string;
  // Which captured text the section was verified on. extractFlightsSection
  // searches this source FIRST (a heading can also appear, without the cards,
  // in another source).
  source?: 'text' | 'flightsText' | 'deepText';
  // Non-empty line count of the picked block. Direction sections use it to size
  // a window when no unique end label exists (never a blind 4000-char window).
  blockLines?: number;
}
// Kept for compatibility: the flights sections were the first users of this shape.
export type FlightsSectionSpec = PickedSectionSpec;

export type ImageContainerRule = string | { match: string; max?: number };

export interface ExtractionSpec {
  version: number;
  // Wait until the page contains something matching this before reading (so the
  // SPA has rendered the priced quote). Matched against innerText.
  wait?: { textMatches?: string; timeoutMs?: number };
  // Fixed values merged into the result (e.g. tour_operator). A spec stored
  // before this business went GBP-only may still carry a "currency" key here
  // from when the AI generated one — the interpreter no longer reads it (see
  // extraction.interpreter.ts's hardcoded `currency: 'GBP'`), so it is inert.
  constants?: Record<string, string | number>;
  // ScraperJson field name → how to extract it. Scalar fields only; the
  // interpreter derives the structured arrays (flights/transfers/luggage).
  fields: Record<string, FieldRule>;
  // Optional: build included_luggage from every match of this pattern.
  // Group 1 (count) and group 2 (label) are combined, e.g. "(2) 22kg baggage".
  luggageRegex?: string;
  // Images can't be read from innerText, so they're captured separately and
  // selected here.
  //
  // Optional: substring(s) identifying the property gallery among the captured
  // <img> URLs. Pipe-separate alternatives when a supplier serves photos from
  // more than one host ("content.tui.co.uk|cdn.images.tui"); naming only one of
  // them selects that host's stragglers and DISCARDS the real gallery, which is
  // worse than not setting it at all. Omit it entirely and the interpreter
  // auto-detects the dominant image CDN, which handles most portals.
  imageUrlIncludes?: string;
  // Optional: keep only images sitting inside a container whose class names or
  // data-tid contain this (case-insensitive), e.g. "hotel-main-view".
  //
  // A hotel page shows the property carousel AND one carousel per room card,
  // all served from the same image host — so neither imageUrlIncludes nor the
  // host heuristic can separate them; only DOM position can. The capture sends
  // each image's surrounding class/data-tid names and this filters on them.
  // Ignored when the capture carries no such context (pre-v9 bookmarklet).
  //
  // Several galleries on one page (a lodge page with the lodge's own photos AND
  // the park's): give an ordered list. Images are emitted group by group in list
  // order, each item a string or { match, max } where `max` caps how many photos
  // that group contributes. Pipe-separate alternatives inside one `match`
  // ("gallery-a|gallery-b"). A plain string without a pipe keeps its original
  // single-substring meaning.
  imageContainerIncludes?: string | ImageContainerRule[];
  // Optional: dot/bracket paths into the captured booking JSON whose subtrees
  // hold the HERO / accommodation gallery (e.g. "packageData.accommodation.imageUrls").
  // Images under these paths are emitted first and the rest of the JSON (room
  // cards, offers, other products) is ignored when they yield anything, so room
  // photos can't crowd the hero gallery out of the 25-photo cap. Falls back to
  // the whole JSON when none of the paths hold an image.
  imageJsonPaths?: string[];
  // Optional: a case-insensitive regex matching the visible text of a control
  // (button/link) that opens a "flight details / compare airports" modal holding
  // the real flight times + destination airport (e.g. "compare airport"). When
  // set, the scraper clicks it and the interpreter reads the times from the modal.
  // Supplier-specific wording lives HERE (generated into the spec), never in code.
  flightModalTrigger?: string;
  // Optional (cruise only): build the day-by-day itinerary from every match.
  // Group 1 = day (number or "Day 3"), group 2 = description/port.
  itineraryRegex?: string;
  // Optional: the ONE package type an agent (or the AI generator) DECLARED this
  // supplier's pages to be, rather than leaving it to be inferred from which
  // fields happened to resolve. Virgin Voyages' ship_name regex was pinned to
  // one voyage's wording and matched nothing — under pure inference that made
  // the page look like a package holiday and dropped the entire cruise block
  // (line, sailing date, cabin, itinerary) along with the ship. When this is
  // set it is AUTHORITATIVE: 'cruise'/'lodge' emit that block even if a field
  // inside it resolved empty, and 'package-holiday' suppresses both. Unset
  // (the case for every spec stored before this field existed) falls back to
  // the pre-existing field-based inference, unchanged.
  packageType?: 'cruise' | 'package-holiday' | 'lodge';
  // Optional: where the flight legs sit on the page, as picked by an agent with
  // the picker's "Flights Section" field. The interpreter reads flights from the
  // text between startLabel and endLabel ONLY (extractFlightsSection) before
  // falling back to the whole page. Labels are stable heading lines, never
  // values. `sampleText` is a debugging aid and is never used for extraction.
  flightsSection?: FlightsSectionSpec;
  // Direction-specific variants for pages that lay out outbound flight ->
  // accommodation -> return flight, where ONE box cannot hold both. Each is read
  // on its own and every leg in it is forced to that direction. A direction
  // without a section (or whose section doesn't parse) falls back to
  // flightsSection / the whole page for that direction only.
  flightsOutboundSection?: FlightsSectionSpec;
  flightsReturnSection?: FlightsSectionSpec;
  // Optional (cruise only): where the day-by-day itinerary sits, as picked with the
  // picker's "Itinerary" field. When the section is found, the itinerary readers run
  // on its text ONLY (extractItinerarySection) before the whole-page chain, so ports
  // in a "Similar cruises" list elsewhere on the page can't leak in.
  itinerarySection?: PickedSectionSpec;
}

// ─── AI repair candidates (config.repairCandidates) ──────────────────────────
// Candidate replacement rules derived from verified AI reads. RECORD-ONLY: nothing
// here is ever read by the interpreter. The config is readable by every tenant, so a
// candidate holds NO page values and NO raw identifiers: captureKeys / orgKeys are
// truncated HMAC hashes (capture host+path, org id), never the raw strings.
export interface RepairCandidate {
  rule: FieldRule; // origin 'ai-repaired', no verifiedValue
  strategy: string;
  confirmations: number;
  misses: number;
  captureKeys: string[]; // max 10
  orgKeys: string[]; // max 10
  // Misses are de-duplicated like confirmations: once per capture+org pair (hashes, max 10).
  missCaptureKeys?: string[];
  missOrgKeys?: string[];
  firstSeenAt: string;
  lastSeenAt: string;
}
// field name -> up to 3 candidates
export type RepairCandidates = Record<string, RepairCandidate[]>;

// ─── Auto-promoted repairs (config.repairedFields / config.repairRejected) ───
// A repair candidate that met the promotion thresholds and passed fresh system validation
// is written into extraction.fields[<field>] (origin 'ai-repaired') and monitored here.
// No page data: rules only.
export interface RepairedField {
  promotedAt: string;
  failures: number; // consecutive, each from a DIFFERENT canonical page
  successes: number;
  previousRule: FieldRule | null; // the live rule that was replaced (null = there was none)
  // Hashed canonical page / org keys behind the current failure streak (max 10 each).
  failurePages?: string[];
  failureOrgs?: string[];
  // Probation: while true the field is shadow-verified against the AI on later imports.
  probation?: boolean;
  agreements?: number; // AI value equal to the rule's value, one per distinct page
  agreementPages?: string[]; // hashed canonical page keys, max 10
  shadowRuns?: number; // imports where the AI was actually asked about this field
  // True when the repair sits as `backup` behind a hand-picked rule (the pick itself is never replaced).
  asBackup?: boolean;
}
export type RepairedFields = Record<string, RepairedField>;

// Rules rolled back after failing; identified by an HMAC hash of the rule, never the rule text.
export interface RepairRejection {
  ruleHash: string;
  rolledBackAt: string;
}
export type RepairRejected = Record<string, RepairRejection[]>;
// One rollback of a rule (hashes only). `orgKeys` = the failure orgs behind it (so a repeat by the
// SAME org is never a "second" rollback); `unproven` = an unproven probation, not a failure.
export interface RepairRollbackRecord extends RepairRejection {
  orgKeys?: string[];
  unproven?: boolean;
}
// Rollback history per field (max 5). Pauses re-promotion after MAX_ROLLBACKS_PER_RULE; a rollback
// by a different org than an earlier one rejects the rule.
export type RepairRollbacks = Record<string, RepairRollbackRecord[]>;

// ─── AI-empty streaks (config.aiEmpty) ───────────────────────────────────────
// Per field: consecutive imports where the AI was asked for the field, answered, and no verified value
// came back (easyJet's nights are not on the page). At the threshold the field is not put to the AI for a
// while. Hashed canonical page keys only (max 10): no page content, no raw URL.
export interface AiEmptyEntry {
  streak: number;
  pageKeys: string[];
  // Hashed org keys behind the streak (max 10): one tenant alone can never pause a field for everybody.
  orgKeys?: string[];
  lastAt: string;
  pausedUntil?: string;
}
export type AiEmptyState = Record<string, AiEmptyEntry>;
