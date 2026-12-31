import { newQuoteRepository } from "./quote.repository";
import { quotePublicRepository } from "./quote-public.repository";
import { assertQuoteWritable, assertQuoteDealWritable } from "./quote-access";
import { transactionRepository } from "../transaction/transaction.repository";
import { bookingRepository } from "../booking/booking.repository";
import { quoteImageRepository } from "./quote-image.repository";
import { quoteImageService } from "./quote-image.service";
import { tagService } from "../tag/tag.service";
import { recordCatalogueCreates } from "../../settings/catalogue-history/catalogue-history.record";
import { pushNotificationService } from "../notification/push-notification.service";
import { taskService } from "../task/task.service";
import { enquiryTableRepository } from "../enquiry/enquiry.repository";
import { destinationGuruService } from "../destination-guru/destination-guru.service";
import { aiEmbeddingsService } from "../ai-embeddings/ai-embeddings.service";
import { buildQuoteEmbeddingText, buildQuoteEmbeddingMetadata } from "./quote-embedding";
import { mapQuoteExtrasFromDetails, mapChildAgesFromDetails, buildFreeSocialCopyInput } from "./quote-details.mapper";
import { refreshQuotePricePerPerson } from "./quote-price-per-person.service";
import { pricePerPersonText } from "../../utils/customer-price";
import { tourOperatorLinkService } from "../tour-operator/tour-operator-link.service";
import { AppError } from "../../utils/error-handler";
import { describeWait, portalPushCooldown } from "./portal-push-cooldown";
import { normalizeAcceptableImageUrls, partitionAcceptableImageUrls } from "../../utils/image-storage";
import type { Scope } from "../../utils/scope";
import { withoutProtectedKeys, assertValidStarRating } from "./quote-child.validator";
import type {
  Quote,
  InsertQuote,
  InsertTransaction,
  Transaction,
  InsertQuoteFlight,
  InsertQuoteAccomodation,
  InsertQuoteTransfer,
  InsertQuoteCarHire,
  InsertQuoteAttractionTicket,
  InsertQuoteLoungePass,
  InsertQuoteAirportParking,
  InsertPassenger,
} from "@shared/schema";
import type { FreeQuoteBoardFilters, FreeQuoteBoardQuery, PortalStatus, QuoteChildKind, RecentEngagementOptions, SocialStatus, SocialStatusCounts } from "./quote.types";
import { COMMUNITY_REGION_KEYS, COMMUNITY_REGION_LABELS } from "@shared/community/community-region";
import type { SocialBoardFacets } from "@shared/social/social-board.contract";
import { withSelected } from "../../utils/facet-values";
import { getLondonDayRange } from "../../utils/london-time";
import { activityLogService } from "../activity-log/activity-log.service";

type ScopeOrTrusted = Scope | { orgId: null };

function effectiveOrgId(scope: ScopeOrTrusted): string | null {
  if (scope.orgId === null) return null;
  if ((scope as Scope).orgRole === "platform_admin") return null;
  return (scope as Scope).orgId || null;
}

async function assertQuoteInScope(id: string, scope: ScopeOrTrusted) {
  const ok = await newQuoteRepository.quoteInScope(id, scope);
  if (!ok) throw new AppError("Quote not found", 404);
}

async function assertTransactionInScope(transactionId: string, scope: ScopeOrTrusted) {
  const ok = await newQuoteRepository.transactionInScope(transactionId, scope);
  if (!ok) throw new AppError("Quote not found", 404);
}

// Writes use the shop-pinned write scope (403 for another shop's deal, 404 otherwise); reads above
// keep the org-wide record scope. See quote-access.ts.
const assertQuoteInScopeForWrite = assertQuoteWritable;
const assertTransactionInScopeForWrite = assertQuoteDealWritable;

const CHILD_LABELS: Record<QuoteChildKind, string> = {
  flight: "Flight",
  accommodation: "Accommodation",
  transfer: "Transfer",
  passenger: "Passenger",
};

/** A child row is only reachable through its OWN quote: the quote named in the path must pass the
 *  write scope, and the child must belong to that quote. Anything else is a 404. */
async function assertChildOfQuoteForWrite(kind: QuoteChildKind, quoteId: string, childId: string, scope: ScopeOrTrusted) {
  await assertQuoteInScopeForWrite(quoteId, scope);
  const owner = await newQuoteRepository.findChildQuoteId(kind, childId);
  if (owner?.toLowerCase() !== quoteId.toLowerCase()) throw new AppError(`${CHILD_LABELS[kind]} not found`, 404);
}

interface CruisePayloadData {
  cruiseTitle?: string;
  cruiseLine?: string;
  shipName?: string;
  cruiseDate?: string;
  cabinType?: string;
  cabinNumber?: string;
  embarkation?: string;
  debarkation?: string;
  cruiseExtras?: string;
  cruiseOnly?: boolean;
  preCruiseStay?: number;
  postCruiseStay?: number;
  cruiseItinerary?: Array<Record<string, unknown>>;
}

interface QuoteRelationData extends CruisePayloadData {
  // On update: null removes that section's rows, undefined leaves them untouched.
  outboundFlight?: Partial<InsertQuoteFlight> | null;
  inboundFlight?: Partial<InsertQuoteFlight> | null;
  outboundConnectingLegs?: Partial<InsertQuoteFlight>[] | null;
  inboundConnectingLegs?: Partial<InsertQuoteFlight>[] | null;
  primaryAccommodation?: Partial<InsertQuoteAccomodation> | null;
  images?: string[];
  tags?: string[];
  transfers?: Record<string, unknown>[];
  carHires?: Record<string, unknown>[];
  attractionTickets?: Record<string, unknown>[];
  loungePasses?: Record<string, unknown>[];
  airportParkings?: Record<string, unknown>[];
  extraAccommodations?: Record<string, unknown>[];
  childAges?: any[];
}

// Build the cruise persistence payload from a form payload, or null when no
// cruise data is present (so non-cruise quotes never touch quote_cruise).
function buildCruiseData(src: CruisePayloadData & { main_tour_operator_id?: unknown }): Record<string, unknown> | null {
  const { cruiseTitle, cruiseLine, shipName, cruiseDate, cabinType, cabinNumber, embarkation, debarkation, cruiseExtras, cruiseItinerary, preCruiseStay, postCruiseStay } = src;
  const hasCruise = !!(cruiseLine || shipName || cruiseTitle || cruiseDate || cabinType || cabinNumber || embarkation || debarkation || cruiseExtras || (Array.isArray(cruiseItinerary) && cruiseItinerary.length));
  if (!hasCruise) return null;
  return { cruiseTitle, cruiseLine, shipName, cruiseDate, cabinType, cabinNumber, embarkation, debarkation, cruiseExtras, cruiseItinerary, preCruiseStay, postCruiseStay, tourOperatorId: src.main_tour_operator_id ?? null };
}

type CreateQuotePayload = InsertQuote & QuoteRelationData;

/** The most destinations the board's filter lists (picked ones come on top). */
const BOARD_DEST_LIMIT = 200;

/** What createSocialQuote takes: a create-quote payload without the transaction it makes itself. */
export type SocialQuotePayload = Omit<CreateQuotePayload, 'transaction_id' | 'isFreeQuote'>;

type UpdateQuotePayload = Partial<InsertQuote> & QuoteRelationData & {
  lead_source?: string;
  images?: string[];
  transfers?: Record<string, unknown>[];
  carHires?: Record<string, unknown>[];
  attractionTickets?: Record<string, unknown>[];
  loungePasses?: Record<string, unknown>[];
  airportParkings?: Record<string, unknown>[];
  extraAccommodations?: Record<string, unknown>[];
  // Image ids (from quote_images, accommodation_images, lodge_images or
  // deal_images — see quote-image.repository getImageUrl) to remove as part
  // of this same update, processed before the new images are added.
  deletedImageIds?: string[];
};

// Total price the customer pays = sales price − discount + service charge.
function calcTotalPrice(salesPrice: unknown, discount: unknown = 0, serviceCharge: unknown = 0): number {
  const price = parseFloat(String(salesPrice ?? 0)) || 0;
  const disc = parseFloat(String(discount ?? 0)) || 0;
  const sc = parseFloat(String(serviceCharge ?? 0)) || 0;
  return price - disc + sc;
}

