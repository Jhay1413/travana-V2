import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import { HAYS_REF_MESSAGE, normaliseHaysRef } from "@shared/booking-refs";
import { ISELL_ERROR_CODES } from "@shared/isell-check/isell-check.contract";
import {
  ISELL_IMPORT_ERROR_CODES,
  ISELL_IMPORT_LIMITS,
  ISELL_IMPORT_MESSAGES,
  ISELL_IMPORT_ROLES,
  type IsellImportClientCandidate,
  type IsellImportCode,
  type IsellImportDetail,
  type IsellImportFailureCode,
  type IsellImportProblemCode,
  type IsellImportResolveInput,
  type IsellImportReview,
  type IsellImportView,
} from "@shared/isell-import/isell-import.contract";
import type { IsellImportAvailability, IsellImportPreview } from "@shared/isell-import/isell-import-preview.contract";
import type { IsellOverview } from "@shared/isell-import/isell-overview.contract";
import { normalizePhoneNumber, PHONE_ERROR_MESSAGE } from "@shared/phone";
import type { InsertBookingAccomodation, InsertBookingFlight, InsertClientTable, IsellBookingImportRow, NeonClient } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import { londonMidnight } from "../../utils/uk-time";
import { holdsHomeworkerRole, hasAnyRole, type OrgRole, type Scope } from "../../utils/scope";
import { vipEnrollmentService } from "../../../services/vipEnrollment.service";
import { activityLogService } from "../activity-log/activity-log.service";
import { balancesRepository } from "../balances/balances.repository";
import { formatPounds, toPence } from "../balances/balances.math";
import { branchMemberRepository } from "../branch-member/branch-member.repository";
import { bookingRepository } from "../booking/booking.repository";
import { bookingChecklistSync, staffActor } from "../booking-checklist/booking-checklist-sync.service";
import { bookingHistoryRepository } from "../booking-checklist/booking-history.repository";
import { bookingPassengerRepository } from "../booking-checklist/booking-passenger.repository";
import { clientPassengerRepository } from "../client-passenger/client-passenger.repository";
import { isellCheckService } from "../isell-check/isell-check.service";
import { IsellReaderError } from "../isell-reader/isell-reader.errors";
import { sealSecret, openSecret } from "../isell-reader/isell-reader.secret";
import { isellReaderService } from "../isell-reader/isell-reader.service";
import { isellSettingsService } from "../isell-settings/isell-settings.service";
import { neonClientRepository } from "../neon-client/neon-client.repository";
import { neonClientService } from "../neon-client/neon-client.service";
import { newQuoteRepository } from "../quote/quote.repository";
import { referralService } from "../referral/referral.service";
import { tourOperatorLinkService } from "../tour-operator/tour-operator-link.service";
import { prepareNewDeal } from "../transaction/transaction.service";
import { transactionRepository } from "../transaction/transaction.repository";
import { openAiElementReader } from "./isell-import.ai";
import { openAiLocationChooser } from "./isell-import.catalogue-ai";
import { proposeCatalogue, type HotelRequest, type ProposalSet } from "./isell-import.catalogue";
import { lodgeNameCandidates, matchLodge, mostlyHotTub } from "./isell-import.lodge";
import { buildPreviewForm, hotelResortText } from "./isell-import.preview";
import { takePreviewSlot } from "./isell-import.preview-limit";
import { applyReaderErrorAction, backoffRemainingMs } from "./isell-import.reader-guard";
import { airportCodesOf, holidayKindOf, looksLikeCruise, hotelNameCandidates, isConfidentClientMatch, isCancelledInIsell, mainElement, pickLeadIndex, planImport, snapshotOf, stripLegalSuffix } from "./isell-import.mapping";
import { isellImportRepository, type ImportListFilter } from "./isell-import.repository";
import { isellOperatorAliasService } from "./isell-operator-alias.service";
import type { ClientResolution, ImportBlob, ImportLookups, ImportPlan, LodgeLookup, PlanResult } from "./isell-import.types";

/** A "reading" import older than this was left behind (a crash mid-read): it is closed so the HAY can be tried again. */
const STALE_READING_MS = 3 * 60_000;
/** At most this many unreadable elements of one booking are sent to the AI. */
const MAX_AI_ELEMENTS = 3;

const isAdmin = (scope: Scope): boolean => scope.orgRole === "org_admin" || scope.orgRole === "platform_admin";

function assertMayImport(scope: Scope): void {
  if (!scope.orgId) throw new AppError("Select an organisation first", 400);
  if (holdsHomeworkerRole(scope) || !hasAnyRole(scope.orgRoles, [...ISELL_IMPORT_ROLES])) throw new AppError("You do not have permission to create bookings from iSell", 403);
  if (!isAdmin(scope) && !scope.branchId) throw new AppError("You are not in a shop yet, so you cannot create bookings. Ask an admin to add you to a shop.", 403);
}

/** Who sees which import: admins all of the agency, a shop manager their shop's, an agent their own. */
function listFilterFor(scope: Scope): ImportListFilter | null {
  if (isAdmin(scope)) return {};
  if (scope.orgRole === "branch_manager" && scope.branchId) return { branchId: scope.branchId };
  // Fail closed: an agent with no user id sees nothing (an empty filter would mean everything).
  return scope.userId ? { requestedBy: scope.userId } : null;
}

function canSee(row: IsellBookingImportRow, scope: Scope): boolean {
  if (row.orgId !== scope.orgId) return false;
  if (isAdmin(scope)) return true;
  if (scope.orgRole === "branch_manager" && scope.branchId) return row.branchId === scope.branchId;
  return !!scope.userId && row.requestedBy === scope.userId;
}

const messageOf = (code: IsellImportCode): string => ISELL_IMPORT_MESSAGES[code];

function toView(row: IsellBookingImportRow, requesterName: string | null): IsellImportView {
  return {
    id: row.id,
    hayRef: row.haysRef,
    status: row.status,
    problems: row.problems.map((code) => ({ code, message: messageOf(code) })),
    requestedBy: { id: row.requestedBy, name: requesterName },
    bookingId: row.resultBookingId,
    clientId: row.resultClientId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    reviewExpiresAt: row.status === "needs_review" && row.reviewExpiresAt ? row.reviewExpiresAt.toISOString() : null,
    snapshot: row.snapshot,
  };
}

