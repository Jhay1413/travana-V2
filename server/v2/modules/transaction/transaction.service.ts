import { transactionRepository } from "./transaction.repository";
import { enquiryTableRepository } from "../enquiry/enquiry.repository";
import { newQuoteRepository } from "../quote/quote.repository";
import { bookingRepository } from "../booking/booking.repository";
import { refreshBookingPricePerPerson, refreshQuotePricePerPerson } from "../quote/quote-price-per-person.service";
import { noteRepository } from "../note/note.repository";
import { taskService } from "../task/task.service";
import { activityLogService } from "../activity-log/activity-log.service";
import { recordCatalogueCreates } from "../../settings/catalogue-history/catalogue-history.record";
import { newQuoteService } from "../quote/quote.service";
import { referralService } from "../referral/referral.service";
import { vipEnrollmentService } from "../../../services/vipEnrollment.service";
import { walletService } from "../wallet/wallet.service";
import { neonClientRepository } from "../neon-client/neon-client.repository";
import { tourOperatorLinkService } from "../tour-operator/tour-operator-link.service";
import { withDbTransaction } from "../../config/database";
import { isellCatalogueService } from "../isell-catalogue/isell-catalogue.service";
import { AppError } from "../../utils/error-handler";
import { refuseDealWrite } from "../../utils/deal-access";
import { partitionAcceptableImageUrls } from "../../utils/image-storage";
import { normaliseNewHaysRef } from "../../utils/hays-ref";
import { checkStatusTransition } from "./transaction-status-transition";
import { branchService } from "../branch/branch.service";
import { branchMemberRepository } from "../branch-member/branch-member.repository";
import { branchRepository } from "../branch/branch.repository";
import type { Scope } from "../../utils/scope";
import { effectiveExpiry } from "../../utils/expiry";
import { sanitizeRichText } from "../../utils/sanitize-rich-text";
import type { PipelineCandidateItem, PipelineFilters, PipelineQuickCounts, PipelineSort } from "./transaction.types";
import type {
  InsertTransaction,
  InsertEnquiryTable,
  InsertQuote,
  InsertQuoteFlight,
  InsertQuoteAccomodation,
  InsertBooking,
  InsertBookingFlight,
  InsertBookingAccomodation,
  DealPriority,
} from "@shared/schema";

interface EnquiryPassenger {
  type: string;
  age?: number;
}

// The pipeline board renders four+ columns per load; running the future-deal
// activation UPDATE on every single one would be wasteful. Memoise process-wide
// so it fires at most once per 10 minutes, regardless of how many columns/pages
// are requested in that window.
// NB: this memo is per-process — in a multi-instance/horizontally-scaled
// deployment each instance runs the activation on its own 10-minute cadence
// (so it can still fire more often than once per 10 minutes cluster-wide).
// The underlying UPDATEs are idempotent (WHERE is_future_deal = TRUE AND
// future_deal_date <= CURRENT_DATE), so redundant runs are harmless, just
// slightly wasteful.
const FUTURE_DEAL_ACTIVATION_INTERVAL_MS = 10 * 60 * 1000;
let lastFutureDealActivationAt = 0;

async function activateDueFutureDealsOnce(): Promise<void> {
  const now = Date.now();
  if (now - lastFutureDealActivationAt < FUTURE_DEAL_ACTIVATION_INTERVAL_MS) return;
  lastFutureDealActivationAt = now;
  try {
    await Promise.all([
      enquiryTableRepository.activateDueFutureDeals(),
      newQuoteRepository.activateDueFutureDeals(),
    ]);
  } catch (err) {
    console.warn("Failed to activate due future deals (non-fatal):", err);
  }
}

interface CreateEnquiryPayload extends InsertEnquiryTable {
  destinations?: string[];
  resorts?: string[];
  accommodations?: string[];
  boardBases?: string[];
  departureAirports?: string[];
  passengers?: EnquiryPassenger[];
  notes?: string | string[];
  agent_id?: string | null;
}

interface QuoteRelationPayload extends InsertQuote {
  outboundFlight?: Partial<InsertQuoteFlight>;
  inboundFlight?: Partial<InsertQuoteFlight>;
  outboundConnectingLegs?: Partial<InsertQuoteFlight>[];
  inboundConnectingLegs?: Partial<InsertQuoteFlight>[];
  primaryAccommodation?: Partial<InsertQuoteAccomodation>;
  images?: string[];
  transfers?: Record<string, unknown>[];
  carHires?: Record<string, unknown>[];
  attractionTickets?: Record<string, unknown>[];
  loungePasses?: Record<string, unknown>[];
  airportParkings?: Record<string, unknown>[];
  extraAccommodations?: Record<string, unknown>[];
  childAges?: number[];
}

interface BookingRelationPayload extends InsertBooking {
  outboundFlight?: Partial<InsertBookingFlight>;
  inboundFlight?: Partial<InsertBookingFlight>;
  outboundConnectingLegs?: Partial<InsertBookingFlight>[];
  inboundConnectingLegs?: Partial<InsertBookingFlight>[];
  primaryAccommodation?: Partial<InsertBookingAccomodation>;
  images?: string[];
  transfers?: Record<string, unknown>[];
  carHires?: Record<string, unknown>[];
  attractionTickets?: Record<string, unknown>[];
  loungePasses?: Record<string, unknown>[];
  airportParkings?: Record<string, unknown>[];
  extraAccommodations?: Record<string, unknown>[];
  /** Hotels and resorts to add to the catalogue when this booking is saved (see isell-catalogue). */
  pendingCatalogue?: unknown;
}