// Price per person splits the total price (sales − discount + service charge) across all passengers.
function calcPricePerPerson(salesPrice: unknown, adult: unknown, child: unknown, discount: unknown = 0, serviceCharge: unknown = 0): string {
  const adults = parseInt(String(adult ?? 0), 10) || 0;
  const children = parseInt(String(child ?? 0), 10) || 0;
  const total = adults + children;
  const netPrice = calcTotalPrice(salesPrice, discount, serviceCharge);
  return total > 0 ? (netPrice / total).toFixed(2) : "0.00";
}

// "Was there really a discount/service charge?" — nullable numeric columns
// arrive here as strings, so null/undefined/""/"0"/"0.00" all mean "none" and
// must NOT be treated as a discount that needs stripping out of a derived price.
function hasMeaningfulAmount(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string" && value.trim() === "") return false;
  const num = parseFloat(String(value));
  return Number.isFinite(num) && num !== 0;
}

// Business rule: a FREE quote (client-less, used for social posting) never
// carries a discount or a service charge. Cleared to null — the same "no
// value" representation the columns already carry for any quote where no
// discount/service charge was entered (both are nullable, no-default numeric
// columns) — rather than "0.00", so a free quote reads identically to one
// that was simply never given a discount.
//
// MUST be called before calcPricePerPerson/calcTotalPrice read these fields,
// otherwise a free quote's derived price leaks a discount it doesn't have.
// Mutates in place and is shared by every free-quote insert path (createQuote
// and createFreeSocialCopy) so the rule can't drift between the two.
//
// Returns whether a real (non-empty, non-zero) discount/service charge was
// actually cleared — callers use this to decide whether an already-derived
// price_per_person needs recomputing: clearing a field that was already
// empty/zero changes nothing about the correct price.
function clearFreeQuoteDiscountFields(fields: { discounts?: unknown; service_charge?: unknown }): boolean {
  const hadDiscount = hasMeaningfulAmount(fields.discounts) || hasMeaningfulAmount(fields.service_charge);
  fields.discounts = null;
  fields.service_charge = null;
  return hadDiscount;
}

function normalizeUniqueImageUrls(images: string[] | undefined): string[] {
  return normalizeAcceptableImageUrls(images);
}

async function resolveAndGenerateGuru(accommodationId: string, userId?: string) {
  const destName = await newQuoteRepository.findDestinationNameByAccommodationId(accommodationId);
  if (destName && destName.trim().length > 0) {
    console.log(`DESTINATION GURU - auto-generating for: ${destName}`);
    await destinationGuruService.generate(destName.trim(), userId);
  }
}

// Keep the AI vector store in step with a FREE quote's readable details.
// Best-effort and non-blocking: `syncSource`/`removeSource` are fired without
// awaiting completion, and any failure (fetching details or the embedding call
// itself) is swallowed — a quote create/update/delete must never fail because
// of this. Callers resolve orgId via the quote's transaction (transactionRepository)
// before calling in — a free quote's copy transaction may have no org yet, in
// which case we simply skip (no-op).
function syncFreeQuoteEmbedding(quoteId: string, orgId: string | null | undefined): void {
  if (!orgId) return;
  void (async () => {
    try {
      // ONE definition of "embeddable", shared with the backfill script — see
      // embeddableFreeQuoteConditions in quote.repository.ts. This used to test
      // `isFreeQuote` alone, which let the live store fill with rows a rebuild
      // would never reproduce: free quotes on TEST transactions, ones flagged
      // not_for_social, and ones since deactivated.
      //
      // A quote that no longer qualifies has its existing embedding REMOVED
      // rather than merely skipped. Skipping is why deactivating a free quote
      // left it retrievable by the AI for ever: nothing but a hard delete ever
      // called removeSource.
      if (!(await newQuoteRepository.isEmbeddableFreeQuote(quoteId))) {
        removeFreeQuoteEmbedding(quoteId);
        return;
      }
      const details = await newQuoteRepository.findWithDetails(quoteId);
      if (!details) return;
      await aiEmbeddingsService.syncSource({
        orgId,
        sourceType: "quote",
        sourceId: quoteId,
        content: buildQuoteEmbeddingText(details),
        metadata: buildQuoteEmbeddingMetadata(details),
      });
    } catch (err) {
      console.warn(`[quote-embedding] sync failed (quote=${quoteId}):`, err instanceof Error ? err.message : err);
    }
  })();
}

// Delete keyed on the quote id alone (globally unique), so an embedding is
// always cleaned up on delete even when the org can't be resolved (e.g. a free
// copy whose transaction has no org) — otherwise a deleted quote could linger
// as an internal AI reference.
function removeFreeQuoteEmbedding(quoteId: string): void {
  void aiEmbeddingsService.removeSourceById("quote", quoteId);
}

interface QuoteSectionsInput {
  // On update: null removes that section's rows, undefined leaves them untouched.
  outboundFlight?: Partial<InsertQuoteFlight> | null;
  inboundFlight?: Partial<InsertQuoteFlight> | null;
  outboundConnectingLegs?: Partial<InsertQuoteFlight>[] | null;
  inboundConnectingLegs?: Partial<InsertQuoteFlight>[] | null;
  primaryAccommodation?: Partial<InsertQuoteAccomodation> | null;
  transfers?: Record<string, unknown>[];
  carHires?: Record<string, unknown>[];
  attractionTickets?: Record<string, unknown>[];
  loungePasses?: Record<string, unknown>[];
  airportParkings?: Record<string, unknown>[];
  extraAccommodations?: Record<string, unknown>[];
  cruiseData: Record<string, unknown> | null;
  childAges?: number[];
  normalizedImages: string[];
  lodgeId?: string | null;
  // Skip linking the quote's images back to the accommodation/lodge inventory records.
  // The free social copy only needs the images on the quote itself. Defaults to true.
  linkImagesToInventory?: boolean;
}

/** Saves the cruise section and records any cruise extras it added to the shared catalogue (history + stamps). */
async function saveQuoteCruise(quoteId: string, cruiseData: Record<string, unknown>): Promise<void> {
  const createdExtraIds = await newQuoteRepository.upsertCruise(quoteId, cruiseData);
  recordCatalogueCreates("cruise-extras", createdExtraIds ?? []);
}

// Writes every quote-section row (flights, accommodation, transfers, cruise, images…) for a
// single quote id. Sections write to distinct tables/rows and run concurrently.
//
// The one exception is quote_flights: upsertFlightByType (leg_order = 0) and
// replaceConnectingLegs (leg_order > 0) both target that table for a given flight_type. Their
// row predicates never overlap, but upsertFlightByType isn't transactional (select-then-insert),
// so each direction's own leg-0 upsert is kept ordered before that same direction's leg replace.
// Outbound and inbound never touch each other's rows, so the two chains — and every other
// section below — all run concurrently.
async function writeQuoteSections(quoteId: string, parts: QuoteSectionsInput): Promise<void> {
  const {
    outboundFlight, inboundFlight, outboundConnectingLegs, inboundConnectingLegs,
    primaryAccommodation, transfers, carHires, attractionTickets, loungePasses,
    airportParkings, extraAccommodations, cruiseData, childAges,
    normalizedImages, lodgeId, linkImagesToInventory,
  } = parts;

  const outboundFlightChain = (async () => {
    if (outboundFlight) await newQuoteRepository.upsertFlightByType(quoteId, "outbound", outboundFlight, 0);
    if (outboundConnectingLegs?.length) await newQuoteRepository.replaceConnectingLegs(quoteId, "outbound", outboundConnectingLegs);
  })();

  const inboundFlightChain = (async () => {
    if (inboundFlight) await newQuoteRepository.upsertFlightByType(quoteId, "inbound", inboundFlight, 0);
    if (inboundConnectingLegs?.length) await newQuoteRepository.replaceConnectingLegs(quoteId, "inbound", inboundConnectingLegs);
  })();

  const writes: Promise<unknown>[] = [outboundFlightChain, inboundFlightChain];

  if (primaryAccommodation) writes.push(newQuoteRepository.upsertPrimaryAccommodation(quoteId, primaryAccommodation));
  if (transfers !== undefined) writes.push(newQuoteRepository.replaceTransfers(quoteId, transfers));
  if (carHires !== undefined) writes.push(newQuoteRepository.replaceCarHires(quoteId, carHires));
  if (attractionTickets !== undefined) writes.push(newQuoteRepository.replaceAttractionTickets(quoteId, attractionTickets));
  if (loungePasses !== undefined) writes.push(newQuoteRepository.replaceLoungePasses(quoteId, loungePasses));
  if (airportParkings !== undefined) writes.push(newQuoteRepository.replaceAirportParkings(quoteId, airportParkings));
  if (extraAccommodations !== undefined) writes.push(newQuoteRepository.replaceExtraAccommodations(quoteId, extraAccommodations));
  if (cruiseData) writes.push(saveQuoteCruise(quoteId, cruiseData));
  if (childAges !== undefined) writes.push(newQuoteRepository.replaceChildPassengers(quoteId, "quote", childAges));

  if (normalizedImages.length > 0) {
    writes.push(quoteImageRepository.addImages(quoteId, normalizedImages));
    if (linkImagesToInventory !== false) {
      if (primaryAccommodation?.accomodation_id) {
        writes.push(newQuoteRepository.saveImagesToAccommodation(primaryAccommodation.accomodation_id as string, normalizedImages));
      }
      if (lodgeId) {
        writes.push(newQuoteRepository.saveImagesToLodge(lodgeId, normalizedImages));
      }
    }
  }

  await Promise.all(writes);
  if ([transfers, carHires, attractionTickets, loungePasses, airportParkings, extraAccommodations].some((x) => x !== undefined)) {
    await refreshQuotePricePerPerson(quoteId);
  }
}