function openBlob(row: IsellBookingImportRow, now: Date): ImportBlob {
  if (!row.reviewEnc || !row.reviewExpiresAt || row.reviewExpiresAt <= now) {
    throw new AppError("The check for this import has expired. Start it again from the HAY.", 410, true, ISELL_IMPORT_ERROR_CODES.reviewExpired);
  }
  try {
    return JSON.parse(openSecret(row.reviewEnc)) as ImportBlob;
  } catch {
    throw new AppError("The check for this import can no longer be opened. Start it again from the HAY.", 410, true, ISELL_IMPORT_ERROR_CODES.reviewExpired);
  }
}

async function detailOf(row: IsellBookingImportRow, now: Date): Promise<IsellImportDetail> {
  const name = await isellImportRepository.requesterName(row.requestedBy);
  let review: IsellImportReview | null = null;
  if (row.status === "needs_review") {
    try {
      review = openBlob(row, now).review;
    } catch {
      review = null;
    }
  }
  return { ...toView(row, name), review };
}

// ----- reading

/** The failure a reader error means for this import. */
export function failureCodeFor(err: unknown): IsellImportFailureCode {
  if (!(err instanceof IsellReaderError)) return "ISELL_READ_FAILED";
  switch (err.code) {
    case "not_found":
      return "ISELL_BOOKING_NOT_FOUND";
    case "no_access":
      return "ISELL_NO_ACCESS";
    case "wrong_agency":
      return "ISELL_WRONG_AGENCY";
    case "network":
    case "timeout":
    case "http_5xx":
    case "rate_limited":
      return "ISELL_UNAVAILABLE";
    default:
      return "ISELL_READ_FAILED";
  }
}

/** Unreadable elements go to the AI (redacted text only); what it answers is marked fromAi and always reaches the check screen. */
async function readUnknownElements(overview: IsellOverview, orgId: string, userId: string | null): Promise<IsellOverview> {
  let used = 0;
  const elements: IsellOverview["elements"] = [];
  for (const el of overview.elements) {
    // A cruise the parser could not read stays unread: the AI must never turn it into another kind of element.
    if (el.kind !== "unknown" || used >= MAX_AI_ELEMENTS || looksLikeCruise(el.text)) {
      elements.push(el);
      continue;
    }
    used += 1;
    const answer = await openAiElementReader.readElement(el.text, { orgId, userId });
    elements.push(answer ?? el);
  }
  return { ...overview, elements };
}

// ----- lookups and the client

async function loadLookups(orgId: string, overview: IsellOverview): Promise<ImportLookups> {
  const main = mainElement(overview);
  const operatorName = main?.supplier ? stripLegalSuffix(main.supplier) : null;
  const hotelEl = overview.elements.find((e) => e.kind !== "unknown" && e.hotelName);
  const hotel = hotelEl && hotelEl.kind !== "unknown" ? hotelEl : null;
  const codes = airportCodesOf(overview);
  const [holidayTypes, operator, accommodationId, boardBasisId, airports] = await Promise.all([
    isellImportRepository.activeHolidayTypes(),
    operatorName ? linkedOperatorFor(orgId, main?.supplier ?? operatorName, operatorName) : Promise.resolve(null),
    hotel ? isellImportRepository.findAccommodationId(hotelNameCandidates(hotel.hotelName), hotel.resort) : Promise.resolve(null),
    hotel?.boardBasis ? isellImportRepository.findBoardBasisId(hotel.boardBasis) : Promise.resolve(null),
    isellImportRepository.airportIdsByCode(codes),
  ]);
  const airportIds: Record<string, string | null> = {};
  for (const code of codes) airportIds[code] = airports[code.toUpperCase()] ?? null;
  const extra = await loadKindLookups(orgId, overview, operator?.id ?? null);
  return { holidayTypes, operatorId: operator?.id ?? null, accommodationId, boardBasisId, airportIds, ...extra };
}

/**
 * What the cruise and hot tub rules need from the catalogue (all read only): every hotel against the catalogue and its operator, a
 * LODGE for the hotel (name, then place), the operator-history hot tub suggestion, and the cruise line and ship names.
 */
async function loadKindLookups(orgId: string, overview: IsellOverview, operatorId: string | null): Promise<Pick<ImportLookups, "lodge" | "suggestHotTub" | "hotelMatches" | "hotelOperatorIds" | "cruiseLineName" | "cruiseShipName">> {
  const hotels = overview.elements.flatMap((e) => (e.kind !== "unknown" && e.kind !== "cruise" && e.hotelName ? [e] : []));
  const cruiseEl = overview.elements.find((e) => e.kind === "cruise");
  const cruise = cruiseEl && cruiseEl.kind !== "unknown" ? cruiseEl : null;
  const hotelMatches = await Promise.all(
    hotels.map(async (h) => ({
      accommodationId: await isellImportRepository.findAccommodationId(hotelNameCandidates(h.hotelName), h.resort),
      boardBasisId: h.boardBasis ? await isellImportRepository.findBoardBasisId(h.boardBasis) : null,
    })),
  );
  const hotelOperatorIds = await Promise.all(hotels.map(async (h) => (h.supplier ? (await linkedOperatorFor(orgId, h.supplier, stripLegalSuffix(h.supplier)))?.id ?? null : null)));
  if (cruise) {
    const found = await isellImportRepository.findCruiseLineAndShip(cruise.cruise?.ship ?? null, cruise.supplier ? stripLegalSuffix(cruise.supplier) : null);
    return { lodge: null, suggestHotTub: false, hotelMatches, hotelOperatorIds, cruiseLineName: found.cruiseLine, cruiseShipName: found.ship };
  }
  const first = hotels[0];
  const lodge = first ? matchLodge(await isellImportRepository.findLodgesByName(lodgeNameCandidates(first.hotelName, first.roomType)), first.resort) : null;
  let suggestHotTub = false;
  if (!lodge && operatorId) suggestHotTub = mostlyHotTub(await isellImportRepository.hotTubShareForOperator(orgId, operatorId));
  return { lodge, suggestHotTub, hotelMatches, hotelOperatorIds };
}

/**
 * The operator for an iSell supplier name, in order: (1) the one the agency's staff picked before for this supplier (only while it is
 * still linked to the agency), (2) the linked operator whose name equals it. Otherwise null: the staff pick (nothing is created).
 */
async function linkedOperatorFor(orgId: string, supplierText: string, strippedName: string): Promise<{ id: string; name: string } | null> {
  const remembered = await isellOperatorAliasService.resolve(orgId, supplierText);
  if (remembered) return { id: remembered, name: strippedName };
  return exactLinkedOperator(orgId, strippedName);
}