function toDateOrNull(value: unknown): Date | null {
  if (value == null) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function convertFlightDates(flight: Record<string, unknown>): Record<string, unknown> {
  return {
    ...flight,
    departure_date_time: toDateOrNull(flight.departure_date_time),
    arrival_date_time: toDateOrNull(flight.arrival_date_time),
  };
}

function convertAccommodationDates(accom: Record<string, unknown>): Record<string, unknown> {
  return {
    ...accom,
    check_in_date_time: toDateOrNull(accom.check_in_date_time),
  };
}

function buildDateTimeFromParts(date: unknown, time: unknown): string | null {
  if (typeof date !== "string" || date.trim() === "") return null;
  if (typeof time === "string" && time.trim() !== "") return `${date}T${time}`;
  return date;
}

// Unacceptable image strings (null, protocol-relative, bare www., private proxy keys) are dropped and reported back
// as skippedImageUrls; they never fail the save.
function partitionImageUrls(images: string[] | undefined) {
  return partitionAcceptableImageUrls(images);
}

// Build the cruise persistence payload from a relation payload, or null when no
// cruise data is present (so non-cruise quotes/bookings never touch *_cruise).
function buildCruiseData(src: Record<string, unknown>): Record<string, unknown> | null {
  const { cruiseLine, shipName, cruiseTitle, cruiseDate, cabinType, cabinNumber, embarkation, debarkation, cruiseExtras, cruiseItinerary } = src;
  const hasCruise = !!(cruiseLine || shipName || cruiseTitle || cruiseDate || cabinType || cabinNumber || embarkation || debarkation || cruiseExtras || (Array.isArray(cruiseItinerary) && cruiseItinerary.length));
  if (!hasCruise) return null;
  return { cruiseTitle, cruiseLine, shipName, cruiseDate, cabinType, cabinNumber, embarkation, debarkation, cruiseExtras, cruiseItinerary, tourOperatorId: src.main_tour_operator_id ?? null };
}

function normalizeFlightInput(input: unknown): Partial<InsertQuoteFlight> {
  if (!input || typeof input !== "object") return {};
  const leg = input as Record<string, unknown>;

  const departureDateTime =
    (leg.departure_date_time as string | Date | null | undefined) ||
    (leg.departureDateTime as string | Date | null | undefined) ||
    buildDateTimeFromParts(leg.departDate, leg.departTime);
  const arrivalDateTime =
    (leg.arrival_date_time as string | Date | null | undefined) ||
    (leg.arrivalDateTime as string | Date | null | undefined) ||
    buildDateTimeFromParts(leg.arriveDate, leg.arriveTime);

  return {
    departing_airport_id: (leg.departing_airport_id as string | undefined) || (leg.departAirportId as string | undefined) || null,
    arrival_airport_id: (leg.arrival_airport_id as string | undefined) || (leg.arriveAirportId as string | undefined) || null,
    departure_date_time: toDateOrNull(departureDateTime),
    arrival_date_time: toDateOrNull(arrivalDateTime),
    flight_number: (leg.flight_number as string | undefined) || (leg.flightNumber as string | undefined) || null,
    is_included_in_package:
      typeof leg.is_included_in_package === "boolean"
        ? leg.is_included_in_package
        : typeof leg.isIncludedInPackage === "boolean"
          ? (leg.isIncludedInPackage as boolean)
          : true,
  };
}

// "Oldest activity" can't be pushed into SQL: last_activity_at is computed
// in JS during enrichment (transaction.repository.ts, enrichTransactionsLightweight —
// it derives from notes/tasks/enquiry/quote/booking timestamps, not a single
// column). Repository returns a capped, enriched candidate set for the column
// (uncapped total, capped fetch); this does the actual sort + page/limit slicing.
// The panel this feeds (Pipeline Live) only ever renders 8 cards and is scoped
// to the viewing agent's own deals (agentId = their userId), so 60 is a
// generous ceiling for that use case, not a general-purpose paginated listing.
const OLDEST_ACTIVITY_CANDIDATE_CAP = 60;

async function listPipelineByOldestActivity(
  scope: Scope,
  column: string,
  page: number,
  limit: number,
  agentId?: string,
  quoteStatusFilter?: string,
  branchId?: string,
  filters?: PipelineFilters,
) {
  const { items, total, totalValue, totalProfit } = await transactionRepository.findPipelineCandidates(
    scope,
    column,
    agentId,
    quoteStatusFilter,
    OLDEST_ACTIVITY_CANDIDATE_CAP,
    branchId,
    filters,
    page === 1,
  );

  // No activity at all (null/undefined last_activity_at) sorts first, then
  // ascending by last_activity_at — the deal that has gone longest without
  // activity leads the list.
  const sorted: PipelineCandidateItem[] = [...items].sort((a, b) => {
    const at = a.last_activity_at ? new Date(a.last_activity_at).getTime() : null;
    const bt = b.last_activity_at ? new Date(b.last_activity_at).getTime() : null;
    if (at === null && bt === null) return 0;
    if (at === null) return -1;
    if (bt === null) return 1;
    return at - bt;
  });

  // The cap bounds how far pagination can reach for this sort — pages beyond
  // the capped candidate set simply aren't available. `total` is reported as
  // the capped total (not the true DB count) so it stays consistent with what
  // pagination can actually serve for this sort — callers that page off of
  // `total`/`hasMore` (e.g. getNextPageParam) won't be told there's more than
  // there really is.
  const cappedTotal = Math.min(total, OLDEST_ACTIVITY_CANDIDATE_CAP);
  const start = (page - 1) * limit;
  const pageItems = sorted.slice(start, start + limit);

  return { items: pageItems, total: cappedTotal, page, hasMore: start + limit < cappedTotal, totalProfit, totalValue };
}

// Where a deal belongs after its owner changes. The new owner must be an active
// member of the caller's org. Non-admins may not hand a deal across the
// shop/homeworker boundary (400); admins may, and the deal (plus its tasks and
// tickets) is re-homed into the new owner's branch. Returns the branch to move to.
async function resolveOwnerBranch(
  newOwnerId: string,
  currentBranchId: string | null | undefined,
  scope: Scope,
): Promise<string | undefined> {
  const assignee = scope.orgId
    ? await branchMemberRepository.findActiveContextByUserIdInOrg(newOwnerId, scope.orgId)
    : await branchMemberRepository.findActiveContextByUserId(newOwnerId);
  if (!assignee) {
    if (scope.orgId) throw new AppError("New owner is not an active member of this organisation", 400);
    return undefined;
  }
  if (scope.orgRole === "org_admin" || scope.orgRole === "platform_admin") {
    return assignee.branchId !== currentBranchId ? assignee.branchId : undefined;
  }
  if ((scope.branchType === "homeworker") !== (assignee.branchType === "homeworker")) {
    throw new AppError("Deals cannot be reassigned across shop and homeworker branches", 400);
  }
  return undefined;
}

async function resolveCreateOwnerBranch(ownerId: string, scope: Scope, isAdmin: boolean): Promise<string | undefined> {
  const assignee = scope.orgId
    ? await branchMemberRepository.findActiveContextByUserIdInOrg(ownerId, scope.orgId)
    : await branchMemberRepository.findActiveContextByUserId(ownerId);
  if (!assignee) {
    if (scope.orgId) throw new AppError("New owner is not an active member of this organisation", 400);
    return undefined;
  }
  if (isAdmin) return assignee.branchId;
  if (assignee.branchId !== scope.branchId) {
    throw new AppError("The deal owner must be in your own shop", 400);
  }
  return assignee.branchId;
}

const UPDATABLE_DEAL_COLUMNS = ["status", "client_id", "user_id", "lead_source", "priority", "is_active", "is_test"] as const;
const NEW_DEAL_COLUMNS = ["client_id", "user_id", "lead_source", "priority", "is_active", "is_test"] as const;

/**
 * Tenancy and ownership of a NEW deal are decided here, never by the request body:
 *  - org_id is always the caller's org (a body org_id is ignored);
 *  - branch_id is the caller's own shop; only org admins may pick another branch, and only one of their own org
 *    (the same rule as updateTransaction); an agent or branch manager with no shop cannot create deals (403);
 *  - client_id must be a client the caller can see (their org and partition), else 404;
 *  - user_id must be an active member of the caller's org (and not across the shop/homeworker boundary).
 * Only the known deal columns are copied, so id / created_at / status cannot be injected.
 */
export async function prepareNewDeal(raw: Partial<InsertTransaction>, scope: Scope): Promise<InsertTransaction> {
  // A platform admin who is not impersonating an organisation has no org to create a deal in.
  if (!scope.orgId) throw new AppError("Select an organisation first", 400);
  const isAdmin = scope.orgRole === "org_admin" || scope.orgRole === "platform_admin";
  if (!isAdmin && (scope.orgRole === "agent" || scope.orgRole === "branch_manager") && !scope.branchId) {
    throw new AppError("You are not in a shop yet, so you cannot create deals. Ask an admin to add you to a shop.", 403);
  }

  const picked: Record<string, unknown> = {};
  for (const key of NEW_DEAL_COLUMNS) {
    // An empty string is an absent value (the validator already reads it that way); copying it raw would hit a uuid/enum column.
    if (raw[key] !== undefined && raw[key] !== "") picked[key] = raw[key];
  }
  // A missing or blank owner means "me" (the client page's wizard can send an empty user_id).
  let ownerId = typeof raw.user_id === "string" && raw.user_id.trim() ? raw.user_id : scope.userId;
  if (!ownerId) throw new AppError("user_id is required", 400);
  // A platform admin impersonating an org is on no roster there, so "me" cannot own a deal: use the org's default owner.
  if (scope.impersonating && ownerId === scope.userId) {
    const defaultOwner = await branchMemberRepository.findDefaultOwner(scope.orgId);
    if (!defaultOwner) {
      throw new AppError("This organisation has no active members to own the deal. Add a member to the organisation first.", 400);
    }
    ownerId = defaultOwner;
  }
  picked.user_id = ownerId;
  const data = picked as unknown as InsertTransaction;

  if (typeof raw.client_id === "string" && raw.client_id) {
    const client = await neonClientRepository.findByIdForDealCreate(raw.client_id, scope);
    if (!client) throw new AppError("Client not found", 404);
  }

  // The deal belongs to its OWNER's shop. Admins (and the webhook's system scope, which is an org admin) create
  // for anyone on the roster: the deal lands in the chosen branch, else the owner's own branch, else the caller's.
  // Agents and branch managers may only create for an owner who is in their own shop (400 otherwise).
  const ownerBranch = await resolveCreateOwnerBranch(ownerId, scope, isAdmin);

  let branchId: string | null = ownerBranch ?? scope.branchId;
  if (isAdmin && typeof raw.branch_id === "string" && raw.branch_id && scope.orgId) {
    if (!(await branchRepository.findById(raw.branch_id, scope.orgId))) {
      throw new AppError("Branch not found in this organisation", 400);
    }
    branchId = raw.branch_id;
  }

  return { ...data, org_id: scope.orgId ?? null, branch_id: branchId };
}

export const transactionService = {
  async listTransactions(
    scope: Scope,
    filters: {
      clientId?: string;
      agentId?: string;
      dateFrom?: Date;
      dateTo?: Date;
      branchOverride?: string;
    } = {},
  ) {
    return await transactionRepository.findAll(scope, filters);
  },

  async listTransactionsLightweight(scope: Scope) {
    return await transactionRepository.findAllLightweight(scope);
  },

  async listPipelineByStatus(scope: Scope, column: string, page: number, limit: number, agentId?: string, quoteStatusFilter?: string, sort?: PipelineSort, pinnedForUserId?: string, branchId?: string, filters?: PipelineFilters) {
    if (branchId) await branchService.assertBranchInOrg(branchId, scope.orgId || null);
    await activateDueFutureDealsOnce();
    if (sort === "oldest-activity") {
      return await listPipelineByOldestActivity(scope, column, page, limit, agentId, quoteStatusFilter, branchId, filters);
    }
    return await transactionRepository.findPipelineByStatus(scope, column, page, limit, agentId, quoteStatusFilter, sort, pinnedForUserId, branchId, filters);
  },

  // Chip counts over the open columns (enquiry + quoted + in_play), summed.
  async getPipelineCounts(scope: Scope, params: { agentId?: string; branchId?: string } & Omit<PipelineFilters, "quick">): Promise<PipelineQuickCounts> {
    const { agentId, branchId, ...filters } = params;
    if (branchId) await branchService.assertBranchInOrg(branchId, scope.orgId || null);
    await activateDueFutureDealsOnce();
    const rows = await transactionRepository.countPipelineQuickByColumn(scope, agentId, branchId, filters);
    return rows.reduce<PipelineQuickCounts>(
      (acc, r) => ({
        all: acc.all + r.all,
        due_today: acc.due_today + r.due_today,
        no_task: acc.no_task + r.no_task,
        quiet_7: acc.quiet_7 + r.quiet_7,
      }),
      { all: 0, due_today: 0, no_task: 0, quiet_7: 0 },
    );
  },

  async getTransactionById(id: string, scope: Scope) {
    const txn = await transactionRepository.findById(id, scope);
    if (!txn) throw new AppError("Transaction not found", 404);
    return txn;
  },

  async getTransactionWithDetails(id: string, scope: Scope) {
    const txn = await transactionRepository.findWithDetails(id, scope);
    if (!txn) throw new AppError("Transaction not found", 404);
    return txn;
  },

  async createTransaction(data: InsertTransaction, scope: Scope) {
    const txn = await transactionRepository.create(await prepareNewDeal(data, scope), scope);
    activityLogService.recordEntity(scope, "deal.create", { type: "deal", id: txn.id }, { summary: "Created a deal" });
    return txn;
  },

  async createTransactionWithEnquiry(rawTransactionData: InsertTransaction, enquiryData: CreateEnquiryPayload, scope: Scope, agentId?: string | null) {
    const transactionData = await prepareNewDeal(rawTransactionData, scope);
    const { destinations, resorts, accommodations, boardBases, departureAirports, passengers, notes, agent_id, ...enquiryFields } = enquiryData;

    const noteContents = notes
      ? (Array.isArray(notes) ? notes : [notes]).filter(Boolean)
      : [];
    const noteAgentId = agentId || agent_id || null;

    // One database transaction: if any insert fails nothing is stored.
    const created = await transactionRepository.createWithEnquiryAndChildren({
      transactionData,
      enquiryFields,
      // A non-array value was silently skipped before (the old `.length` checks), so keep skipping it.
      destinations: Array.isArray(destinations) ? destinations : undefined,
      resorts: Array.isArray(resorts) ? resorts : undefined,
      accommodations: Array.isArray(accommodations) ? accommodations : undefined,
      boardBases: Array.isArray(boardBases) ? boardBases : undefined,
      departureAirports: Array.isArray(departureAirports) ? departureAirports : undefined,
      passengers: Array.isArray(passengers) ? passengers.map((p) => ({ type: p.type, age: p.age ?? 0 })) : undefined,
      notes: noteContents.map((content) => ({ content: sanitizeRichText(String(content)), agent_id: noteAgentId })),
      scope,
    });
    activityLogService.recordEntity(scope, "deal.create", { type: "deal", id: created.transaction.id }, { summary: "Created a deal with an enquiry", metadata: { stage: "enquiry" } });
    activityLogService.recordEntity(scope, "enquiry.create", { type: "enquiry", id: created.enquiry.id }, { summary: "Created an enquiry" });
    return created;
  },

  async createTransactionWithQuote(rawTransactionData: InsertTransaction, rawQuoteData: QuoteRelationPayload, scope: Scope) {
    const transactionData = await prepareNewDeal(rawTransactionData, scope);
    // "Copy to client" from a social quote sends the source's id: its operators stay
    // allowed even if the agency no longer lists them. The key is STRIPPED here so it
    // never reaches the insert.
    const { source_quote_id: rawSourceId, ...quoteData } = rawQuoteData as QuoteRelationPayload & { source_quote_id?: unknown };
    const sourceQuoteId = typeof rawSourceId === "string" && rawSourceId ? rawSourceId : undefined;
    if (sourceQuoteId && !(await newQuoteRepository.quoteInScope(sourceQuoteId, scope))) {
      throw new AppError("Quote not found", 404);
    }
    // Operators must be in the caller's list BEFORE anything is written.
    await tourOperatorLinkService.assertPayloadOperatorsLinked(
      scope,
      quoteData,
      sourceQuoteId ? () => newQuoteRepository.findTourOperatorIds(sourceQuoteId) : async () => [],
    );
    const {
      outboundFlight, inboundFlight, outboundConnectingLegs, inboundConnectingLegs, primaryAccommodation, images,
      transfers, carHires, attractionTickets, loungePasses, airportParkings, extraAccommodations, childAges,
      ...quoteFields
    } = quoteData;
    const quoteDataRecord = quoteData as unknown as Record<string, unknown>;
    const imageParts = partitionImageUrls(images);

    const normalizedOutboundFlight = normalizeFlightInput(outboundFlight);
    const normalizedInboundFlight = normalizeFlightInput(inboundFlight);
    const outboundConnectingSource = Array.isArray(outboundConnectingLegs)
      ? outboundConnectingLegs
      : Array.isArray(quoteDataRecord.outbound_connecting_legs)
        ? (quoteDataRecord.outbound_connecting_legs as unknown[])
        : Array.isArray(quoteDataRecord.outboundConnecting)
          ? (quoteDataRecord.outboundConnecting as unknown[])
        : [];
    const inboundConnectingSource = Array.isArray(inboundConnectingLegs)
      ? inboundConnectingLegs
      : Array.isArray(quoteDataRecord.inbound_connecting_legs)
        ? (quoteDataRecord.inbound_connecting_legs as unknown[])
        : Array.isArray(quoteDataRecord.inboundConnecting)
          ? (quoteDataRecord.inboundConnecting as unknown[])
        : [];
    const normalizedOutboundConnecting = outboundConnectingSource.map(normalizeFlightInput);
    const normalizedInboundConnecting = inboundConnectingSource.map(normalizeFlightInput);

    const defaultExpiry = new Date();
    defaultExpiry.setDate(defaultExpiry.getDate() + 7);

    const quoteValues: Record<string, unknown> = {
      ...quoteFields,
      date_expiry: quoteFields.date_expiry ?? defaultExpiry,
    };
    if (quoteValues.date_expiry) quoteValues.date_expiry = toDateOrNull(quoteValues.date_expiry);
    if (quoteValues.deleted_at) quoteValues.deleted_at = toDateOrNull(quoteValues.deleted_at);

    const result = await transactionRepository.createWithQuoteAndChildren({
      transactionData,
      quoteFields: quoteValues as any,
      outboundFlight: normalizedOutboundFlight ? (convertFlightDates(normalizedOutboundFlight as Record<string, unknown>) as any) : null,
      inboundFlight: normalizedInboundFlight ? (convertFlightDates(normalizedInboundFlight as Record<string, unknown>) as any) : null,
      outboundConnectingLegs: normalizedOutboundConnecting.map((leg) => leg ? (convertFlightDates(leg as Record<string, unknown>) as any) : null).filter(Boolean) as any,
      inboundConnectingLegs: normalizedInboundConnecting.map((leg) => leg ? (convertFlightDates(leg as Record<string, unknown>) as any) : null).filter(Boolean) as any,
      primaryAccommodation: primaryAccommodation ? (convertAccommodationDates(primaryAccommodation) as any) : null,
      images: imageParts.accepted,
      scope,
    });

    const mainQuoteId = result.quote.id;
    if (transfers !== undefined) await newQuoteRepository.replaceTransfers(mainQuoteId, transfers);
    if (carHires !== undefined) await newQuoteRepository.replaceCarHires(mainQuoteId, carHires);
    if (attractionTickets !== undefined) await newQuoteRepository.replaceAttractionTickets(mainQuoteId, attractionTickets);
    if (loungePasses !== undefined) await newQuoteRepository.replaceLoungePasses(mainQuoteId, loungePasses);
    if (airportParkings !== undefined) await newQuoteRepository.replaceAirportParkings(mainQuoteId, airportParkings);
    if (extraAccommodations !== undefined) await newQuoteRepository.replaceExtraAccommodations(mainQuoteId, extraAccommodations);
    if ([transfers, carHires, attractionTickets, loungePasses, airportParkings, extraAccommodations].some((x) => x !== undefined)) {
      await refreshQuotePricePerPerson(mainQuoteId);
    }
    const cruiseDataQ = buildCruiseData(quoteDataRecord);
    if (cruiseDataQ) recordCatalogueCreates("cruise-extras", (await newQuoteRepository.upsertCruise(mainQuoteId, cruiseDataQ)) ?? []);
    // Same child-passenger write as the add-quote-to-existing-deal / enquiry-to-quote paths.
    if (childAges !== undefined) await newQuoteRepository.replaceChildPassengers(mainQuoteId, "quote", childAges);

    const { transaction: mainTxn } = result;
    if (!(quoteFields as any).not_for_social && !transactionData.is_test) {
      try {
        const freeTxn = await transactionRepository.create({ status: 'on_quote', user_id: mainTxn.user_id } as InsertTransaction, scope);
        await newQuoteService.createQuote({
          ...quoteFields,
          transaction_id: freeTxn.id,
          isFreeQuote: true,
          isQuoteCopy: false,
          outboundFlight: normalizedOutboundFlight,
          inboundFlight: normalizedInboundFlight,
          outboundConnectingLegs: normalizedOutboundConnecting,
          inboundConnectingLegs: normalizedInboundConnecting,
          primaryAccommodation: primaryAccommodation || undefined,
          images: imageParts.accepted,
          transfers,
          carHires,
          attractionTickets,
          loungePasses,
          airportParkings,
          extraAccommodations,
          childAges,
        } as any, { orgId: null });
      } catch (err) {
        console.error('FREE QUOTE - error creating free quote:', err);
      }
    }

    activityLogService.recordEntity(scope, "deal.create", { type: "deal", id: mainTxn.id }, { summary: "Created a deal with a quote", metadata: { stage: "quote" } });
    activityLogService.recordEntity(scope, "quote.create", { type: "quote", id: mainQuoteId }, { summary: "Created a quote" });
    return { ...result, skippedImageUrls: imageParts.dropped };
  },

  async createTransactionWithBooking(rawTransactionData: InsertTransaction, rawBookingData: BookingRelationPayload, scope: Scope) {
    const transactionData = await prepareNewDeal(rawTransactionData, scope);
    // A non-empty HAYS Ref must be in the HAY- format (saved canonical); blank stays allowed.
    const haysRef = normaliseNewHaysRef(rawBookingData.hays_ref);
    const bookingData = haysRef ? { ...rawBookingData, hays_ref: haysRef } : rawBookingData;
    // Operators must be in the caller's list BEFORE anything is written.
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, bookingData, async () => []);
    const {
      outboundFlight, inboundFlight, outboundConnectingLegs, inboundConnectingLegs, primaryAccommodation, images,
      transfers, carHires, attractionTickets, loungePasses, airportParkings, extraAccommodations, pendingCatalogue,
      ...bookingFields
    } = bookingData;
    const bookingDataRecord = bookingData as unknown as Record<string, unknown>;
    const imageParts = partitionImageUrls(images);

    const normalizedOutboundFlight = normalizeFlightInput(outboundFlight);
    const normalizedInboundFlight = normalizeFlightInput(inboundFlight);
    const outboundConnectingSource = Array.isArray(outboundConnectingLegs) ? outboundConnectingLegs : Array.isArray(bookingDataRecord.outbound_connecting_legs) ? (bookingDataRecord.outbound_connecting_legs as unknown[]) : Array.isArray(bookingDataRecord.outboundConnecting) ? (bookingDataRecord.outboundConnecting as unknown[]) : [];
    const inboundConnectingSource = Array.isArray(inboundConnectingLegs) ? inboundConnectingLegs : Array.isArray(bookingDataRecord.inbound_connecting_legs) ? (bookingDataRecord.inbound_connecting_legs as unknown[]) : Array.isArray(bookingDataRecord.inboundConnecting) ? (bookingDataRecord.inboundConnecting as unknown[]) : [];
    const normalizedOutboundConnecting = outboundConnectingSource.map(normalizeFlightInput);
    const normalizedInboundConnecting = inboundConnectingSource.map(normalizeFlightInput);

    const bookingValues: Record<string, unknown> = { ...bookingFields };
    if (bookingValues.deleted_at) bookingValues.deleted_at = toDateOrNull(bookingValues.deleted_at);

    // The booking, its rows and any hotel or resort added from iSell are ONE transaction: if anything fails nothing is kept.
    const result = await withDbTransaction(async () => {
      const resolved = await isellCatalogueService.resolve(scope, { pendingCatalogue, primaryAccommodation: primaryAccommodation as Record<string, unknown> | undefined, extraAccommodations });
      const created = await transactionRepository.createWithBookingAndChildren({
        transactionData,
        bookingFields: bookingValues as any,
        outboundFlight: normalizedOutboundFlight ? (convertFlightDates(normalizedOutboundFlight as Record<string, unknown>) as any) : null,
        inboundFlight: normalizedInboundFlight ? (convertFlightDates(normalizedInboundFlight as Record<string, unknown>) as any) : null,
        outboundConnectingLegs: normalizedOutboundConnecting.map((leg) => leg ? (convertFlightDates(leg as Record<string, unknown>) as any) : null).filter(Boolean) as any,
        inboundConnectingLegs: normalizedInboundConnecting.map((leg) => leg ? (convertFlightDates(leg as Record<string, unknown>) as any) : null).filter(Boolean) as any,
        primaryAccommodation: resolved.primaryAccommodation ? (convertAccommodationDates(resolved.primaryAccommodation as Partial<InsertBookingAccomodation>) as any) : null,
        images: imageParts.accepted,
        scope,
      });

      const bookingId = created.booking.id;
      if (transfers?.length) {
        for (const t of transfers) {
          await bookingRepository.addTransfer({
            booking_id: bookingId,
            booking_ref: (t.booking_ref as string) || null,
            tour_operator_id: (t.tour_operator_id as string) || null,
            pick_up_location: (t.pick_up_location as string) || null,
            drop_off_location: (t.drop_off_location as string) || null,
            pick_up_time: toDateOrNull(t.pick_up_time),
            drop_off_time: toDateOrNull(t.drop_off_time),
            note: (t.note as string) || null,
            cost: t.cost != null ? String(t.cost) : null,
            commission: t.commission != null ? String(t.commission) : null,
            is_included_in_package: (t.is_included_in_package as boolean) ?? true,
          } as import("@shared/schema").InsertBookingTransfer);
        }
      }
      if (carHires?.length) {
        for (const c of carHires) {
          await bookingRepository.addCarHire({
            booking_id: bookingId,
            booking_ref: (c.booking_ref as string) || null,
            tour_operator_id: (c.tour_operator_id as string) || null,
            pick_up_location: (c.pick_up_location as string) || null,
            drop_off_location: (c.drop_off_location as string) || null,
            pick_up_time: toDateOrNull(c.pick_up_time),
            drop_off_time: toDateOrNull(c.drop_off_time),
            no_of_days: (c.no_of_days as number) ?? 1,
            driver_age: (c.driver_age as number) ?? 25,
            cost: c.cost != null ? String(c.cost) : null,
            commission: c.commission != null ? String(c.commission) : null,
            is_included_in_package: (c.is_included_in_package as boolean) ?? true,
          } as import("@shared/schema").InsertBookingCarHire);
        }
      }
      if (attractionTickets?.length) {
        for (const t of attractionTickets) {
          await bookingRepository.addAttractionTicket({
            booking_id: bookingId,
            booking_ref: (t.booking_ref as string) || null,
            tour_operator_id: (t.tour_operator_id as string) || null,
            ticket_type: (t.ticket_type as string) || null,
            date_of_visit: toDateOrNull(t.date_of_visit),
            number_of_tickets: (t.number_of_tickets as number) ?? 1,
            cost: t.cost != null ? String(t.cost) : null,
            commission: t.commission != null ? String(t.commission) : null,
            is_included_in_package: (t.is_included_in_package as boolean) ?? true,
          } as import("@shared/schema").InsertBookingAttractionTicket);
        }
      }
      if (loungePasses?.length) {
        for (const p of loungePasses) {
          await bookingRepository.addLoungePass({
            booking_id: bookingId,
            booking_ref: (p.booking_ref as string) || null,
            tour_operator_id: (p.tour_operator_id as string) || null,
            airport_id: (p.airport_id as string) || null,
            terminal: (p.terminal as string) || null,
            date_of_usage: toDateOrNull(p.date_of_usage),
            note: (p.note as string) || null,
            cost: p.cost != null ? String(p.cost) : null,
            commission: p.commission != null ? String(p.commission) : null,
            is_included_in_package: (p.is_included_in_package as boolean) ?? true,
          } as import("@shared/schema").InsertBookingLoungePass);
        }
      }
      if (airportParkings?.length) {
        for (const p of airportParkings) {
          await bookingRepository.addAirportParking({
            booking_id: bookingId,
            booking_ref: (p.booking_ref as string) || null,
            tour_operator_id: (p.tour_operator_id as string) || null,
            airport_id: (p.airport_id as string) || null,
            parking_type: (p.parking_type as string) || null,
            parking_date: toDateOrNull(p.parking_date),
            car_make: (p.car_make as string) || null,
            car_model: (p.car_model as string) || null,
            colour: (p.colour as string) || null,
            car_reg_number: (p.car_reg_number as string) || null,
            duration: (p.duration as string) || null,
            cost: p.cost != null ? String(p.cost) : null,
            commission: p.commission != null ? String(p.commission) : null,
            is_included_in_package: (p.is_included_in_package as boolean) ?? true,
          } as import("@shared/schema").InsertBookingAirportParking);
        }
      }
      if (resolved.extraAccommodations?.length) {
        for (const a of resolved.extraAccommodations) {
          await bookingRepository.addAccommodation({
            booking_id: bookingId,
            booking_ref: (a.booking_ref as string) || null,
            tour_operator_id: (a.tour_operator_id as string) || null,
            accomodation_id: (a.accomodation_id as string) || null,
            board_basis_id: (a.board_basis_id as string) || null,
            room_type: (a.room_type as string) || null,
            check_in_date_time: toDateOrNull(a.check_in_date_time),
            no_of_nights: (a.no_of_nights as number) ?? 0,
            cost: a.cost != null ? String(a.cost) : null,
            commission: a.commission != null ? String(a.commission) : null,
            is_included_in_package: (a.is_included_in_package as boolean) ?? true,
            is_primary: false,
          } as import("@shared/schema").InsertBookingAccomodation);
        }
      }

      if ([transfers, carHires, attractionTickets, loungePasses, airportParkings, resolved.extraAccommodations].some((x) => x?.length)) {
        await refreshBookingPricePerPerson(bookingId);
      }
      return created;
    });
    const bookingId = result.booking.id;
    const cruiseDataB = buildCruiseData(bookingDataRecord);
    if (cruiseDataB) recordCatalogueCreates("cruise-extras", (await bookingRepository.upsertCruise(bookingId, cruiseDataB)) ?? []);

    const walletCreditAmount = parseFloat(String(bookingFields.wallet_credit ?? 0)) || 0;
    if (walletCreditAmount > 0 && result.transaction.client_id) {
      await walletService.applyBookingCredit(result.transaction.client_id, result.booking.id, walletCreditAmount, scope);
    }

    if (result.transaction.client_id) {
      try {
        const client = await neonClientRepository.findByIdForDealCreate(result.transaction.client_id, scope);
        await vipEnrollmentService.enrollClient(result.transaction.client_id);

        await referralService.ensureReferralForBooking({
          client,
          booking: result.booking,
          transactionId: result.transaction.id,
        });

        const bookingCount = await bookingRepository.countByClientId(result.transaction.client_id);
        if (bookingCount >= 3) {
          await neonClientRepository.update(result.transaction.client_id, { badge: 'VIP Client' });
        }
      } catch (err) {
        console.error("Post-booking referral/VIP error (non-fatal):", err);
      }
    }

    activityLogService.recordEntity(scope, "deal.create", { type: "deal", id: result.transaction.id }, { summary: "Created a deal with a booking", metadata: { stage: "booking" } });
    activityLogService.recordEntity(scope, "booking.create", { type: "booking", id: bookingId }, { summary: "Created a booking" });
    return { ...result, skippedImageUrls: imageParts.dropped };
  },

  async updateTransaction(id: string, data: Partial<InsertTransaction>, scope: Scope) {
    const oldTxn = await transactionRepository.findById(id, scope);
    if (!oldTxn) throw new AppError("Transaction not found", 404);

    if (data.status !== undefined && data.status !== oldTxn.status) {
      const [quotes, booking] = await Promise.all([
        newQuoteRepository.findByTransactionId(id, { orgId: null }),
        bookingRepository.findByTransactionId(id),
      ]);
      const verdict = checkStatusTransition(oldTxn.status, data.status, {
        // Only what the Quoted / In play columns count: not copies, free quotes or lost bookings.
        hasQuote: quotes.some((q) => !q.isQuoteCopy && !q.isFreeQuote),
        hasBooking: !!booking && booking.booking_status !== "LOST",
      });
      if (!verdict.ok) throw new AppError(verdict.message, 400);
    }

    // Tenancy fields are not request-controlled: org_id never; branch_id only for
    // admins, and only to a branch of their own org. Only the deal's own columns are copied (id, created_at ...
    // can never be set from a body), and a client change must stay inside the caller's org and partition.
    const { branch_id: requestedBranch } = data;
    const rest: Partial<InsertTransaction> = {};
    for (const key of UPDATABLE_DEAL_COLUMNS) {
      if (data[key] !== undefined) Object.assign(rest, { [key]: data[key] });
    }
    if (rest.client_id && rest.client_id !== oldTxn.client_id) {
      if (!(await neonClientRepository.findById(rest.client_id, scope))) throw new AppError("Client not found", 404);
    }
    const isAdmin = scope.orgRole === "org_admin" || scope.orgRole === "platform_admin";
    let patch: Partial<InsertTransaction> = rest;
    if (isAdmin && requestedBranch && scope.orgId) {
      if (!(await branchRepository.findById(requestedBranch, scope.orgId))) {
        throw new AppError("Branch not found in this organisation", 400);
      }
      patch = { ...rest, branch_id: requestedBranch };
    }

    // Changing the owner can move the deal across the shop/homeworker partition.
    let rehomeTo: string | undefined;
    if (patch.user_id && patch.user_id !== oldTxn.user_id) {
      rehomeTo = await resolveOwnerBranch(patch.user_id, oldTxn.branch_id, scope);
    }
    const txn = rehomeTo
      ? await transactionRepository.updateAndRehome(id, patch, scope, rehomeTo)
      : await transactionRepository.update(id, patch, scope);
    // oldTxn was readable, so a miss here is the shop-pinned write scope: another shop's deal (403).
    if (!txn) refuseDealWrite(true, "Transaction not found");

    if (data.user_id && data.user_id !== oldTxn.user_id) {
      const quotes = await newQuoteRepository.findByTransactionId(id, { orgId: null });
      const bookings = await bookingRepository.findByTransactionId(id);
      const enquiries = await enquiryTableRepository.findByTransactionId(id);

      const bookingList = bookings ? [bookings] : [];
      const enquiryList = enquiries ? [enquiries] : [];

      for (const q of quotes) {
        await taskService.reassignByEntity("quote", q.id, data.user_id);
      }
      for (const b of bookingList) {
        await taskService.reassignByEntity("booking", b.id, data.user_id);
      }
      for (const e of enquiryList) {
        await taskService.reassignByEntity("enquiry", e.id, data.user_id);
      }
    }

    if (data.user_id && data.user_id !== oldTxn.user_id) {
      activityLogService.recordEntity(scope, "deal.reassign", { type: "deal", id }, { summary: "Reassigned a deal", metadata: { fromUserId: oldTxn.user_id, toUserId: data.user_id } });
    }
    const editedFields = Object.keys(patch).filter((k) => k !== "user_id");
    if (editedFields.length > 0) activityLogService.recordEntity(scope, "deal.update", { type: "deal", id }, { summary: "Edited a deal", metadata: { fields: editedFields } });

    return txn;
  },

  async deleteTransaction(id: string, scope: Scope) {
    const removed = await transactionRepository.remove(id, scope);
    if (!removed) refuseDealWrite(!!(await transactionRepository.findById(id, scope)), "Transaction not found");
    activityLogService.recordEntity(scope, "deal.delete", { type: "deal", id }, { summary: "Deleted a deal" });
  },

  async updatePriority(id: string, priority: DealPriority, scope: Scope) {
    const txn = await transactionRepository.update(id, { priority }, scope);
    if (!txn) refuseDealWrite(!!(await transactionRepository.findById(id, scope)), "Transaction not found");
    activityLogService.recordEntity(scope, "deal.update", { type: "deal", id }, { summary: "Changed a deal priority", metadata: { fields: ["priority"] } });
    return txn;
  },

  async setFutureDeal(id: string, futureDealDate: string | null, scope: Scope) {
    // Branch-pinned scope check — same as updatePriority/updateTransaction's
    // path through transactionRepository.update — so this endpoint is no
    // looser than the others (findById alone is org-only, not branch-pinned).
    const txn = await transactionRepository.findByIdScopedForWrite(id, scope);
    if (!txn) refuseDealWrite(!!(await transactionRepository.findById(id, scope)), "Transaction not found");
    if (txn.status === "on_booking") {
      throw new AppError("A booking cannot be marked as a future deal", 400);
    }

    const isFutureDeal = futureDealDate !== null;

    // Single atomic write (enquiry or quotes, depending on status) that also
    // bumps a stale/missing expiry when the deal is returning to the pipeline.
    const affected = await transactionRepository.applyFutureDeal(id, txn.status ?? "", futureDealDate);
    if (affected === 0) {
      throw new AppError("Enquiry or quote not found for this transaction", 404);
    }

    activityLogService.recordEntity(scope, "deal.update", { type: "deal", id }, { summary: isFutureDeal ? "Marked a deal as a future deal" : "Took a deal off future deals", metadata: { fields: ["future_deal"] } });
    return { id, is_future_deal: isFutureDeal, future_deal_date: futureDealDate };
  },

  async setLost(id: string, lost: boolean, scope: Scope) {
    // Branch-pinned scope check — see setFutureDeal above.
    const txn = await transactionRepository.findByIdScopedForWrite(id, scope);
    if (!txn) refuseDealWrite(!!(await transactionRepository.findById(id, scope)), "Transaction not found");
    if (txn.status === "on_booking") {
      throw new AppError("A booking cannot be marked lost via this endpoint", 400);
    }

    // Single atomic write (enquiry or quotes, depending on status) that also
    // bumps a stale/missing expiry when the deal is being restored (lost === false).
    const wasLost = lost ? await transactionRepository.isLost(id, txn.status ?? "") : false;
    const affected = await transactionRepository.applyLost(id, txn.status ?? "", lost);
    if (affected === 0) {
      throw new AppError("Enquiry or quote not found for this transaction", 404);
    }

    if (lost && wasLost) return { id, lost };
    if (lost) activityLogService.recordEntity(scope, "deal.lost", { type: "deal", id }, { summary: "Marked a deal as lost" });
    else activityLogService.recordEntity(scope, "deal.update", { type: "deal", id }, { summary: "Restored a lost deal", metadata: { fields: ["lost"] } });
    return { id, lost };
  },

  async getStats(scope: Scope) {
    return await transactionRepository.getStats(scope);
  },

  async getExpiringQuotes(scope: Scope, agentId?: string) {
    const now = new Date();
    const rows = await transactionRepository.findExpiringQuotes(scope, agentId);
    return rows.map(r => {
      const expiryDate = effectiveExpiry(r.dateExpiry, r.dateCreated);
      const status: "expired" | "near_expiry" = expiryDate < now ? "expired" : "near_expiry";
      const clientName = [
        r.clientTitle && r.clientTitle !== "NULL" ? r.clientTitle : null,
        r.clientFirstName,
        r.clientSurename,
      ].filter(Boolean).join(" ") || "Unknown Client";
      return {
        id: r.quoteId,
        clientId: r.clientId,
        clientName,
        salesPrice: r.salesPrice,
        dateCreated: r.dateCreated,
        dateExpiry: r.dateExpiry,
        expiryDate: expiryDate.toISOString(),
        status,
        transactionId: r.transactionId,
      };
    });
  },
};