// The subset of a create payload passed straight through to newQuoteRepository.create —
// everything in CreateQuotePayload except the section/relation fields handled separately.
type QuoteBaseFields = Omit<CreateQuotePayload,
  | 'outboundFlight' | 'inboundFlight' | 'outboundConnectingLegs' | 'inboundConnectingLegs'
  | 'primaryAccommodation' | 'images' | 'transfers' | 'carHires' | 'attractionTickets'
  | 'loungePasses' | 'airportParkings' | 'extraAccommodations' | 'childAges'
  | 'cruiseTitle' | 'cruiseLine' | 'shipName' | 'cruiseDate' | 'cabinType' | 'cabinNumber'
  | 'embarkation' | 'debarkation' | 'cruiseExtras' | 'cruiseOnly' | 'preCruiseStay'
  | 'postCruiseStay' | 'cruiseItinerary'
>;

interface FreeSocialCopyRelations extends QuoteSectionsInput {
  tags?: string[];
}

// Duplicates a newly-created quote into its own "free quote" transaction for social posting.
// This mirrors createQuote's own section writes but on a separate transaction/quote row.
// Best-effort and never awaited by the caller — see the fire-and-forget call site below.
async function createFreeSocialCopy(
  quoteFields: QuoteBaseFields,
  relations: FreeSocialCopyRelations,
  txn: Pick<Transaction, 'user_id' | 'is_test' | 'org_id'>,
): Promise<void> {
  const { tags, ...sections } = relations;
  const freeTxn = await transactionRepository.create({ status: 'on_quote', user_id: txn.user_id, is_test: txn.is_test ?? false } as InsertTransaction);

  // This copy bypasses createQuote (and its own free-quote discount clearing +
  // conditional price_per_person derivation), so both have to happen here:
  // clear the discount/service charge the source quote had, then recompute
  // price_per_person from the zeroed values — the inherited value was
  // computed WITH the source's discount/service charge and would otherwise
  // leak into the "free" copy.
  const freeQuoteFields = { ...quoteFields };
  clearFreeQuoteDiscountFields(freeQuoteFields);
  freeQuoteFields.price_per_person = calcPricePerPerson(
    freeQuoteFields.sales_price,
    freeQuoteFields.adult,
    freeQuoteFields.child,
    freeQuoteFields.discounts,
    freeQuoteFields.service_charge,
  );

  const freeQ = await newQuoteRepository.create({ ...freeQuoteFields, transaction_id: freeTxn.id, isFreeQuote: true, isQuoteCopy: false });
  await writeQuoteSections(freeQ.id, { ...sections, linkImagesToInventory: false });
  if (tags && Array.isArray(tags) && tags.length > 0) await tagService.addQuoteTags(freeQ.id, tags);
  // Tag the auto-generated free copy with the ORIGINAL transaction's org —
  // freeTxn itself is created without a scope and so has no org of its own.
  syncFreeQuoteEmbedding(freeQ.id, txn.org_id);
}

// Un-ticking "not for social" on an existing client quote (true -> false) must give it the
// free social copy a quote created with the box already unticked would have got. Runs after
// the update's section writes finished, so the copy reflects the quote as saved. Best-effort:
// the caller fires it off the request path and logs any error.
async function createFreeSocialCopyFromSavedQuote(quoteId: string): Promise<void> {
  const details = await newQuoteRepository.findWithDetails(quoteId);
  if (!details || details.isFreeQuote) return;
  const txn = await transactionRepository.findById(details.transaction_id);
  if (!txn || txn.is_test) return;
  const savedImages = await quoteImageRepository.getByQuoteId(quoteId);
  const imageUrls = savedImages.map((image) => image.url).filter((url): url is string => typeof url === "string" && url.length > 0);
  const { accepted: normalizedImages } = partitionAcceptableImageUrls(imageUrls);
  const { quoteFields, sections } = buildFreeSocialCopyInput(details, details, normalizedImages);
  await createFreeSocialCopy(
    quoteFields,
    sections,
    { user_id: txn.user_id, is_test: txn.is_test, org_id: txn.org_id },
  );
}