/**
 * The agency's linked operator whose name EQUALS the iSell supplier (case-insensitive, legal suffixes ignored on both sides).
 * The linked-list lookup also offers a "contains" match; that is never taken here: a near miss is left for the staff to pick.
 */
async function exactLinkedOperator(orgId: string, name: string): Promise<{ id: string; name: string } | null> {
  const hit = await tourOperatorLinkService.findLinkedOperatorByName(orgId, name);
  if (!hit) return null;
  return stripLegalSuffix(hit.name).toLowerCase() === stripLegalSuffix(name).toLowerCase() ? hit : null;
}

function candidateOf(c: NeonClient): IsellImportClientCandidate {
  return { id: c.id, name: [c.firstName, c.surename].filter(Boolean).join(" "), email: c.email ?? null, phone: c.phoneNumber || null };
}

/** The lead's phone for matching: the staff's entry, else the mobile, else the landline (one probe, mobile preferred). */
function probePhone(lead: IsellOverview["passengers"][number], choices: IsellImportResolveInput): string | null {
  return [choices.leadPhone, lead.mobile, lead.telephone].map((p) => (p ?? "").trim()).find((p) => p !== "") ?? null;
}

/** The lead's candidates among the clients THE REQUESTER can see (exact email, or phone tail). Never another shop's or agency's client. */
async function findClientMatches(overview: IsellOverview, choices: IsellImportResolveInput, scope: Scope): Promise<NeonClient[]> {
  const index = pickLeadIndex(overview.passengers, choices);
  const lead = index === null ? null : overview.passengers[index];
  if (!lead) return [];
  const phone = probePhone(lead, choices);
  if (!phone && !lead.email) return [];
  return neonClientService.findLeadMatches({ phone, email: lead.email }, scope);
}

/**
 * The client for the booking. A client the staff picked must be active (not merged or deleted). One candidate is attached on its
 * own only when it is clearly the same person (see isConfidentClientMatch); otherwise the staff check it.
 */
async function resolveClient(matches: NeonClient[], overview: IsellOverview, choices: IsellImportResolveInput, scope: Scope): Promise<ClientResolution> {
  if (choices.clientId) {
    const picked = await neonClientRepository.findById(choices.clientId, scope);
    if (!picked) throw new AppError("Client not found", 404);
    if (picked.status !== "active" || picked.deletedAt) throw new AppError("That client is not active (it was merged or deleted)", 400);
    return { kind: "existing", clientId: picked.id };
  }
  if (choices.createClient === true) return { kind: "new" };
  if (matches.length > 1) return { kind: "ambiguous" };
  if (matches.length === 1) {
    const index = pickLeadIndex(overview.passengers, choices);
    const lead = index === null ? null : overview.passengers[index];
    if (!lead) return { kind: "check" };
    const confident = isConfidentClientMatch(matches[0], { lastName: choices.leadLastName?.trim() || lead.lastName, email: lead.email, phone: probePhone(lead, choices) });
    return confident ? { kind: "existing", clientId: matches[0].id } : { kind: "check" };
  }
  return { kind: "new" };
}

function elementNotesOf(overview: IsellOverview): IsellImportReview["elementNotes"] {
  const notes: IsellImportReview["elementNotes"] = [];
  for (const e of overview.elements) {
    if (e.kind === "unknown") notes.push({ kind: "unread", text: e.text });
    else if (e.fromAi) notes.push({ kind: "ai", text: [e.kind, e.hotelName, e.supplier, e.flights.length > 0 ? `${e.flights.length} flight(s)` : null].filter(Boolean).join(", ") });
  }
  return notes;
}

function buildReview(overview: IsellOverview, result: PlanResult, candidates: IsellImportClientCandidate[], lodge: LodgeLookup | null): IsellImportReview {
  const lead = result.leadIndex === null ? null : overview.passengers[result.leadIndex];
  const holidayKind = result.plan?.holidayKind ?? holidayKindOf(overview, lodge);
  return {
    summary: {
      reference: overview.reference,
      bookedOn: overview.bookedOn,
      departureDate: overview.departureDate,
      dueDate: overview.dueDate,
      totalCostPence: overview.financials.totalCost,
      profitPence: overview.financials.profit,
      holidayKind,
    },
    lead: lead ? { title: lead.title, firstName: lead.firstName, lastName: lead.lastName, email: lead.email, phone: normalizePhoneNumber(lead.mobile) ?? normalizePhoneNumber(lead.telephone) ?? (lead.mobile || lead.telephone) } : null,
    passengers: overview.passengers.map((p) => ({ title: p.title, firstName: p.firstName, lastName: p.lastName, dateOfBirth: p.dateOfBirth, type: p.type, lead: p.lead })),
    clientCandidates: candidates,
    unmatched: result.unmatched,
    elementNotes: elementNotesOf(overview),
  };
}

// ----- creation

/** Thrown inside the creation transaction when the HAY turned up in Travana meanwhile. */
class DuplicateInsideLock extends Error {}

async function duplicateError(orgId: string, haysRef: string, scope: Scope): Promise<AppError> {
  const found = await isellImportRepository.findBookingsByHay(orgId, haysRef);
  for (const f of found) {
    if (await bookingRepository.bookingInScope(f.bookingId, scope)) {
      return new AppError(`${haysRef} is already in Travana`, 409, true, ISELL_IMPORT_ERROR_CODES.alreadyInTravana, { bookingId: f.bookingId });
    }
  }
  const shop = found.find((f) => f.branchName)?.branchName ?? null;
  return new AppError(shop ? `Already in Travana (${shop})` : "Already in Travana", 409, true, ISELL_IMPORT_ERROR_CODES.alreadyInTravana, { shopName: shop });
}

const toDate = (local: string | null): Date | null => {
  if (!local) return null;
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? null : d;
};

function flightRow(f: ImportPlan["outboundFlight"], operatorId: string | null): Partial<InsertBookingFlight> | null {
  if (!f) return null;
  return {
    flight_number: f.flightNumber,
    departing_airport_id: f.departingAirportId,
    arrival_airport_id: f.arrivalAirportId,
    departure_date_time: toDate(f.departureDateTime),
    arrival_date_time: toDate(f.arrivalDateTime),
    is_included_in_package: true,
    tour_operator_id: operatorId,
  };
}

const norm = (s: string): string => s.trim().toLowerCase();

interface CreatedImport {
  bookingId: string;
  clientId: string;
  transactionId: string;
  /** An existing client got its date of birth or title filled: its passport checklists may change. */
  filledIdentity: boolean;
}

/**
 * Who the import is for: the agent who typed the HAY. The deal, the client matching and the new client all belong to THEM, never
 * to a manager or admin who happens to press "create" on the check screen. Their rights are re-read now: someone who left the
 * agency or lost the role cannot have a booking created in their name.
 */
async function requesterScopeOf(row: IsellBookingImportRow, caller: Scope): Promise<Scope> {
  if (!row.requestedBy || row.requestedBy === caller.userId) return caller;
  const gone = (): AppError => new AppError("The agent who started this import is no longer able to create bookings in this agency. Cancel it and start again.", 409, true, ISELL_IMPORT_ERROR_CODES.notOpen);
  const ctx = await branchMemberRepository.findActiveContextByUserIdInOrg(row.requestedBy, row.orgId);
  if (!ctx) throw gone();
  const role = ctx.orgRole as OrgRole;
  if (!hasAnyRole([role], [...ISELL_IMPORT_ROLES])) throw gone();
  const homeworkerBranch = ctx.branchType === "homeworker";
  return {
    orgId: row.orgId,
    branchId: ctx.branchId,
    orgRole: role,
    orgRoles: [role],
    userId: row.requestedBy,
    branchType: homeworkerBranch ? "homeworker" : "shop",
    ownsHomeworkerBranch: homeworkerBranch && ctx.ownerUserId === row.requestedBy,
  };
}

/**
 * Creates the client (or fills an existing one's blanks), the deal and its BOOKED booking, the saved passengers, the
 * due date and the payments from iSell's receipts, ALL in one transaction under the agency+HAY lock. Anything that fails rolls
 * everything back: no orphan client, deal or booking. No customer message is sent. `scope` is the REQUESTER's; `actor` is who
 * pressed the button (they only appear in the activity log).
 */
async function createInTransaction(args: {
  scope: Scope;
  actor: Scope;
  importId: string;
  plan: ImportPlan;
  resolution: ClientResolution;
  read: IsellBookingRead;
  overview: IsellOverview;
  /** The import row must still be waiting for this (resolve), or be the "reading" row of this call. */
  expectStatus: "reading" | "needs_review";
  now: Date;
}): Promise<CreatedImport> {
  const { scope, actor, plan, resolution, read, overview } = args;
  const orgId = scope.orgId;
  return isellImportRepository.inTransaction(async () => {
    await isellImportRepository.lockImport(orgId, read.haysRef);
    const row = await isellImportRepository.findById(orgId, args.importId, true);
    if (!row || row.status !== args.expectStatus) throw new AppError("This import is no longer open", 409, true, ISELL_IMPORT_ERROR_CODES.notOpen);
    if ((await isellImportRepository.findBookingsByHay(orgId, read.haysRef)).length > 0) throw new DuplicateInsideLock();

    // The client: an existing one (only blanks are filled, never an overwrite) or a new one from the lead.
    let client: NeonClient;
    let filledIdentity = false;
    if (resolution.kind === "existing") {
      const existing = await neonClientRepository.findById(resolution.clientId, scope);
      if (!existing) throw new AppError("Client not found", 404);
      if (existing.status !== "active" || existing.deletedAt) throw new AppError("That client is not active (it was merged or deleted)", 400);
      const fill: Partial<InsertClientTable> = {};
      if (!existing.phoneNumber?.trim() && plan.lead.phone) fill.phoneNumber = plan.lead.phone;
      if (!existing.email?.trim() && plan.lead.email) fill.email = plan.lead.email;
      if (!existing.DOB && plan.lead.dateOfBirth) fill.DOB = plan.lead.dateOfBirth;
      if (!existing.title?.trim() && plan.lead.title) fill.title = plan.lead.title;
      filledIdentity = fill.DOB !== undefined || fill.title !== undefined;
      client = Object.keys(fill).length > 0 ? ((await neonClientRepository.update(existing.id, fill, scope)) ?? existing) : existing;
    } else if (resolution.kind === "new" && plan.lead.phone) {
      const data: InsertClientTable = {
        title: plan.lead.title,
        firstName: plan.lead.firstName,
        surename: plan.lead.surname,
        DOB: plan.lead.dateOfBirth,
        phoneNumber: plan.lead.phone,
        email: plan.lead.email,
      };
      client = await neonClientService.createNeonClient(data, scope);
    } else {
      throw new AppError("The client could not be settled", 400, true, ISELL_IMPORT_ERROR_CODES.stillOpen);
    }

    // The deal belongs to the requester (prepareNewDeal applies the owner / shop rules).
    const transactionData = await prepareNewDeal({ client_id: client.id, user_id: scope.userId ?? undefined }, scope);
    const operatorId = plan.booking.main_tour_operator_id;
    const accommodation = plan.primaryAccommodation;
    const created = await transactionRepository.createWithBookingAndChildren({
      transactionData,
      bookingFields: { ...plan.booking, wallet_credit: "0.00" },
      outboundFlight: flightRow(plan.outboundFlight, operatorId),
      inboundFlight: flightRow(plan.inboundFlight, operatorId),
      outboundConnectingLegs: plan.outboundConnectingLegs.map((f) => flightRow(f, operatorId)).filter((f): f is Partial<InsertBookingFlight> => f !== null),
      inboundConnectingLegs: plan.inboundConnectingLegs.map((f) => flightRow(f, operatorId)).filter((f): f is Partial<InsertBookingFlight> => f !== null),
      primaryAccommodation: accommodation
        ? ({
            accomodation_id: accommodation.accommodationId,
            board_basis_id: accommodation.boardBasisId,
            room_type: accommodation.roomType,
            check_in_date_time: toDate(accommodation.checkIn),
            no_of_nights: accommodation.nights,
            booking_ref: accommodation.bookingRef,
            tour_operator_id: accommodation.tourOperatorId,
            is_included_in_package: true,
          } satisfies Partial<InsertBookingAccomodation> & { accomodation_id: string })
        : null,
      images: [],
      scope,
    });
    const bookingId = created.booking.id;
    await bookingRepository.setCreatedAt(bookingId, londonMidnight(plan.bookedOn));

    for (const t of plan.transfers) {
      await bookingRepository.addTransfer({ booking_id: bookingId, booking_ref: t.bookingRef, note: t.note, is_included_in_package: true });
    }
    if (plan.childAges.length > 0) await newQuoteRepository.replaceChildPassengers(bookingId, "booking", plan.childAges);

    // Passengers are saved on the client (the client is the lead) and linked to this booking.
    const leadRow = await clientPassengerRepository.ensureLead(client.id);
    const saved = await clientPassengerRepository.findByClient(client.id);
    const linkIds = [leadRow.id];
    for (const p of plan.otherPassengers) {
      const same = saved.find((s) => !s.isLead && norm(s.firstName) === norm(p.firstName) && norm(s.surname) === norm(p.surname) && (s.dateOfBirth ?? null) === (p.dateOfBirth ?? null));
      if (same) {
        linkIds.push(same.id);
        continue;
      }
      const row2 = await clientPassengerRepository.create(client.id, {
        title: p.title,
        firstName: p.firstName,
        surname: p.surname,
        dateOfBirth: p.dateOfBirth,
        passportNumber: null,
        passportExpiry: null,
        passportNonUk: false,
      });
      saved.push(row2);
      linkIds.push(row2.id);
    }
    await bookingPassengerRepository.replace(bookingId, Array.from(new Set(linkIds)));

    // iSell's own due date becomes the booking's due date.
    if (plan.dueDate) {
      await balancesRepository.lockState(orgId, bookingId);
      await balancesRepository.setDueOverride(orgId, bookingId, plan.dueDate, false, scope.userId);
    }

    // A re-import: receipts already recorded as payments on an EARLIER booking of this HAY that is no longer live (lost, deleted,
    // test) move to this booking, so it shows the right paid amount. A payment of a live booking is never touched.
    const earlier = (await isellImportRepository.findEarlierBookingsByHay(orgId, read.haysRef)).map((b) => b.bookingId).filter((id) => id !== bookingId);
    const moved = await isellImportRepository.movePaymentsToBooking(orgId, earlier, bookingId, read.receipts.map((r) => r.id));
    for (const m of moved) {
      activityLogService.recordEntity(actor, "isell.payment.moved", { type: "booking", id: bookingId, label: read.haysRef }, {
        summary: `Payment of ${formatPounds(toPence(m.amount))} moved from an earlier ${read.haysRef} booking to the new booking`,
        metadata: { amountPence: toPence(m.amount), fromBookingId: m.fromBookingId, toBookingId: bookingId },
      });
    }

    // The payments: the same receipts reconciliation the iSell check uses (one payment per receipt, stored once), which also stores
    // the booking's first iSell check. A refusal here rolls everything back.
    const outcome = await isellCheckService.submitFromReader(orgId, null, read, args.now);
    if (outcome.kind !== "stored") throw new AppError("The payments from iSell could not be recorded", 500, false, "ISELL_IMPORT_PAYMENTS");

    const marked = await isellImportRepository.markCreated(args.importId, { bookingId, clientId: client.id, snapshot: snapshotOf(overview, read, read.isellBookingId, plan.holidayKind) }, args.expectStatus);
    if (!marked) throw new AppError("This import is no longer open", 409, true, ISELL_IMPORT_ERROR_CODES.notOpen);
    return { bookingId, clientId: client.id, transactionId: created.transaction.id, filledIdentity };
  });
}