export const newQuoteService = {
  /** True/false when the quote that owns this child row is a free (social) quote or a deal quote; null when the child does not exist. */
  async isFreeQuoteOfChild(kind: QuoteChildKind, childId: string, orgId: string | null = null): Promise<boolean | null> {
    const quoteId = await newQuoteRepository.findChildQuoteId(kind, childId);
    return quoteId ? newQuoteService.isFreeQuote(quoteId, orgId) : null;
  },

  /** True for a social (free) quote; null when the quote does not exist. */
  async isFreeQuote(id: string, orgId: string | null = null): Promise<boolean | null> {
    // With an org, another organisation's quote looks exactly like a missing one (null), so the guard's
    // 403 (deal quote) versus pass-through 404 (missing) never reveals that a quote exists elsewhere.
    if (orgId) return newQuoteRepository.isFreeQuoteInOrg(id, orgId);
    const q = await newQuoteRepository.findById(id);
    return q ? q.isFreeQuote === true : null;
  },

  async listQuotes(scope: ScopeOrTrusted) {
    return newQuoteRepository.findAll(scope);
  },

  async listQuotesByTransaction(transactionId: string, scope: ScopeOrTrusted) {
    await assertTransactionInScope(transactionId, scope);
    return newQuoteRepository.findByTransactionId(transactionId, scope);
  },

  async listQuotesByStatus(status: Quote['quote_status'], scope: ScopeOrTrusted) {
    return newQuoteRepository.findByStatus(status, scope);
  },

  async listFreeQuotesPaginated(page: number = 0, pageSize: number = 12, scheduledOnly = false, scheduleFilter = "none", search = "", rangeStart = "", rangeEnd = "", scope: ScopeOrTrusted, unscheduledOnly = false, showOnPortal = false, portalStatus: PortalStatus = "all", tagNames: string[] = [], socialStatus?: SocialStatus, board?: FreeQuoteBoardFilters) {
    return newQuoteRepository.findFreeQuotesPaginated(page, pageSize, scheduledOnly, scheduleFilter, search, rangeStart, rangeEnd, scope, unscheduledOnly, showOnPortal, portalStatus, tagNames, socialStatus, board);
  },

  async getFreeQuoteStatusCounts(search: string = "", tagNames: string[] = [], scope: ScopeOrTrusted): Promise<SocialStatusCounts> {
    return newQuoteRepository.countFreeQuotesBySocialStatus(search, tagNames, scope);
  },

  /** The Social posts board's facets: every type tile in order, and the destinations busiest first. */
  async getFreeQuoteBoardFacets(query: FreeQuoteBoardQuery, scope: ScopeOrTrusted): Promise<SocialBoardFacets> {
    const counts = await newQuoteRepository.countFreeQuoteBoardFacets(query, scope);
    const types: SocialBoardFacets["types"] = COMMUNITY_REGION_KEYS.map((key) => ({ key, label: COMMUNITY_REGION_LABELS[key], count: counts.types[key] }));
    if (counts.types.other > 0 || query.board.types.includes("other")) {
      types.push({ key: "other", label: COMMUNITY_REGION_LABELS.other, count: counts.types.other });
    }
    // Picked places stay listed (with their count) even when they fall outside the busiest ones.
    const picked = new Set(query.board.dests.map((d) => d.trim().toLowerCase()));
    const sorted = withSelected(counts.dests, []);
    const listed = sorted.filter((d, i) => i < BOARD_DEST_LIMIT || picked.has(d.value.toLowerCase()));
    return { total: counts.total, statuses: counts.statuses, types, dests: withSelected(listed, query.board.dests, true) };
  },

  /** One free (social) quote as the board's card row; 404 when it is outside the caller's scope or not a live free quote. */
  async getFreeQuoteCard(id: string, scope: ScopeOrTrusted, options: { includeInactive?: boolean } = {}) {
    const card = await newQuoteRepository.findFreeQuoteCardById(id, scope, options);
    if (!card) throw new AppError("Quote not found", 404);
    return card;
  },

  async getQuoteById(id: string, scope: ScopeOrTrusted) {
    await assertQuoteInScope(id, scope);
    const q = await newQuoteRepository.findById(id);
    if (!q) throw new AppError("Quote not found", 404);
    return q;
  },

  async getQuoteWithDetails(id: string, scope: ScopeOrTrusted) {
    await assertQuoteInScope(id, scope);
    const q = await newQuoteRepository.findWithDetails(id);
    if (!q) throw new AppError("Quote not found", 404);
    const service_commission = await newQuoteRepository.getServiceCommission(id);
    const extras_total = await newQuoteRepository.getExtrasTotal(id);
    // Surface the customer-facing total (sales − discount + service charge) and a per-person
    // figure derived from it, so the detail page displays consistent values regardless of any
    // previously-stored price_per_person.
    // Readable but not editable = another shop's deal in the same organisation; the UI hides write controls.
    // A social media manager is read-only on deal quotes (it manages free / social quotes only), so for it
    // can_edit is false unless the quote is a free quote.
    const readOnlyForRole = (scope as Scope).orgRole === "social_media_manager" && !q.isFreeQuote;
    const can_edit = !readOnlyForRole && (await newQuoteRepository.quoteInScopeForWrite(id, scope));
    // The deal already has a booking (live, lost or cancelled; at most one per deal): the editor shows a
    // banner and converting this quote needs the agent's confirmation (it then becomes a separate deal).
    const dealBooking = q.transaction_id ? await bookingRepository.findByTransactionId(q.transaction_id) : undefined;
    return {
      ...q,
      can_edit,
      deal_booking: dealBooking
        ? {
            id: dealBooking.id,
            hays_ref: dealBooking.hays_ref,
            supplier_ref: dealBooking.supplier_ref,
            booking_status: dealBooking.booking_status ?? null,
            is_active: dealBooking.is_active !== false,
            // True when it is THIS quote that was converted into that booking.
            from_this_quote: dealBooking.quote_id === q.id,
          }
        : null,
      service_commission,
      extras_total,
      total_price: (calcTotalPrice(q.sales_price, q.discounts, q.service_charge) + extras_total).toFixed(2),
      // Includes extras not in the package, matching total_price (computed live, so stale saved figures don't show).
      price_per_person: pricePerPersonText({ salesPrice: q.sales_price, discounts: q.discounts, serviceCharge: q.service_charge, extrasTotal: extras_total, adults: q.adult, children: q.child }),
    };
  },

  async createQuote(data: CreateQuotePayload, scope: ScopeOrTrusted, options?: { skipOperatorCheck?: boolean; sourceQuoteId?: string; linkImagesToInventory?: boolean }) {
    assertValidStarRating(data.primaryAccommodation);
    (data.extraAccommodations ?? []).forEach((extra) => assertValidStarRating(extra as { star_rating?: unknown }));
    const {
      outboundFlight, inboundFlight, outboundConnectingLegs, inboundConnectingLegs, primaryAccommodation, images,
      transfers, carHires, attractionTickets, loungePasses, airportParkings, extraAccommodations,
      childAges,
      cruiseTitle, cruiseLine, shipName, cruiseDate, cabinType, cabinNumber, embarkation, debarkation, cruiseExtras, cruiseOnly, preCruiseStay, postCruiseStay, cruiseItinerary,
      // The accepted mark is only ever set through setAccepted, never on create.
      accepted_at: _ignoredAcceptedAt, accepted_by: _ignoredAcceptedBy,
      quote_sent_at: _ignoredSentAt, quote_sent_via: _ignoredSentVia, quote_token: _ignoredToken,
      ...quoteFields
    } = data;

    const cruiseData = buildCruiseData(data);

    // Unacceptable image strings (null, protocol-relative, bare www., a proxy URL for a private key) are dropped and
    // reported as skippedImageUrls rather than failing the whole create/copy. Done BEFORE any write.
    const { accepted: normalizedImages, dropped: skippedImageUrls } = partitionAcceptableImageUrls(images);

    await assertTransactionInScopeForWrite(quoteFields.transaction_id, scope);
    if (!options?.skipOperatorCheck) {
      // "Copy to client" from a social quote: the copy may keep the SOURCE quote's
      // operators even if the agency no longer lists them. Only operators the caller
      // adds on top are checked. The source must be in the caller's scope.
      let existing: () => Promise<string[]> = async () => [];
      const sourceQuoteId = options?.sourceQuoteId;
      if (sourceQuoteId) {
        await assertQuoteInScope(sourceQuoteId, scope);
        existing = () => newQuoteRepository.findTourOperatorIds(sourceQuoteId);
      }
      await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, data, existing);
    }

    const txn = await transactionRepository.findById(quoteFields.transaction_id);
    if (!txn) throw new AppError("Transaction not found", 404);
    if (scope.orgId && txn.org_id !== scope.orgId) {
      throw new AppError("Transaction not found", 404);
    }

    // A deal keeps exactly one main quote. A quote posted as main (isQuoteCopy false/absent):
    // - first quote on the deal: stays main;
    // - deal has a live main: stored as a copy (not refused);
    // - deal's main is lost/archived: the new quote becomes main and the dead one is demoted
    //   in the same repository transaction as the insert (the new row starts as a copy, so there
    //   is never a moment with two mains).
    // A free quote, or a quote the caller is creating already lost/archived, never takes over.
    const mayTakeOver = !quoteFields.isFreeQuote && quoteFields.quote_status !== 'lost' && quoteFields.quote_status !== 'archived';
    let deadPrimaryId: string | undefined;
    let deadPrimaryWasLost = false;
    if (!quoteFields.isQuoteCopy) {
      const existingPrimary = await newQuoteRepository.findCurrentPrimary(txn.id);
      if (existingPrimary) {
        quoteFields.isQuoteCopy = true;
        if (mayTakeOver && (existingPrimary.quote_status === 'lost' || existingPrimary.quote_status === 'archived')) {
          deadPrimaryId = existingPrimary.id;
          deadPrimaryWasLost = existingPrimary.quote_status === 'lost';
        }
      }
    }

    // A free quote never carries a discount or service charge — clear both
    // BEFORE the price_per_person derivation below reads them, so a computed
    // price never reflects a discount the free quote doesn't have.
    let freeQuoteDiscountCleared = false;
    if (quoteFields.isFreeQuote) {
      freeQuoteDiscountCleared = clearFreeQuoteDiscountFields(quoteFields);
    }

    // A caller-supplied price_per_person is normally trusted as-is (see the
    // fallback below). But if this is a free quote that actually HAD a
    // discount/service charge we just stripped, that supplied value was
    // computed WITH the discount and is now stale — force a recompute from
    // the undiscounted figures rather than persisting an inconsistent row.
    if (freeQuoteDiscountCleared) {
      quoteFields.price_per_person = calcPricePerPerson(quoteFields.sales_price, quoteFields.adult, quoteFields.child, quoteFields.discounts, quoteFields.service_charge);
    } else if (!quoteFields.price_per_person || quoteFields.price_per_person === "0.00" || quoteFields.price_per_person === "0") {
      quoteFields.price_per_person = calcPricePerPerson(quoteFields.sales_price, quoteFields.adult, quoteFields.child, quoteFields.discounts, quoteFields.service_charge);
    }

    // A new quote always starts as 'quoted' unless the caller explicitly set a valid status.
    if (!quoteFields.quote_status) {
      quoteFields.quote_status = 'quoted';
    }

    let q: Quote;
    if (deadPrimaryId) {
      // Insert + takeover in one repository transaction. A deal marked lost through the quote
      // (updateQuote) was also set inactive; a new main revives it, so it counts as active again.
      // Only 'lost' did that, and only an inactive deal needs the write. If a concurrent request
      // already replaced the dead main, the repository leaves this quote as a copy.
      ({ quote: q } = await newQuoteRepository.createReplacingDeadPrimary(
        quoteFields as InsertQuote,
        deadPrimaryId,
        deadPrimaryWasLost && txn.is_active === false ? txn.id : undefined,
      ));
    } else {
      q = await newQuoteRepository.create(quoteFields);
    }

    if (data.tags && Array.isArray(data.tags) && data.tags.length > 0) {
      await tagService.addQuoteTags(q.id, data.tags);
    }

    if (txn.status !== 'on_quote' && txn.status !== 'on_booking') {
      await transactionRepository.update(txn.id, { status: 'on_quote' });

      // Converting an enquiry into a quote: close out the enquiry's open tasks.
      // Best-effort — must never block quote creation.
      try {
        const enquiry = await enquiryTableRepository.findByTransactionId(txn.id);
        if (enquiry) {
          await taskService.completeByEntity("enquiry", enquiry.id);
        }
      } catch (err) {
        console.error('COMPLETE ENQUIRY TASKS (quote.service) - error:', err);
      }
    }

    await writeQuoteSections(q.id, {
      outboundFlight, inboundFlight, outboundConnectingLegs, inboundConnectingLegs,
      primaryAccommodation, transfers, carHires, attractionTickets, loungePasses,
      airportParkings, extraAccommodations, cruiseData, childAges,
      normalizedImages, lodgeId: quoteFields.lodge_id,
      linkImagesToInventory: options?.linkImagesToInventory,
    });

    if (quoteFields.isFreeQuote) {
      syncFreeQuoteEmbedding(q.id, txn.org_id);
    }

    if (!quoteFields.isFreeQuote && !txn.is_test && !quoteFields.not_for_social) {
      // Duplicating into a free social copy is best-effort and its result is never used by
      // the caller — run it off the request path instead of doubling create-quote latency.
      createFreeSocialCopy(
        quoteFields,
        {
          outboundFlight, inboundFlight, outboundConnectingLegs, inboundConnectingLegs,
          primaryAccommodation, transfers, carHires, attractionTickets, loungePasses,
          airportParkings, extraAccommodations, cruiseData, childAges,
          normalizedImages, tags: data.tags,
        },
        { user_id: txn.user_id, is_test: txn.is_test, org_id: txn.org_id },
      ).catch((err) => {
        console.error('FREE QUOTE (quote.service) - error:', err);
      });
    }

    if (primaryAccommodation?.accomodation_id) {
      resolveAndGenerateGuru(primaryAccommodation.accomodation_id as string, txn.user_id).catch((err) => {
        console.error('DESTINATION GURU auto-generate error:', err);
      });
    }

    activityLogService.recordEntity(scope, "quote.create", { type: "quote", id: q.id }, { summary: "Created a quote" });
    return { ...q, skippedImageUrls };
  },

  /**
   * A free (social) quote with no client. `options.linkImagesToInventory: false` keeps the quote's photos out of the shared
   * accommodation / lodge image libraries (a community copy's photos belong to that one quote).
   */
  async createSocialQuote(userId: string, data: SocialQuotePayload, scope: ScopeOrTrusted, options: { linkImagesToInventory?: boolean } = {}) {
    if ((data as any).not_for_social) {
      throw new AppError("Cannot create social post for a quote marked as not for social", 400);
    }
    // createQuote below runs with a trusted scope, so check the operators here.
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, data, async () => []);

    const txn = await transactionRepository.create(
      { status: 'on_quote', user_id: userId } as InsertTransaction,
      scope.orgId !== null ? scope : undefined,
    );
    return newQuoteService.createQuote({ ...data, transaction_id: txn.id, isFreeQuote: true } as CreateQuotePayload, { orgId: null }, { linkImagesToInventory: options.linkImagesToInventory });
  },

  /**
   * Makes a free quote created inactive (is_active false) live. A community copy is created inactive so the public website
   * and the board never see it before its stamped post exists; activating also (re)syncs its AI embedding, which an
   * inactive quote does not get.
   */
  async activateFreeQuote(id: string, scope: ScopeOrTrusted): Promise<void> {
    await assertQuoteInScopeForWrite(id, scope);
    const updated = await newQuoteRepository.update(id, { is_active: true });
    if (!updated) throw new AppError("Quote not found", 404);
    const txn = await transactionRepository.findById(updated.transaction_id);
    syncFreeQuoteEmbedding(id, txn?.org_id);
  },

  async duplicateQuote(sourceQuoteId: string, data: Partial<CreateQuotePayload>, scope: ScopeOrTrusted) {
    await assertQuoteInScopeForWrite(sourceQuoteId, scope);

    const sourceQuote = await newQuoteRepository.findById(sourceQuoteId);
    if (!sourceQuote) throw new AppError("Quote not found", 404);

    // A duplicate copies the source's operators (even ones the agency has since
    // removed). Only operators the caller NEWLY supplies in `data` are checked.
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, data, () => newQuoteRepository.findTourOperatorIds(sourceQuoteId));

    // The duplicate dialog seeds its form with the source's image URLs, so a
    // submitted `images` array is already the user's final gallery — kept
    // source images included, removed ones absent. Merging the source's images
    // back in would resurrect every removal, so the source gallery is only
    // cloned when the caller sent no `images` field at all.
    const sourceImages = await quoteImageRepository.getByQuoteId(sourceQuoteId);
    const sourceImageUrls = sourceImages.map((image) => image.url).filter((url): url is string => typeof url === "string" && url.length > 0);
    const images = Array.isArray(data.images)
      ? data.images.filter((url): url is string => typeof url === "string" && url.length > 0)
      : sourceImageUrls;

    const { id: _sourceId, date_created: _sourceCreatedAt, transaction_id: _ignoredTransactionId, quote_token: _ignoreToken, quote_sent_at: _ignoreSentAt, quote_sent_via: _ignoreSentVia, accepted_at: _ignoreAcceptedAt, accepted_by: _ignoreAcceptedBy, ...sourceInsertData } = sourceQuote;
    const sourceDetails = await newQuoteRepository.findWithDetails(sourceQuoteId);
    const sourceExtras = sourceDetails ? mapQuoteExtrasFromDetails(sourceDetails) : {};

    const payload: CreateQuotePayload = {
      ...(sourceInsertData as InsertQuote),
      ...(data as Partial<InsertQuote>),
      ...sourceExtras,
      transaction_id: sourceQuote.transaction_id,
      isQuoteCopy: true,
      // A duplicate is never primary and always starts as quoted.
      parent_quote_id: sourceQuoteId,
      quote_status: 'quoted',
      images,
      // Caller-supplied tags win, so a copy made through the quote dialog keeps
      // whatever the user edited there; otherwise inherit the source's.
      tags: data.tags ?? sourceDetails?.tags ?? [],
    };

    const newQuote = await newQuoteService.createQuote(payload, scope, { skipOperatorCheck: true });

    // The child count comes across via the quote columns, but the individual
    // child ages live in the passengers table — copy them from the source so
    // the duplicate keeps the same children.
    const childAges = sourceDetails ? mapChildAgesFromDetails(sourceDetails) : [];
    if (childAges.length > 0) {
      await newQuoteRepository.replaceChildPassengers(newQuote.id, "quote", childAges);
    }

    return newQuote;
  },

  async updateQuote(id: string, data: UpdateQuotePayload, scope: ScopeOrTrusted) {
    await assertQuoteInScopeForWrite(id, scope);
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, data, () => newQuoteRepository.findTourOperatorIds(id));

    const {
      outboundFlight, inboundFlight, outboundConnectingLegs, inboundConnectingLegs, primaryAccommodation,
      cruiseTitle, cruiseLine, shipName, cruiseDate, cabinType, cabinNumber,
      embarkation, debarkation, cruiseExtras, cruiseOnly, preCruiseStay, postCruiseStay, cruiseItinerary, lead_source, images, tags, childAges,
      transfers, carHires, attractionTickets, loungePasses, airportParkings, extraAccommodations, deletedImageIds,
      ...quoteFields
    } = data;

    // Strict on purpose: the edit dialog only ever sends images that are NEW in this save (typed links, direct uploads),
    // never the saved gallery, so a legacy value already stored cannot trip this. Checked BEFORE any write, so a bad
    // image (400) can never leave a half-applied save.
    const normalizedUpdateImages = images && images.length > 0 ? normalizeUniqueImageUrls(images) : [];
    assertValidStarRating(primaryAccommodation);
    (extraAccommodations ?? []).forEach((extra) => assertValidStarRating(extra as { star_rating?: unknown }));

    const cruiseData = buildCruiseData(data);

    const quoteData: Partial<InsertQuote> = {};
    const directFields: (keyof InsertQuote)[] = ['holiday_type_id', 'sales_price', 'package_commission', 'travel_date', 'discounts', 'service_charge', 'num_of_nights', 'pets', 'cottage_id', 'lodge_id', 'quote_type', 'deal_type', 'pre_booked_seats', 'flight_meals', 'infant', 'child', 'adult', 'title', 'price_per_person', 'lodge_type', 'transfer_type', 'quote_status', 'main_tour_operator_id', 'quote_ref', 'date_expiry', 'not_for_social'];
    for (const key of directFields) {
      if (key in quoteFields) (quoteData[key] as InsertQuote[typeof key]) = (quoteFields as Record<string, unknown>)[key] as InsertQuote[typeof key];
    }

    if ('date_expiry' in quoteData && quoteData.date_expiry) quoteData.date_expiry = new Date(quoteData.date_expiry as unknown as string);
    else if ('date_expiry' in quoteData && !quoteData.date_expiry) quoteData.date_expiry = null;

    // Defensively reject out-of-enum quote_status values before hitting the DB.
    const VALID_QUOTE_STATUSES = ['quoted', 'in_play', 'lost', 'archived'] as const;
    if ('quote_status' in quoteData && quoteData.quote_status !== undefined) {
      if (!VALID_QUOTE_STATUSES.includes(quoteData.quote_status as typeof VALID_QUOTE_STATUSES[number])) {
        throw new AppError(`Invalid quote_status '${quoteData.quote_status}'. Must be one of: ${VALID_QUOTE_STATUSES.join(', ')}`, 400);
      }
    }

    // Fetch the current row when needed for price calculation or to capture the
    // previous status (lost → active transitions) BEFORE writing.
    const isSettingLost = 'quote_status' in quoteData && quoteData.quote_status === 'lost';
    // Also read when setting lost, so only a move INTO lost is logged as deal.lost.
    const needsPrevStatus = 'quote_status' in quoteData;
    const needsPriceCalc = 'sales_price' in quoteData || 'adult' in quoteData || 'child' in quoteData || 'discounts' in quoteData || 'service_charge' in quoteData;

    let preUpdateRow: Quote | undefined;
    // not_for_social is read too, to spot the true -> false (un-ticked) transition.
    const needsPrevNotForSocial = 'not_for_social' in quoteData;
    if (needsPriceCalc || needsPrevStatus || needsPrevNotForSocial) {
      preUpdateRow = await newQuoteRepository.findById(id);
    }

    if (needsPriceCalc && preUpdateRow) {
      quoteData.price_per_person = calcPricePerPerson(quoteData.sales_price ?? preUpdateRow.sales_price, quoteData.adult ?? preUpdateRow.adult, quoteData.child ?? preUpdateRow.child, quoteData.discounts ?? preUpdateRow.discounts, quoteData.service_charge ?? preUpdateRow.service_charge);
    }

    // Marking a quote lost always succeeds — even the primary quote with active
    // sibling quotes. We simply set this quote to 'lost' (no sibling check).
    const prevStatus = preUpdateRow?.quote_status ?? null;

    let q;
    if (Object.keys(quoteData).length > 0) {
      q = await newQuoteRepository.update(id, quoteData);
      if (!q) throw new AppError("Quote not found", 404);
    } else {
      q = preUpdateRow ?? await newQuoteRepository.findById(id);
      if (!q) throw new AppError("Quote not found", 404);
    }

    // Logged only for what the Daily Brief counts as a lost deal: a main (not copy), non-free quote.
    const countsAsDealLost = !(preUpdateRow?.isQuoteCopy ?? q.isQuoteCopy) && !(preUpdateRow?.isFreeQuote ?? q.isFreeQuote);
    if (isSettingLost && prevStatus !== 'lost' && countsAsDealLost) {
      activityLogService.recordEntity(scope, "deal.lost", { type: "deal", id: q.transaction_id }, { summary: "Marked a deal as lost" });
    }

    if (quoteData.quote_status === 'lost' && q.transaction_id) {
      // NOTE(Phase 3): board visibility will derive from status; is_active toggling is kept for now.
      await newQuoteRepository.update(id, { is_active: false });
      // A transaction that has already progressed to a booking was WON — only this
      // quote lost. Leave the transaction active (same guard as enquiry delete).
      const txn = await transactionRepository.findById(q.transaction_id);
      if (txn?.status !== 'on_booking') {
        await transactionRepository.update(q.transaction_id, { is_active: false });
      }
    } else if (prevStatus === 'lost' && 'quote_status' in quoteData && quoteData.quote_status !== 'lost' && q.transaction_id) {
      // Quote is moving off lost — reactivate it.
      // Note: date_expiry is display-only; no forced bump needed here.
      await newQuoteRepository.update(id, { is_active: true });
      // Reactivate the transaction only when no other sibling quote is still lost.
      const lostSiblings = await newQuoteRepository.findLostSiblings(q.transaction_id, id);
      if (lostSiblings.length === 0) {
        await transactionRepository.update(q.transaction_id, { is_active: true });
      }
    }

    if (lead_source !== undefined && q.transaction_id) {
      await transactionRepository.update(q.transaction_id, { lead_source: lead_source as any });
    }

    // Deletions must finish BEFORE the images-add write below: quoteImageRepository.addImages
    // decides the new primary flag from the current "does this quote already have a primary
    // image" state, so removing an existing primary has to land first or the two writes can
    // race into either two primaries or zero. The deletions themselves are independent rows,
    // so they run concurrently among each other; reuse quoteImageService.deleteImage so the
    // reference-counted S3 cleanup (quote_images/accommodation_images/lodge_images/deal_images)
    // still applies.
    if (deletedImageIds && deletedImageIds.length > 0) {
      // Scope was checked at the top of updateQuote. Shared hotel-gallery images are skipped (never
      // deleted from a quote): they simply stay in the gallery.
      await Promise.all(deletedImageIds.map((imageId) => quoteImageService.removeOwnedImage(id, imageId)));
    }

    // Section writes below target distinct tables/rows and run concurrently — same
    // pattern as writeQuoteSections() above. The one ordering dependency kept is
    // per-direction: upsertFlightByType (leg_order = 0) isn't transactional
    // (select-then-insert), so each direction's leg-0 upsert stays ordered before
    // that same direction's connecting-leg replace. Outbound/inbound and every
    // other section never touch each other's rows, so they all run together.
    // Contract per section: absent = untouched; explicit null flight = delete every row of that
    // direction (leg 0 and connecting legs); connecting legs null / [] = delete the connecting legs.
    const outboundFlightChain = (async () => {
      if (outboundFlight === null) {
        await newQuoteRepository.deleteFlightsByType(id, "outbound");
        return;
      }
      if (outboundFlight) await newQuoteRepository.upsertFlightByType(id, "outbound", outboundFlight, 0);
      if (outboundConnectingLegs !== undefined) await newQuoteRepository.replaceConnectingLegs(id, "outbound", outboundConnectingLegs || []);
    })();

    const inboundFlightChain = (async () => {
      if (inboundFlight === null) {
        await newQuoteRepository.deleteFlightsByType(id, "inbound");
        return;
      }
      if (inboundFlight) await newQuoteRepository.upsertFlightByType(id, "inbound", inboundFlight, 0);
      if (inboundConnectingLegs !== undefined) await newQuoteRepository.replaceConnectingLegs(id, "inbound", inboundConnectingLegs || []);
    })();

    const writes: Promise<unknown>[] = [outboundFlightChain, inboundFlightChain];

    if (primaryAccommodation === null) writes.push(newQuoteRepository.deletePrimaryAccommodation(id));
    else if (primaryAccommodation) writes.push(newQuoteRepository.upsertPrimaryAccommodation(id, primaryAccommodation));
    if (transfers !== undefined) writes.push(newQuoteRepository.replaceTransfers(id, transfers));
    if (carHires !== undefined) writes.push(newQuoteRepository.replaceCarHires(id, carHires));
    if (attractionTickets !== undefined) writes.push(newQuoteRepository.replaceAttractionTickets(id, attractionTickets));
    if (loungePasses !== undefined) writes.push(newQuoteRepository.replaceLoungePasses(id, loungePasses));
    if (airportParkings !== undefined) writes.push(newQuoteRepository.replaceAirportParkings(id, airportParkings));
    if (extraAccommodations !== undefined) writes.push(newQuoteRepository.replaceExtraAccommodations(id, extraAccommodations));
    if (cruiseData) writes.push(saveQuoteCruise(id, cruiseData));
    if (childAges !== undefined) writes.push(newQuoteRepository.replaceChildPassengers(id, "quote", childAges));
    if (tags !== undefined) writes.push(tagService.updateQuoteTags(id, tags));

    if (normalizedUpdateImages.length > 0) {
      writes.push(quoteImageRepository.addImages(id, normalizedUpdateImages));
      if (primaryAccommodation?.accomodation_id) writes.push(newQuoteRepository.saveImagesToAccommodation(primaryAccommodation.accomodation_id as string, normalizedUpdateImages));
      // q is already resolved above (either from the update or the pre-fetch), so
      // reading q.lodge_id here is safe even though it now runs inside Promise.all.
      const lodgeId = (quoteData.lodge_id as string | undefined) || (q?.lodge_id as string | undefined);
      if (lodgeId) writes.push(newQuoteRepository.saveImagesToLodge(lodgeId, normalizedUpdateImages));
    }

    await Promise.all(writes);
    if ([transfers, carHires, attractionTickets, loungePasses, airportParkings, extraAccommodations].some((x) => x !== undefined)) {
      await refreshQuotePricePerPerson(id);
    }

    if (q.isFreeQuote) {
      const txn = await transactionRepository.findById(q.transaction_id);
      syncFreeQuoteEmbedding(id, txn?.org_id);
    }

    // Un-ticked not-for-social (true -> false) on a client quote: create its free social copy,
    // best-effort and off the request path, like createQuote does.
    if (quoteData.not_for_social === false && preUpdateRow?.not_for_social === true && !preUpdateRow.isFreeQuote) {
      createFreeSocialCopyFromSavedQuote(id).catch((err) => {
        console.error('FREE QUOTE (quote.service) - error creating free copy after un-ticking not_for_social:', err);
      });
    }

    // Skip the expensive multi-join findWithDetails() here — the controller just
    // forwards this return value in the response, and the only client consumer
    // (the quote edit dialog's update mutation) ignores the resolved data and
    // relies on its own query invalidation/refetch instead. Re-fetch the bare
    // row so the response still reflects the is_active/status writes above,
    // without paying for the full detail joins.
    activityLogService.recordEntity(scope, "quote.update", { type: "quote", id }, { summary: "Edited a quote" });
    return (await newQuoteRepository.findById(id)) ?? q;
  },

  /** Deleting a transaction's primary quote must never leave it with zero
   *  primaries. If the target is primary (isQuoteCopy=false) and the
   *  transaction still has other live (non-lost/archived, non-deleted)
   *  quotes, the caller must supply `newPrimaryQuoteId` naming one of them —
   *  it is promoted to primary (with a fresh 6-day expiry, same as
   *  setPrimaryQuote) and the old primary is soft-deleted, atomically, via
   *  newQuoteRepository.promoteSiblingAndRemove. A copy (isQuoteCopy=true)
   *  being deleted is unaffected by this guard. */
  async deleteQuote(id: string, scope: ScopeOrTrusted, newPrimaryQuoteId?: string) {
    await assertQuoteInScopeForWrite(id, scope);
    const existing = await newQuoteRepository.findById(id);
    if (!existing) throw new AppError("Quote not found", 404);

    if (existing.isQuoteCopy === false) {
      const siblingCount = await newQuoteRepository.countActiveSiblings(existing.transaction_id, id);
      if (siblingCount > 0) {
        if (!newPrimaryQuoteId) throw new AppError("NEW_PRIMARY_REQUIRED", 400);

        // Mirrors the same predicate in auditService.deleteQuote — keep them in
        // sync if either changes. findById already filters deleted_at at the DB
        // level, but the explicit check here makes the invariant visible at the
        // call site instead of relying on that filter implicitly (and matches
        // setPrimaryQuote's own explicit deleted_at guard above).
        const candidate = await newQuoteRepository.findById(newPrimaryQuoteId);
        const isValidSibling = !!candidate
          && !candidate.deleted_at
          && candidate.transaction_id === existing.transaction_id
          && candidate.id !== id
          && candidate.quote_status !== 'lost'
          && candidate.quote_status !== 'archived';
        if (!isValidSibling) throw new AppError("INVALID_NEW_PRIMARY", 400);

        const SIX_DAYS_MS = 6 * 24 * 60 * 60 * 1000;
        await newQuoteRepository.promoteSiblingAndRemove(newPrimaryQuoteId, id, new Date(Date.now() + SIX_DAYS_MS));
      } else {
        await newQuoteRepository.remove(id);
      }
    } else {
      await newQuoteRepository.remove(id);
    }

    if (existing.isFreeQuote) {
      removeFreeQuoteEmbedding(id);
    }
    // Deleting a quote: close out its open tasks so they don't linger pointing
    // at a deleted quote. Best-effort — must never block the delete.
    try {
      await taskService.completeByEntity("quote", id);
    } catch (err) {
      console.error('COMPLETE QUOTE TASKS (quote.service delete) - error:', err);
    }
    activityLogService.recordEntity(scope, "quote.delete", { type: "quote", id }, { summary: "Deleted a quote" });
  },

  /**
   * Manual "customer accepted" mark (or undo). Scope-checked like every other quote write.
   * Free (social) quotes can't be accepted. Marking an already-accepted quote keeps the
   * first stamp (date and user); clearing removes both. Returns the enriched detail row.
   */
  async setAccepted(id: string, accepted: boolean, userId: string, scope: ScopeOrTrusted) {
    await assertQuoteInScopeForWrite(id, scope);
    const existing = await newQuoteRepository.findById(id);
    if (!existing) throw new AppError("Quote not found", 404);
    if (existing.isFreeQuote) throw new AppError("Free quotes can't be accepted", 400);
    if (!(accepted && existing.accepted_at)) {
      const updated = await newQuoteRepository.setAccepted(id, accepted, userId);
      if (!updated) throw new AppError("Quote not found", 404);
    }
    return newQuoteService.getQuoteWithDetails(id, scope);
  },

  /** Reassign the primary quote for a transaction.
   *
   * The chosen quote (quoteId) becomes isQuoteCopy=false (primary) and the
   * previous primary becomes isQuoteCopy=true. The flip is done atomically in a
   * single DB transaction to preserve the "exactly one false per transaction" invariant.
   *
   * Throws AppError(404) if the quote is not found or not in scope.
   * Throws AppError(400) if the chosen quote is lost or deleted (cannot be primary).
   */
  async setPrimaryQuote(quoteId: string, scope: ScopeOrTrusted) {
    await assertQuoteInScopeForWrite(quoteId, scope);

    const chosenQuote = await newQuoteRepository.findById(quoteId);
    if (!chosenQuote) throw new AppError("Quote not found", 404);

    if (chosenQuote.quote_status === 'lost' || chosenQuote.quote_status === 'archived') {
      throw new AppError("A lost or archived quote cannot be made primary", 400);
    }
    if (chosenQuote.deleted_at) {
      throw new AppError("A deleted quote cannot be made primary", 400);
    }

    // If this quote is already primary there is nothing to do.
    if (chosenQuote.isQuoteCopy === false) {
      return chosenQuote;
    }

    // A freshly promoted primary gets a fresh 6-day expiry window.
    const SIX_DAYS_MS = 6 * 24 * 60 * 60 * 1000;
    const newExpiry = new Date(Date.now() + SIX_DAYS_MS);

    // Find the current primary to flip.
    const currentPrimary = await newQuoteRepository.findCurrentPrimary(chosenQuote.transaction_id, quoteId);
    if (!currentPrimary) {
      // No existing primary — just set the chosen quote directly.
      await newQuoteRepository.update(quoteId, { isQuoteCopy: false, date_expiry: newExpiry });
      return newQuoteRepository.findById(quoteId);
    }

    // Atomic flip: old primary → isQuoteCopy=true, chosen → isQuoteCopy=false (with a refreshed expiry).
    await newQuoteRepository.flipPrimary(quoteId, currentPrimary.id, newExpiry);
    return newQuoteRepository.findById(quoteId);
  },

  async addFlight(quoteId: string, data: Omit<InsertQuoteFlight, 'quote_id'>, scope: ScopeOrTrusted) {
    await assertQuoteInScopeForWrite(quoteId, scope);
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, data, async () => []);
    return newQuoteRepository.addFlight({ ...withoutProtectedKeys(data), quote_id: quoteId });
  },

  async updateFlight(quoteId: string, flightId: string, data: Partial<InsertQuoteFlight>, scope: ScopeOrTrusted) {
    await assertChildOfQuoteForWrite("flight", quoteId, flightId, scope);
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, data, async () => {
      const current = await newQuoteRepository.findFlightTourOperatorId(flightId);
      return current ? [current] : [];
    });
    return newQuoteRepository.updateFlight(flightId, withoutProtectedKeys(data));
  },

  async removeFlight(quoteId: string, flightId: string, scope: ScopeOrTrusted) {
    await assertChildOfQuoteForWrite("flight", quoteId, flightId, scope);
    await newQuoteRepository.removeFlight(flightId);
  },

  async addAccommodation(quoteId: string, data: Omit<InsertQuoteAccomodation, 'quote_id'>, scope: ScopeOrTrusted) {
    await assertQuoteInScopeForWrite(quoteId, scope);
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, data, async () => []);
    return newQuoteRepository.addAccommodation({ ...withoutProtectedKeys(data), quote_id: quoteId });
  },

  async updateAccommodation(quoteId: string, accommodationId: string, data: Partial<InsertQuoteAccomodation>, scope: ScopeOrTrusted) {
    await assertChildOfQuoteForWrite("accommodation", quoteId, accommodationId, scope);
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, data, async () => {
      const current = await newQuoteRepository.findAccommodationTourOperatorId(accommodationId);
      return current ? [current] : [];
    });
    return newQuoteRepository.updateAccommodation(accommodationId, withoutProtectedKeys(data));
  },

  async removeAccommodation(quoteId: string, accommodationId: string, scope: ScopeOrTrusted) {
    await assertChildOfQuoteForWrite("accommodation", quoteId, accommodationId, scope);
    await newQuoteRepository.removeAccommodation(accommodationId);
  },

  async addTransfer(quoteId: string, data: Omit<InsertQuoteTransfer, 'quote_id'>, scope: ScopeOrTrusted) {
    await assertQuoteInScopeForWrite(quoteId, scope);
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, data, async () => []);
    return newQuoteRepository.addTransfer({ ...withoutProtectedKeys(data), quote_id: quoteId });
  },

  async removeTransfer(quoteId: string, transferId: string, scope: ScopeOrTrusted) {
    await assertChildOfQuoteForWrite("transfer", quoteId, transferId, scope);
    await newQuoteRepository.removeTransfer(transferId);
  },

  async addPassenger(quoteId: string, data: Omit<InsertPassenger, 'quote_id'>, scope: ScopeOrTrusted) {
    await assertQuoteInScopeForWrite(quoteId, scope);
    return newQuoteRepository.addPassenger({ ...withoutProtectedKeys(data), quote_id: quoteId });
  },

  async removePassenger(quoteId: string, passengerId: string, scope: ScopeOrTrusted) {
    await assertChildOfQuoteForWrite("passenger", quoteId, passengerId, scope);
    await newQuoteRepository.removePassenger(passengerId);
  },

  async updateQuoteTags(quoteId: string, tagNames: string[], scope: ScopeOrTrusted) {
    await assertQuoteInScopeForWrite(quoteId, scope);
    await tagService.updateQuoteTags(quoteId, tagNames);
  },

  /** Remove one tag from this quote only. 404 outside scope or when the tag is not on the quote. */
  async detachQuoteTag(quoteId: string, tagId: string, scope: ScopeOrTrusted) {
    await assertQuoteInScopeForWrite(quoteId, scope);
    await tagService.detachQuoteTag(quoteId, tagId);
  },

  async getQuoteTags(quoteId: string, scope: ScopeOrTrusted) {
    await assertQuoteInScope(quoteId, scope);
    return tagService.getQuoteTags(quoteId);
  },

  async setPortalVisibility(id: string, showOnPortal: boolean, scope: ScopeOrTrusted) {
    await assertQuoteInScopeForWrite(id, scope);
    // A deal on the portal needs a share token: the one shared minting path (20 characters, checked unused).
    if (showOnPortal) await quotePublicRepository.setToken(id);
    await newQuoteRepository.setPortalVisibility(id, showOnPortal);
  },

  async setFeatured(id: string, isFeatured: boolean, scope: ScopeOrTrusted) {
    await assertQuoteInScopeForWrite(id, scope);
    await newQuoteRepository.setFeatured(id, isFeatured);
  },

  /**
   * The notification the portal-push endpoint broadcasts: headed with the deal's own agency name
   * (never a fixed brand; "Latest holiday deals" when the agency is unknown), with the deal title as the body.
   */
  async getPortalPushMessage(id: string, scope: ScopeOrTrusted): Promise<{ title: string; body: string; orgId: string | null }> {
    await assertQuoteInScope(id, scope);
    const row = await newQuoteRepository.findTitleAndPortalVisibilityById(id);
    if (!row) throw new AppError("Quote not found", 404);
    const agency = row.agencyName?.trim();
    return {
      title: agency ? `Latest Holiday Deals from ${agency}` : "Latest holiday deals",
      body: row.title || "Check out our latest travel deal!",
      orgId: row.orgId ?? null,
    };
  },

  /**
   * Pushes a deal to the portal customers of the deal's OWN agency and nobody else. The caller's own access to the quote
   * is checked first; a deal with no resolvable agency sends nothing (plain 400); only a deal that is LIVE on the portal
   * (the very rule the portal's deals list uses) may be pushed, so a customer's private quote title is never broadcast
   * (plain 400); and the same deal can be pushed once every 6 hours (429 saying when it can be sent again).
   */
  async sendPortalPush(id: string, scope: ScopeOrTrusted): Promise<number> {
    const message = await this.getPortalPushMessage(id, scope);
    if (!message.orgId) throw new AppError("This deal has no agency to notify", 400);
    if (!(await newQuoteRepository.isLivePortalDeal(id, message.orgId))) {
      throw new AppError("Only a deal that is live on the customer portal can be pushed. Publish it to the portal first.", 400);
    }
    const wait = portalPushCooldown.remainingMs(id);
    if (wait > 0) {
      throw new AppError(`This deal was already pushed to your customers. It can be sent again in ${describeWait(wait)}.`, 429);
    }
    // Reserved before sending so two clicks at once cannot both go out; given back if the send fails.
    portalPushCooldown.record(id);
    try {
      return await pushNotificationService.sendToOrg(message.orgId, { title: message.title, body: message.body, url: "/portal" });
    } catch (err) {
      portalPushCooldown.release(id);
      throw err;
    }
  },

  async getRecentClientEngagement(scope: ScopeOrTrusted, limit = 10, options: RecentEngagementOptions = {}) {
    const role = (scope as Scope).orgRole;
    const isManagerLevel = role === "platform_admin" || role === "org_admin" || role === "branch_manager";
    // mine=true narrows every role (managers/admins included) to their own
    // quotes; without it managers keep the org-wide view.
    const scopeUserId = (scope as Scope).userId;
    // Never widen: "mine" without an identifiable user must not fall back to org-wide.
    if (options.mine && !scopeUserId) throw new AppError("Unauthorized", 401);
    const userId = options.mine || !isManagerLevel ? scopeUserId : null;
    // "all" (or no period) = unfiltered; the rest are London-day ranges.
    const range = options.period && options.period !== "all" ? getLondonDayRange(options.period) : undefined;
    return newQuoteRepository.findRecentClientEngagement({
      scope,
      userId,
      limit,
      viewedFrom: range?.from,
      viewedBefore: range?.to,
    });
  },
};