/** After the commit: everything here is best effort and never undoes the booking. */
async function afterCreate(scope: Scope, actor: Scope, created: CreatedImport, plan: ImportPlan, hayRef: string): Promise<void> {
  try {
    await bookingChecklistSync.syncBooking(created.bookingId);
    if (created.filledIdentity) await bookingChecklistSync.syncClient(created.clientId, await staffActor(actor));
  } catch (err) {
    console.warn("[isell-import] checklist sync failed:", err instanceof Error ? err.message : "error");
  }
  try {
    await vipEnrollmentService.enrollClient(created.clientId);
    const client = await neonClientRepository.findById(created.clientId, scope);
    await referralService.ensureReferralForBooking({
      client,
      booking: { travel_date: plan.booking.travel_date, package_commission: plan.booking.package_commission },
      transactionId: created.transactionId,
    });
    if ((await bookingRepository.countByClientId(created.clientId)) >= 3) await neonClientRepository.update(created.clientId, { badge: "VIP Client" });
  } catch (err) {
    console.error("[isell-import] post-booking referral/VIP error (non-fatal):", err instanceof Error ? err.message : "error");
  }
  try {
    await bookingHistoryRepository.insertMany(scope.orgId, created.bookingId, [{ kind: "created", what: `Created from iSell ${hayRef}`, effect: null }], await staffActor(actor));
  } catch (err) {
    console.warn("[isell-import] history failed:", err instanceof Error ? err.message : "error");
  }
  activityLogService.recordEntity(actor, "isell.import.created", { type: "booking", id: created.bookingId, label: hayRef }, { summary: `Booking created from iSell ${hayRef}`, metadata: { isellHay: hayRef } });
}

// ----- the flow

/**
 * The decision after reading: create now when nothing is unclear, otherwise keep the data (sealed) for the check screen.
 * `scope` is the REQUESTER's (matching, ownership); `actor` is the caller.
 */
async function settle(args: {
  scope: Scope;
  actor: Scope;
  row: IsellBookingImportRow;
  overview: IsellOverview;
  read: IsellBookingRead;
  choices: IsellImportResolveInput;
  now: Date;
  /** What the row must be in for the creation to go ahead. */
  expectStatus: "reading" | "needs_review";
}): Promise<IsellBookingImportRow> {
  const { scope, actor, row, overview, read, choices, now } = args;
  const lookups = await loadLookups(scope.orgId, overview);
  const matches = await findClientMatches(overview, choices, scope);
  const resolution = await resolveClient(matches, overview, choices, scope);
  const result = planImport({ overview, read, lookups, choices, client: resolution });
  const candidates = matches.map(candidateOf);

  if (result.plan) {
    let created: CreatedImport;
    try {
      created = await createInTransaction({ scope, actor, importId: row.id, plan: result.plan, resolution, read, overview, expectStatus: args.expectStatus, now });
    } catch (err) {
      if (err instanceof DuplicateInsideLock) {
        await isellImportRepository.markFailed(row.id, "CREATE_FAILED");
        throw await duplicateError(scope.orgId, read.haysRef, actor);
      }
      if (err instanceof AppError && err.code === ISELL_IMPORT_ERROR_CODES.notOpen) throw err;
      // A check that fails to create keeps its sealed data (the staff can try again); a first attempt is closed as failed.
      if (args.expectStatus === "reading") await isellImportRepository.markFailed(row.id, "CREATE_FAILED");
      throw err;
    }
    await afterCreate(scope, actor, created, result.plan, read.haysRef);
    return (await isellImportRepository.findById(scope.orgId, row.id)) ?? row;
  }

  const review = buildReview(overview, result, candidates, choices.lodgeId ? { state: "matched", lodgeId: choices.lodgeId, parkId: null } : (lookups.lodge ?? null));
  if (args.expectStatus === "needs_review") {
    // A check that still has open questions keeps its sealed data as it was; only the list of questions is refreshed.
    await isellImportRepository.updateProblems(row.id, result.problems);
    throw new AppError("Some things still need an answer", 400, true, ISELL_IMPORT_ERROR_CODES.stillOpen, {
      problems: result.problems.map((code) => ({ code, message: messageOf(code) })),
      review,
    });
  }
  const blob: ImportBlob = { v: 1, overview, read, clientCandidates: candidates, review };
  const expires = new Date(now.getTime() + ISELL_IMPORT_LIMITS.reviewDays * 86_400_000);
  const stored = await isellImportRepository.markNeedsReview(
    row.id,
    { problems: result.problems, reviewEnc: sealSecret(JSON.stringify(blob)), reviewExpiresAt: expires, snapshot: snapshotOf(overview, read, read.isellBookingId, review.summary.holidayKind) },
    ["reading"],
  );
  if (!stored) throw new AppError("This import is no longer open", 409, true, ISELL_IMPORT_ERROR_CODES.notOpen);
  activityLogService.recordEntity(actor, "isell.import.review", { type: "isell_import", id: row.id, label: read.haysRef }, { summary: `iSell import ${read.haysRef} needs a check`, metadata: { problems: result.problems } });
  return (await isellImportRepository.findById(scope.orgId, row.id)) ?? row;
}

async function validateChoices(choices: IsellImportResolveInput, overview: IsellOverview, orgId: string): Promise<void> {
  const bad = (message: string): AppError => new AppError(message, 400);
  if (choices.leadIndex !== undefined && (choices.leadIndex < 0 || choices.leadIndex >= overview.passengers.length)) throw bad("Pick a passenger from the list");
  if (choices.leadPhone !== undefined && !normalizePhoneNumber(choices.leadPhone)) throw bad(PHONE_ERROR_MESSAGE);
  if (choices.holidayTypeId && !(await isellImportRepository.holidayTypeExists(choices.holidayTypeId))) throw bad("Holiday type not found");
  if (choices.tourOperatorId) {
    // Only an operator the agency has in its own list may be picked.
    try {
      await tourOperatorLinkService.assertOperatorsLinked({ orgId }, [choices.tourOperatorId]);
    } catch {
      throw bad("Tour operator not found");
    }
  }
  if (choices.lodgeId && !(await isellImportRepository.lodgeExists(choices.lodgeId))) throw bad("Lodge not found");
  if (choices.accommodationId && !(await isellImportRepository.accommodationExists(choices.accommodationId))) throw bad("Hotel not found");
  if (choices.boardBasisId && !(await isellImportRepository.boardBasisExists(choices.boardBasisId))) throw bad("Board basis not found");
  for (const id of Object.values(choices.airportIds ?? {})) if (!(await isellImportRepository.airportExists(id))) throw bad("Airport not found");
}

/**
 * One fresh read of the booking (overview + receipts) under the agency's read lock, applying the worker's rules to a failure:
 * a login problem pauses the agency, a rate limit backs off. Throws the reader's own error, or an AppError for "busy".
 */
async function readFresh(orgId: string, hayRef: string, now: Date): Promise<{ overview: IsellOverview; read: IsellBookingRead }> {
  const left = backoffRemainingMs(orgId, now);
  if (left > 0) throw new AppError(`iSell asked Travana to slow down. Try again in about ${Math.ceil(left / 60_000)} minute(s).`, 429, true, ISELL_IMPORT_ERROR_CODES.busy);
  try {
    const out = await isellImportRepository.withReadLock(orgId, () => isellReaderService.readBookingForImport(orgId, hayRef));
    if (!out.acquired) throw new AppError("iSell is busy, try again in a moment.", 429, true, ISELL_IMPORT_ERROR_CODES.busy);
    return out.result;
  } catch (err) {
    if (!(err instanceof AppError)) await applyReaderErrorAction(orgId, err, now);
    throw err;
  }
}

async function assertReaderReady(orgId: string): Promise<void> {
  const state = await isellSettingsService.requestState(orgId);
  if (state.block) throw new AppError(state.block.message, 403, true, ISELL_IMPORT_ERROR_CODES.readerNotReady, { reason: state.block.code });
}

/** The HTTP status a failed iSell read answers with in "Fill from iSell". */
const PREVIEW_FAILURE_STATUS: Record<IsellImportFailureCode, number> = {
  ISELL_BOOKING_CANCELLED: 409,
  ISELL_BOOKING_NOT_FOUND: 404,
  ISELL_NO_ACCESS: 409,
  ISELL_WRONG_AGENCY: 409,
  ISELL_READ_FAILED: 502,
  ISELL_UNAVAILABLE: 503,
  ISELL_BUSY: 429,
  CREATE_FAILED: 500,
};

/** Where a HAY already is, for the caller: a link only to a booking they may open, else just the shop's name. Null when nowhere. */
async function locateExisting(orgId: string, haysRef: string, scope: Scope): Promise<IsellImportPreview["alreadyInTravana"]> {
  const found = await isellImportRepository.findBookingsByHay(orgId, haysRef);
  if (found.length === 0) return null;
  for (const f of found) {
    if (await bookingRepository.bookingInScope(f.bookingId, scope)) return { bookingId: f.bookingId };
  }
  const shop = found.find((f) => f.branchName)?.branchName ?? null;
  return shop ? { shopName: shop } : {};
}

/** The hotels of this booking that the catalogue lacks, as proposals (read only; the AI only chooses from the existing lists). */
async function proposeMissingHotels(orgId: string, userId: string | null, overview: IsellOverview, lookups: ImportLookups): Promise<ProposalSet | null> {
  const kind = holidayKindOf(overview, lookups.lodge ?? null);
  if (kind === "hot-tub") return null;
  const requests: HotelRequest[] = [];
  const roomTypeNames: string[] = [];
  if (kind === "cruise") {
    const hotels = overview.elements.flatMap((e) => (e.kind !== "unknown" && e.kind !== "cruise" && e.hotelName ? [e] : []));
    hotels.forEach((h, i) => {
      if (h.roomType) roomTypeNames.push(h.roomType);
      if (!lookups.hotelMatches?.[i]?.accommodationId && h.hotelName) requests.push({ key: `row:${i}`, hotelName: h.hotelName, resort: h.resort, address: h.address ?? null });
    });
  } else {
    const hotel = overview.elements.find((e) => e.kind !== "unknown" && e.kind !== "cruise" && e.hotelName);
    if (hotel && hotel.kind !== "unknown" && hotel.roomType) roomTypeNames.push(hotel.roomType);
    if (hotel && hotel.kind !== "unknown" && hotel.hotelName && !lookups.accommodationId) requests.push({ key: "primary", hotelName: hotel.hotelName, resort: hotel.resort, address: hotel.address ?? null });
  }
  if (requests.length === 0 && roomTypeNames.length === 0) return null;
  return proposeCatalogue(
    requests,
    roomTypeNames,
    {
      resortsByName: (n) => isellImportRepository.findResortsByName(n),
      countries: () => isellImportRepository.activeCountries(),
      destinations: (c) => isellImportRepository.activeDestinations(c),
      resortIdUnderDestination: (d, n) => isellImportRepository.findResortIdUnderDestination(d, n),
      hotelIdUnderResort: (r, n) => isellImportRepository.findHotelIdUnderResort(r, n),
      roomTypeIdByName: (n) => isellImportRepository.findRoomTypeIdByName(n),
    },
    openAiLocationChooser,
    { orgId, userId },
  );
}

export const isellImportService = {
  /**
   * POST: reads the booking (synchronously, a few seconds) and creates it, or stops at the check screen. Gates first, with nothing
   * written; then one import row per attempt. A cancelled iSell booking is refused (failed, nothing created).
   */
  async start(scope: Scope, rawHay: string, now: Date = new Date()): Promise<{ detail: IsellImportDetail; isNew: boolean }> {
    assertMayImport(scope);
    const orgId = scope.orgId;
    const hayRef = normaliseHaysRef(rawHay);
    if (!hayRef) throw new AppError("Enter the HAYS Ref as HAY- followed by 7 or 8 numbers, e.g. HAY-1234567.", 400);

    await assertReaderReady(orgId);

    // Already in Travana (any shop of this agency, live bookings only): a link when the caller can open it, only the shop name when not.
    if ((await isellImportRepository.findBookingsByHay(orgId, hayRef)).length > 0) throw await duplicateError(orgId, hayRef, scope);

    // Housekeeping that must not block this HAY: an expired check is cleared, a crashed "reading" row is closed.
    await isellImportRepository.expireReviewsFor(orgId, hayRef, now);
    await isellImportRepository.failStaleReading(orgId, hayRef, new Date(now.getTime() - STALE_READING_MS));

    // A runaway client must never hammer iSell (or get the agency's login locked): 20 imports per agency per 10 minutes.
    const recent = await isellImportRepository.countSince(orgId, new Date(now.getTime() - ISELL_IMPORT_LIMITS.windowMinutes * 60_000));
    if (recent >= ISELL_IMPORT_LIMITS.perWindow) {
      throw new AppError("Too many imports in a short time. Try again in a few minutes.", 429, true, ISELL_IMPORT_ERROR_CODES.rateLimited);
    }
    const left = backoffRemainingMs(orgId, now);
    if (left > 0) throw new AppError(`iSell asked Travana to slow down. Try again in about ${Math.ceil(left / 60_000)} minute(s).`, 429, true, ISELL_IMPORT_ERROR_CODES.busy);

    // An open import of this HAY is returned, never started twice.
    let row = await isellImportRepository.insertReading({ orgId, haysRef: hayRef, requestedBy: scope.userId, branchId: scope.branchId });
    if (!row) {
      const open = await isellImportRepository.findOpenByHay(orgId, hayRef);
      if (open && canSee(open, scope)) return { detail: await detailOf(open, now), isNew: false };
      if (open) throw new AppError("Another import of this HAY is already in progress", 409, true, ISELL_IMPORT_ERROR_CODES.inProgress);
      row = await isellImportRepository.insertReading({ orgId, haysRef: hayRef, requestedBy: scope.userId, branchId: scope.branchId });
      if (!row) throw new AppError("Another import of this HAY is already in progress", 409, true, ISELL_IMPORT_ERROR_CODES.inProgress);
    }

    let overview: IsellOverview;
    let read: IsellBookingRead;
    try {
      const out = await readFresh(orgId, hayRef, now);
      overview = out.overview;
      read = out.read;
    } catch (err) {
      const busy = err instanceof AppError;
      await isellImportRepository.markFailed(row.id, busy ? "ISELL_BUSY" : failureCodeFor(err));
      if (busy) throw err;
      const failed = await isellImportRepository.findById(orgId, row.id);
      return { detail: await detailOf(failed ?? row, now), isNew: true };
    }

    if (isCancelledInIsell(overview, read)) {
      await isellImportRepository.markFailed(row.id, "ISELL_BOOKING_CANCELLED", snapshotOf(overview, read, read.isellBookingId));
      const failed = await isellImportRepository.findById(orgId, row.id);
      return { detail: await detailOf(failed ?? row, now), isNew: true };
    }

    try {
      overview = await readUnknownElements(overview, orgId, scope.userId);
      const settled = await settle({ scope, actor: scope, row, overview, read, choices: {}, now, expectStatus: "reading" });
      return { detail: await detailOf(settled, now), isNew: true };
    } catch (err) {
      // Anything unexpected before the row was settled must not leave it "reading" (that would block the HAY for 3 minutes).
      const current = await isellImportRepository.findById(orgId, row.id);
      if (current?.status === "reading") await isellImportRepository.markFailed(row.id, "CREATE_FAILED");
      throw err;
    }
  },

  /**
   * "Fill from iSell": reads the booking (a few seconds) and returns the values for the BOOKING FORM. READ ONLY: nothing is
   * written to bookings, clients or catalogues, and no import row is made. Same gates as an import (role, reader ready, the
   * agency's read lock, the reader guard that pauses on login errors, 20 reads per 10 minutes). A HAY already in Travana is
   * reported, not refused. Passenger names and contact details are never returned.
   */
  async preview(scope: Scope, rawHay: string, now: Date = new Date()): Promise<IsellImportPreview> {
    assertMayImport(scope);
    const orgId = scope.orgId;
    const hayRef = normaliseHaysRef(rawHay);
    if (!hayRef) throw new AppError(HAYS_REF_MESSAGE, 400);

    const state = await isellSettingsService.requestState(orgId);
    if (state.block) throw new AppError(state.block.message, 409, true, ISELL_IMPORT_ERROR_CODES.readerNotReady, { reason: state.block.code });
    if (!takePreviewSlot(orgId, now)) throw new AppError("Too many reads in a short time. Try again in a few minutes.", 429, true, ISELL_IMPORT_ERROR_CODES.rateLimited);

    const alreadyInTravana = await locateExisting(orgId, hayRef, scope);

    let fresh: { overview: IsellOverview; read: IsellBookingRead };
    try {
      fresh = await readFresh(orgId, hayRef, now);
    } catch (err) {
      if (err instanceof AppError) throw err;
      const code = failureCodeFor(err);
      throw new AppError(messageOf(code), PREVIEW_FAILURE_STATUS[code], true, code);
    }
    if (isCancelledInIsell(fresh.overview, fresh.read)) {
      throw new AppError(messageOf("ISELL_BOOKING_CANCELLED"), 409, true, "ISELL_BOOKING_CANCELLED");
    }
    const overview = await readUnknownElements(fresh.overview, orgId, scope.userId);
    const lookups = await loadLookups(orgId, overview);
    // Where the hotel is (read only): from the matched hotel, else from the one resort named exactly like iSell's.
    const resortText = hotelResortText(overview);
    const location = lookups.accommodationId ? await isellImportRepository.accommodationLocation(lookups.accommodationId) : resortText ? await isellImportRepository.resortLocationByName(resortText) : null;
    // A hotel the catalogue does not have is proposed (a new resort and hotel, added only when the booking is saved).
    const proposals = await proposeMissingHotels(orgId, scope.userId, overview, lookups);
    const mapped = buildPreviewForm(overview, fresh.read.haysRef, lookups, location, proposals);
    return {
      hayRef: fresh.read.haysRef,
      isellBookingId: fresh.read.isellBookingId,
      status: overview.bookingStatus,
      alreadyInTravana,
      isellSupplier: mapped.isellSupplier,
      pendingCatalogue: mapped.pendingCatalogue,
      extraRowSuppliers: mapped.extraRowSuppliers,
      form: mapped.form,
      unresolved: mapped.unresolved,
      notes: mapped.notes,
    };
  },

  /** Whether the booking form may offer "Fill from iSell": hidden when iSell is off for the agency, disabled with the reason when not ready. */
  async availability(scope: Scope): Promise<IsellImportAvailability> {
    assertMayImport(scope);
    const { block } = await isellSettingsService.requestState(scope.orgId);
    const hidden = block?.code === ISELL_ERROR_CODES.off || block?.code === ISELL_ERROR_CODES.planDisabled;
    return { visible: !hidden, block };
  },

  async list(scope: Scope, now: Date = new Date()): Promise<IsellImportView[]> {
    assertMayImport(scope);
    const since = new Date(now.getTime() - ISELL_IMPORT_LIMITS.listDays * 86_400_000);
    const filter = listFilterFor(scope);
    if (!filter) return [];
    const rows = await isellImportRepository.list(scope.orgId, filter, since, ISELL_IMPORT_LIMITS.listMax);
    return rows.map((r) => toView(r, r.requesterName));
  },

  async get(scope: Scope, id: string, now: Date = new Date()): Promise<IsellImportDetail> {
    assertMayImport(scope);
    const row = await isellImportRepository.findById(scope.orgId, id);
    if (!row || !canSee(row, scope)) throw new AppError("Import not found", 404);
    // An expired hold is cleared as soon as anyone looks at it (the daily job does the rest).
    if (row.status === "needs_review" && row.reviewExpiresAt && row.reviewExpiresAt <= now) {
      await isellImportRepository.purgeExpiredReviews(now);
      const after = await isellImportRepository.findById(scope.orgId, id);
      return detailOf(after ?? row, now);
    }
    return detailOf(row, now);
  },

  /**
   * The staff's answers on the check screen. The booking is read from iSell AGAIN (fresh overview and receipts: only the staff's
   * choices are kept from the check), cancelled bookings are refused again, and everything is mapped again before creating. The
   * booking belongs to the agent who typed the HAY, whoever presses the button.
   */
  async resolve(scope: Scope, id: string, choices: IsellImportResolveInput, now: Date = new Date()): Promise<IsellImportDetail> {
    assertMayImport(scope);
    const row = await isellImportRepository.findById(scope.orgId, id);
    if (!row || !canSee(row, scope)) throw new AppError("Import not found", 404);
    if (row.status !== "needs_review") throw new AppError("This import is not waiting for a check", 409, true, ISELL_IMPORT_ERROR_CODES.notOpen);
    const blob = openBlob(row, now);
    await validateChoices(choices, blob.overview, scope.orgId);
    await assertReaderReady(scope.orgId);
    const requester = await requesterScopeOf(row, scope);

    let fresh: { overview: IsellOverview; read: IsellBookingRead };
    try {
      fresh = await readFresh(scope.orgId, row.haysRef, now);
    } catch (err) {
      // The check keeps its data: the staff can press create again.
      if (err instanceof AppError) throw err;
      throw new AppError(messageOf(failureCodeFor(err)), 503, true, ISELL_IMPORT_ERROR_CODES.readerNotReady);
    }
    if (isCancelledInIsell(fresh.overview, fresh.read)) {
      await isellImportRepository.markFailed(row.id, "ISELL_BOOKING_CANCELLED", snapshotOf(fresh.overview, fresh.read, fresh.read.isellBookingId));
      const failed = await isellImportRepository.findById(scope.orgId, row.id);
      return detailOf(failed ?? row, now);
    }
    const overview = await readUnknownElements(fresh.overview, scope.orgId, requester.userId);
    const settled = await settle({ scope: requester, actor: scope, row, overview, read: fresh.read, choices, now, expectStatus: "needs_review" });
    return detailOf(settled, now);
  },

  async cancel(scope: Scope, id: string): Promise<IsellImportView> {
    assertMayImport(scope);
    const row = await isellImportRepository.findById(scope.orgId, id);
    if (!row || !canSee(row, scope)) throw new AppError("Import not found", 404);
    if (row.status !== "needs_review") throw new AppError("This import is not waiting for a check", 409, true, ISELL_IMPORT_ERROR_CODES.notOpen);
    await isellImportRepository.markCancelled(row.id);
    activityLogService.recordEntity(scope, "isell.import.cancelled", { type: "isell_import", id: row.id, label: row.haysRef }, { summary: `iSell import ${row.haysRef} cancelled` });
    const after = await isellImportRepository.findById(scope.orgId, id);
    return toView(after ?? row, await isellImportRepository.requesterName(row.requestedBy));
  },

  /** Daily job and on-read helper: deletes the sealed data of every import whose 7-day hold ran out. */
  async purgeExpired(now: Date = new Date()): Promise<number> {
    return isellImportRepository.purgeExpiredReviews(now);
  },
};
