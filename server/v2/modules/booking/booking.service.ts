import { bookingRepository } from "./booking.repository";
import { withoutProtectedKeys } from "../quote/quote-child.validator";
import { assertBookingWritable, assertBookingDealWritable } from "./booking-access";
import type { BookingChildKind } from "./booking.types";
import { newQuoteRepository } from "../quote/quote.repository";
import { refreshBookingPricePerPerson } from "../quote/quote-price-per-person.service";
import { pricePerPersonText } from "../../utils/customer-price";
import { quoteImageRepository } from "../quote/quote-image.repository";
import { transactionRepository } from "../transaction/transaction.repository";
import { neonClientRepository } from "../neon-client/neon-client.repository";
import { vipEnrollmentService } from "../../../services/vipEnrollment.service";
import { referralService } from "../referral/referral.service";
import { tagService } from "../tag/tag.service";
import { taskService } from "../task/task.service";
import { walletService } from "../wallet/wallet.service";
import { fireAutoTriggerForClient } from "../sms/sms.service";
import { bookingChecklistSync } from "../booking-checklist/booking-checklist-sync.service";
import { tourOperatorLinkService } from "../tour-operator/tour-operator-link.service";
import { AppError } from "../../utils/error-handler";
import { assertValidStarRating } from "../quote/quote-child.validator";
import type { Scope } from "../../utils/scope";
import { withDbTransaction } from "../../config/database";
import { isellCatalogueService } from "../isell-catalogue/isell-catalogue.service";
import { normaliseNewHaysRef, requireHaysRef } from "../../utils/hays-ref";
import { activityLogService } from "../activity-log/activity-log.service";
import { recordCatalogueCreates } from "../../settings/catalogue-history/catalogue-history.record";
import type {
  InsertBooking,
  InsertBookingFlight,
  InsertBookingAccomodation,
  InsertBookingTransfer,
  InsertBookingCarHire,
  InsertBookingAttractionTicket,
  InsertBookingLoungePass,
  InsertBookingAirportParking,
  InsertBookingCruise,
  InsertBookingCruiseItemExtra,
  InsertBookingCruiseItinerary,
} from "@shared/schema";

type ScopeOrTrusted = Scope | { orgId: null };

function effectiveOrgId(scope: ScopeOrTrusted): string | null {
  if (scope.orgId === null) return null;
  if ((scope as Scope).orgRole === "platform_admin") return null;
  return (scope as Scope).orgId || null;
}

async function assertBookingInScope(id: string, scope: ScopeOrTrusted) {
  if (effectiveOrgId(scope) === null) return;
  const ok = await bookingRepository.bookingInScope(id, scope);
  if (!ok) throw new AppError("Booking not found", 404);
}

async function assertTransactionInScope(transactionId: string, scope: ScopeOrTrusted) {
  if (effectiveOrgId(scope) === null) return;
  const ok = await bookingRepository.transactionInScope(transactionId, scope);
  if (!ok) throw new AppError("Booking not found", 404);
}

// Writes use the shop-pinned write scope (403 for another shop's booking, 404 otherwise); reads above
// keep the org-wide record scope. See booking-access.ts.
const assertBookingInScopeForWrite = assertBookingWritable;
const assertTransactionInScopeForWrite = assertBookingDealWritable;

/** A child row is only reachable through its OWN booking: the booking named in the path must pass the
 *  write scope and the child must belong to it. Anything else is a 404. */
async function assertChildOfBookingForWrite(kind: BookingChildKind, bookingId: string, childId: string, scope: ScopeOrTrusted) {
  await assertBookingInScopeForWrite(bookingId, scope);
  const owner = await bookingRepository.findChildBookingId(kind, childId);
  if (owner?.toLowerCase() !== bookingId.toLowerCase()) throw new AppError(kind === "flight" ? "Flight not found" : "Accommodation not found", 404);
}

// Total price the customer pays = sales price − discount + service charge.
function calcTotalPrice(salesPrice: unknown, discount: unknown = 0, serviceCharge: unknown = 0): number {
  const price = parseFloat(String(salesPrice ?? 0)) || 0;
  const disc = parseFloat(String(discount ?? 0)) || 0;
  const sc = parseFloat(String(serviceCharge ?? 0)) || 0;
  return price - disc + sc;
}

// Price per person splits the total price (sales − discount + service charge) across passengers.
// Wallet credit is a payment method, so it does not affect this figure; the param is retained
// for call-site compatibility.
function calcPricePerPerson(salesPrice: unknown, adult: unknown, child: unknown, discount: unknown = 0, serviceCharge: unknown = 0, _walletCredit: unknown = 0): string {
  const adults = parseInt(String(adult ?? 0), 10) || 0;
  const children = parseInt(String(child ?? 0), 10) || 0;
  const total = adults + children;
  const netPrice = calcTotalPrice(salesPrice, discount, serviceCharge);
  return total > 0 ? (netPrice / total).toFixed(2) : "0.00";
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

interface BookingRelationData extends CruisePayloadData {
  // null removes the row on update; undefined leaves it untouched.
  outboundFlight?: Partial<InsertBookingFlight> | null;
  inboundFlight?: Partial<InsertBookingFlight> | null;
  primaryAccommodation?: Partial<InsertBookingAccomodation> | null;
  transfers?: Record<string, unknown>[];
  carHires?: Record<string, unknown>[];
  attractionTickets?: Record<string, unknown>[];
  loungePasses?: Record<string, unknown>[];
  airportParkings?: Record<string, unknown>[];
  extraAccommodations?: Record<string, unknown>[];
  childAges?: any[];
  /** Hotels and resorts to add to the catalogue when this booking is saved (see isell-catalogue). */
  pendingCatalogue?: unknown;
}

type UpdateBookingPayload = Partial<InsertBooking> & BookingRelationData;

/**
 * hays_ref / supplier_ref are NOT NULL columns, so when the key is present the value
 * must be a non-empty string: it is trimmed, and null / empty / whitespace is a 400.
 *
 * The HAYS Ref must be HAY- plus 7 or 8 digits (normalised to upper case). Older bookings
 * hold other formats and the edit form resends the stored value on every save, so the
 * format is only enforced when the value differs from `storedHaysRef`.
 */
function normaliseBookingRefs(
  data: UpdateBookingPayload,
  storedHaysRef?: string | null,
): Partial<Pick<InsertBooking, "hays_ref" | "supplier_ref">> {
  const out: Partial<Pick<InsertBooking, "hays_ref" | "supplier_ref">> = {};
  for (const key of ["hays_ref", "supplier_ref"] as const) {
    if (!(key in data)) continue;
    const raw: unknown = data[key];
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) throw new AppError("Reference cannot be empty", 400);
    if (key === "hays_ref" && trimmed !== (storedHaysRef ?? "").trim()) {
      out[key] = requireHaysRef(trimmed);
    } else {
      out[key] = trimmed;
    }
  }
  return out;
}

// Build the cruise persistence payload from a form payload, or null when no
// cruise data is present (so non-cruise bookings never touch booking_cruise).
function buildCruiseData(src: CruisePayloadData & { main_tour_operator_id?: unknown }): Record<string, unknown> | null {
  const { cruiseTitle, cruiseLine, shipName, cruiseDate, cabinType, cabinNumber, embarkation, debarkation, cruiseExtras, cruiseItinerary, preCruiseStay, postCruiseStay } = src;
  const hasCruise = !!(cruiseLine || shipName || cruiseTitle || cruiseDate || cabinType || cabinNumber || embarkation || debarkation || cruiseExtras || (Array.isArray(cruiseItinerary) && cruiseItinerary.length));
  if (!hasCruise) return null;
  return { cruiseTitle, cruiseLine, shipName, cruiseDate, cabinType, cabinNumber, embarkation, debarkation, cruiseExtras, cruiseItinerary, preCruiseStay, postCruiseStay, tourOperatorId: src.main_tour_operator_id ?? null };
}

export const bookingService = {
  async listBookings(scope: ScopeOrTrusted) {
    return bookingRepository.findAllWithImages(scope);
  },

  async getBookingById(id: string, scope: ScopeOrTrusted) {
    await assertBookingInScope(id, scope);
    const b = await bookingRepository.findById(id);
    if (!b) throw new AppError("Booking not found", 404);
    return b;
  },

  async getBookingByTransactionId(transactionId: string, scope: ScopeOrTrusted) {
    await assertTransactionInScope(transactionId, scope);
    const b = await bookingRepository.findByTransactionId(transactionId);
    if (!b) throw new AppError("Booking not found for this transaction", 404);
    return b;
  },

  async getBookingWithDetails(id: string, scope: ScopeOrTrusted) {
    await assertBookingInScope(id, scope);
    const b = await bookingRepository.findWithDetails(id);
    if (!b) throw new AppError("Booking not found", 404);
    const service_commission = await bookingRepository.getServiceCommission(id);
    const extras_total = await bookingRepository.getExtrasTotal(id);
    // Surface the customer-facing total (sales − discount + service charge) and a per-person
    // figure derived from it, so the detail page displays consistent values regardless of any
    // previously-stored price_per_person.
    // Readable but not editable = another shop's deal in the same organisation; the UI hides write controls.
    // A social media manager is read-only on bookings, whatever shop they are in.
    const readOnlyForRole = (scope as Scope).orgRole === "social_media_manager";
    const can_edit = readOnlyForRole ? false : effectiveOrgId(scope) === null ? true : await bookingRepository.bookingInScopeForWrite(id, scope);
    return {
      ...b,
      can_edit,
      service_commission,
      extras_total,
      total_price: (calcTotalPrice(b.sales_price, b.discounts, b.service_charge) + extras_total).toFixed(2),
      // Includes extras not in the package, matching total_price (computed live, so stale saved figures don't show).
      price_per_person: pricePerPersonText({ salesPrice: b.sales_price, discounts: b.discounts, serviceCharge: b.service_charge, extrasTotal: extras_total, adults: b.adult, children: b.child }),
    };
  },

  /**
   * Converts a quote to a booking. A deal holds at most one booking (booking.transaction_id is unique), so when the
   * quote's deal already has one (live, lost or cancelled alike - the row exists either way) the caller must
   * confirm with `confirmSeparateDeal`: without it the answer is 409 DEAL_ALREADY_BOOKED carrying the existing
   * booking's reference; with it the quote is moved to a brand new deal (one DB transaction, see
   * newQuoteRepository.moveQuoteToNewDeal) and converted there exactly like a normal conversion.
   */
  async convertQuoteToBooking(
    quoteId: string,
    rawHaysRef: string,
    supplierRef: string,
    scope: ScopeOrTrusted,
    options: { confirmSeparateDeal?: boolean } = {},
  ) {
    // validate() does not write parsed values back, so normalise here before saving.
    const haysRef = requireHaysRef(rawHaysRef);
    const q = await newQuoteRepository.findById(quoteId);
    if (!q) throw new AppError("Quote not found", 404);

    await assertTransactionInScopeForWrite(q.transaction_id, scope);

    let txn = await transactionRepository.findById(q.transaction_id);
    if (!txn) throw new AppError("Transaction not found", 404);

    // Scope check: the source quote's transaction must belong to caller's org.
    if (scope.orgId && txn.org_id !== scope.orgId) {
      throw new AppError("Quote not found", 404);
    }

    const existingBooking = await bookingRepository.findByTransactionId(q.transaction_id);
    const bookingDetails = existingBooking
      ? {
          existingBooking: {
            id: existingBooking.id,
            haysRef: existingBooking.hays_ref,
            supplierRef: existingBooking.supplier_ref,
            status: existingBooking.booking_status ?? null,
            isActive: existingBooking.is_active !== false,
          },
        }
      : undefined;
    if (existingBooking) {
      // This very quote is the one that was converted: booking it again would book it twice (two
      // commissions, two referral rewards). Refused outright, there is no confirm option.
      if (existingBooking.quote_id === quoteId) {
        throw new AppError(
          "This quote was already converted to a booking.",
          409,
          true,
          "QUOTE_ALREADY_CONVERTED",
          bookingDetails,
        );
      }
      if (!options.confirmSeparateDeal) {
        throw new AppError(
          "This deal already has a booking. Converting this quote will create a separate deal.",
          409,
          true,
          "DEAL_ALREADY_BOOKED",
          bookingDetails,
        );
      }
    }

    // Everything that writes the booking (the move to a separate deal, the booking row, its copied children,
    // images, per-person price, quote link and the deal's status) is ONE database transaction: a failure
    // anywhere leaves the quote on its original deal and no booking behind. Side effects (tasks, VIP badge,
    // referral, SMS) run after it commits.
    let dealId = q.transaction_id;
    const b = await bookingRepository.runInTransaction(async () => {
      if (existingBooking) {
        // Re-checked under the quote's row lock: it is still on the deal we looked at, and that deal still
        // has a (different) booking. Otherwise nothing is moved and the caller gets a 409.
        const moved = await newQuoteRepository.moveQuoteToNewDeal(quoteId, {
          fromTransactionId: q.transaction_id,
          userId: "userId" in scope ? scope.userId : null,
          name: null,
        });
        if (!moved.ok) {
          throw new AppError(
            moved.code === "QUOTE_ALREADY_CONVERTED"
              ? "This quote was already converted to a booking."
              : "This quote or its deal changed while you were converting it. Please check it and try again.",
            409,
            true,
            moved.code,
            moved.existingBooking ? { existingBooking: moved.existingBooking } : undefined,
          );
        }
        dealId = moved.transactionId;
      }

      const created = await bookingRepository.create({
        transaction_id: dealId,
        holiday_type_id: q.holiday_type_id,
        hays_ref: haysRef,
        supplier_ref: supplierRef,
        sales_price: q.sales_price,
        package_commission: q.package_commission,
        travel_date: q.travel_date,
        title: q.title,
        discounts: q.discounts,
        service_charge: q.service_charge,
        num_of_nights: q.num_of_nights,
        pets: q.pets,
        cottage_id: q.cottage_id,
        lodge_id: q.lodge_id,
        lodge_type: q.lodge_type,
        transfer_type: q.transfer_type,
        infant: q.infant || 0,
        child: q.child || 0,
        adult: q.adult || 0,
        price_per_person: calcPricePerPerson(q.sales_price, q.adult, q.child, q.discounts, q.service_charge),
        booking_status: 'BOOKED',
        main_tour_operator_id: q.main_tour_operator_id,
        deal_type: q.deal_type,
        pre_booked_seats: q.pre_booked_seats,
        flight_meals: q.flight_meals,
      });

      const quoteDetails = await newQuoteRepository.findWithDetails(quoteId);
      if (quoteDetails) {
        for (const f of quoteDetails.flights || []) {
          await bookingRepository.addFlight({
            booking_id: created.id,
            flight_number: f.flight_number,
            flight_ref: f.flight_ref,
            departing_airport_id: f.departing_airport_id,
            arrival_airport_id: f.arrival_airport_id,
            tour_operator_id: f.tour_operator_id,
            flight_type: f.flight_type,
            departure_date_time: f.departure_date_time,
            arrival_date_time: f.arrival_date_time,
            is_included_in_package: f.is_included_in_package,
            cost: f.cost,
            commission: f.commission,
          } as InsertBookingFlight);
        }
        for (const a of quoteDetails.accommodations || []) {
          await bookingRepository.addAccommodation({
            booking_id: created.id,
            booking_ref: a.booking_ref,
            tour_operator_id: a.tour_operator_id,
            no_of_nights: a.no_of_nights,
            room_type: a.room_type,
            board_basis_id: a.board_basis_id,
            check_in_date_time: a.check_in_date_time,
            stay_type: a.stay_type,
            is_primary: a.is_primary,
            is_included_in_package: a.is_included_in_package,
            cost: a.cost,
            commission: a.commission,
            accomodation_id: a.accomodation_id,
            star_rating: a.star_rating,
          } as InsertBookingAccomodation);
        }
        for (const t of quoteDetails.transfers || []) {
          await bookingRepository.addTransfer({
            booking_id: created.id,
            booking_ref: t.booking_ref,
            tour_operator_id: t.tour_operator_id,
            pick_up_location: t.pick_up_location,
            drop_off_location: t.drop_off_location,
            pick_up_time: t.pick_up_time,
            drop_off_time: t.drop_off_time,
            is_included_in_package: t.is_included_in_package,
            cost: t.cost,
            commission: t.commission,
            note: t.note,
          } as InsertBookingTransfer);
        }
        for (const c of quoteDetails.carHires || []) {
          await bookingRepository.addCarHire({
            booking_id: created.id,
            booking_ref: c.booking_ref,
            tour_operator_id: c.tour_operator_id,
            pick_up_location: c.pick_up_location,
            drop_off_location: c.drop_off_location,
            pick_up_time: c.pick_up_time,
            drop_off_time: c.drop_off_time,
            no_of_days: c.no_of_days,
            driver_age: c.driver_age,
            is_included_in_package: c.is_included_in_package,
            cost: c.cost,
            commission: c.commission,
          } as InsertBookingCarHire);
        }
        for (const t of quoteDetails.attractionTickets || []) {
          await bookingRepository.addAttractionTicket({
            booking_id: created.id,
            booking_ref: t.booking_ref,
            tour_operator_id: t.tour_operator_id,
            ticket_type: t.ticket_type,
            date_of_visit: t.date_of_visit,
            cost: t.cost,
            commission: t.commission,
            number_of_tickets: t.number_of_tickets,
            is_included_in_package: t.is_included_in_package,
          } as InsertBookingAttractionTicket);
        }
        for (const p of quoteDetails.loungePasses || []) {
          await bookingRepository.addLoungePass({
            booking_id: created.id,
            booking_ref: p.booking_ref,
            terminal: p.terminal,
            airport_id: p.airport_id,
            date_of_usage: p.date_of_usage,
            tour_operator_id: p.tour_operator_id,
            cost: p.cost,
            commission: p.commission,
            is_included_in_package: p.is_included_in_package,
            note: p.note,
          } as InsertBookingLoungePass);
        }
        for (const p of quoteDetails.airportParkings || []) {
          await bookingRepository.addAirportParking({
            booking_id: created.id,
            booking_ref: p.booking_ref,
            airport_id: p.airport_id,
            parking_type: p.parking_type,
            parking_date: p.parking_date,
            car_make: p.car_make,
            car_model: p.car_model,
            colour: p.colour,
            car_reg_number: p.car_reg_number,
            duration: p.duration,
            tour_operator_id: p.tour_operator_id,
            is_included_in_package: p.is_included_in_package,
            cost: p.cost,
            commission: p.commission,
          } as InsertBookingAirportParking);
        }
        for (const c of quoteDetails.cruises || []) {
          const bookingCruise = await bookingRepository.addCruise({
            booking_id: created.id,
            tour_operator_id: c.tour_operator_id,
            cruise_line: c.cruise_line,
            ship: c.ship,
            cruise_date: c.cruise_date,
            cabin_type: c.cabin_type,
            cruise_name: c.cruise_name,
            pre_cruise_stay: c.pre_cruise_stay,
            post_cruise_stay: c.post_cruise_stay,
          } as InsertBookingCruise);
          for (const extra of c.extras || []) {
            await bookingRepository.addCruiseItemExtra({
              booking_cruise_id: bookingCruise.id,
              cruise_extra_id: extra.cruise_extra_id,
            } as InsertBookingCruiseItemExtra);
          }
          for (const item of c.itinerary || []) {
            await bookingRepository.addCruiseItinerary({
              booking_cruise_id: bookingCruise.id,
              day_number: item.day_number,
              description: item.description,
            } as InsertBookingCruiseItinerary);
          }
        }

        const childAges = (quoteDetails.passengers || [])
          .filter((p: any) => p.type === "child")
          .map((p: any) => Number(p.age) || 0);
        if (childAges.length > 0) {
          await newQuoteRepository.replaceChildPassengers(created.id, "booking", childAges);
        }
      }

      const quoteImgs = await quoteImageRepository.getByQuoteId(quoteId);
      if (quoteImgs.length > 0) {
        await bookingRepository.addImages(
          created.id,
          quoteImgs
            .filter((img): img is typeof img & { url: string } => !!img.url)
            .map((img) => ({ url: img.url, isPrimary: img.isPrimary })),
        );
      }

      // The extras were copied after the booking row, so its per person (which includes the
      // extras not in the package) is recomputed now that they are in place.
      await refreshBookingPricePerPerson(created.id);

      // Record which quote converted to this booking; there is no WON status on the quote.
      // The deal is won when transaction.status = 'on_booking' and booking.quote_id points here.
      await bookingRepository.update(created.id, { quote_id: quoteId });
      // is_active:true in the same UPDATE: an earlier "quote lost" may have switched the deal off, and a
      // live booking must never sit on an inactive deal.
      await transactionRepository.update(dealId, { status: 'on_booking', is_active: true });
      return created;
    });
    if (dealId !== q.transaction_id) {
      const newTxn = await transactionRepository.findById(dealId);
      if (!newTxn) throw new AppError("Transaction not found", 404);
      txn = newTxn;
    }

    // A new booking starts its checklist from what the client already has saved (best effort, never throws).
    await bookingChecklistSync.syncBooking(b.id);

    // Converting a quote into a booking: close out the quote's open tasks.
    // Best-effort — must never block the conversion.
    try {
      await taskService.completeByEntity("quote", quoteId);
    } catch (err) {
      console.error('COMPLETE QUOTE TASKS (booking.service) - error:', err);
    }

    if (txn.client_id) {
      const bookingCount = await bookingRepository.countByClientId(txn.client_id);
      if (bookingCount >= 3) {
        await neonClientRepository.update(txn.client_id, { badge: 'VIP Client' });
      }

      const client = await neonClientRepository.findById(txn.client_id);
      await vipEnrollmentService.enrollClient(txn.client_id);

      await referralService.ensureReferralForBooking({ client, booking: b, transactionId: dealId });
    }

    if (txn.client_id) {
      // Fire auto-SMS templates with autoTrigger='on_booking_create'. Best-effort:
      // never blocks or fails the booking. 5-minute dedupe window guards against
      // duplicate event processing.
      const dedupeSince = new Date(Date.now() - 5 * 60 * 1000);
      void fireAutoTriggerForClient({
        clientId: txn.client_id,
        autoTrigger: 'on_booking_create',
        triggerSource: 'booking.convertQuoteToBooking',
        // The booking that was just created: its reference, destination and dates, its deal's agent (homeworker check)
        // and the duplicate guard are all about THIS booking, so two bookings in a row each get a confirmation.
        bookingId: b.id,
        dedupeSince,
      });
    }

    activityLogService.recordEntity(scope, "booking.create", { type: "booking", id: b.id, label: b.hays_ref }, { summary: "Created a booking from a quote" });
    return { ...b, client_id: txn.client_id ?? null };
  },

  async createBooking(rawData: InsertBooking & { childAges?: any[] }, scope: ScopeOrTrusted) {
    // A non-empty HAYS Ref must be in the HAY- format; it is saved in canonical form.
    const haysRef = normaliseNewHaysRef(rawData.hays_ref);
    const data = haysRef ? { ...rawData, hays_ref: haysRef } : rawData;
    await assertTransactionInScopeForWrite(data.transaction_id, scope);
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, data, async () => []);

    const txn = await transactionRepository.findById(data.transaction_id);
    if (!txn) throw new AppError("Transaction not found", 404);
    if (scope.orgId && txn.org_id !== scope.orgId) {
      throw new AppError("Transaction not found", 404);
    }

    const existingBooking = await bookingRepository.findByTransactionId(data.transaction_id);
    if (existingBooking) throw new AppError("Transaction already has a booking", 400);

    const { childAges, ...bookingFields } = data;
    const b = await bookingRepository.create({
      ...bookingFields,
      price_per_person: calcPricePerPerson(data.sales_price, data.adult, data.child, data.discounts, data.service_charge, data.wallet_credit),
    });
    // is_active:true in the same UPDATE (see convertQuoteToBooking).
    await transactionRepository.update(data.transaction_id, { status: 'on_booking', is_active: true });

    await bookingChecklistSync.syncBooking(b.id);

    if (childAges !== undefined) {
      await newQuoteRepository.replaceChildPassengers(b.id, "booking", childAges);
    }

    const walletCreditAmount = parseFloat(String(data.wallet_credit ?? 0)) || 0;
    if (walletCreditAmount > 0 && txn.client_id) {
      await walletService.applyBookingCredit(txn.client_id, b.id, walletCreditAmount, scope);
    }

    if (txn.client_id) {
      const bookingCount = await bookingRepository.countByClientId(txn.client_id);
      if (bookingCount >= 3) {
        await neonClientRepository.update(txn.client_id, { badge: 'VIP Client' });
      }

      const client = await neonClientRepository.findById(txn.client_id);
      await vipEnrollmentService.enrollClient(txn.client_id);

      await referralService.ensureReferralForBooking({ client, booking: b, transactionId: data.transaction_id });

      // Auto-fire SMS for on_booking_create — best-effort.
      const dedupeSince = new Date(Date.now() - 5 * 60 * 1000);
      void fireAutoTriggerForClient({
        clientId: txn.client_id,
        autoTrigger: 'on_booking_create',
        triggerSource: 'booking.createBooking',
        // The booking that was just created: its reference, destination and dates, its deal's agent (homeworker check)
        // and the duplicate guard are all about THIS booking, so two bookings in a row each get a confirmation.
        bookingId: b.id,
        dedupeSince,
      });
    }

    activityLogService.recordEntity(scope, "booking.create", { type: "booking", id: b.id, label: b.hays_ref }, { summary: "Created a booking" });
    return b;
  },

  async updateBooking(id: string, rawData: UpdateBookingPayload, scope: ScopeOrTrusted) {
    await assertBookingInScopeForWrite(id, scope);
    assertValidStarRating(rawData.primaryAccommodation);
    (rawData.extraAccommodations ?? []).forEach((extra) => assertValidStarRating(extra as { star_rating?: unknown }));
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, rawData, () => bookingRepository.findTourOperatorIds(id));
    // The stored HAYS Ref is only needed to skip the format check for an unchanged legacy value.
    const stored = "hays_ref" in rawData ? await bookingRepository.findById(id) : undefined;
    const data: UpdateBookingPayload = { ...rawData, ...normaliseBookingRefs(rawData, stored?.hays_ref) };

    const {
      outboundFlight, inboundFlight, primaryAccommodation,
      transfers, carHires, attractionTickets, loungePasses, airportParkings, extraAccommodations,
      childAges, pendingCatalogue,
      cruiseTitle, cruiseLine, shipName, cruiseDate, cabinType, cabinNumber, embarkation, debarkation, cruiseExtras, cruiseOnly, preCruiseStay, postCruiseStay, cruiseItinerary,
      ...bookingFields
    } = data;

    const cruiseData = buildCruiseData(data);

    const bookingData: Partial<InsertBooking> = {};
    const directFields: (keyof InsertBooking)[] = [
      'holiday_type_id', 'sales_price', 'package_commission', 'travel_date',
      'discounts', 'service_charge', 'wallet_credit', 'num_of_nights', 'pets', 'cottage_id',
      'lodge_id', 'lodge_type', 'transfer_type', 'booking_status',
      'main_tour_operator_id', 'deal_type', 'pre_booked_seats', 'flight_meals',
      'infant', 'child', 'adult', 'title', 'hays_ref', 'supplier_ref',
      'price_per_person',
    ];
    for (const key of directFields) {
      if (key in bookingFields) {
        (bookingData[key] as InsertBooking[typeof key]) = (bookingFields as Record<string, unknown>)[key] as InsertBooking[typeof key];
      }
    }

    let prevWalletCredit = 0;
    if ('sales_price' in bookingData || 'adult' in bookingData || 'child' in bookingData || 'discounts' in bookingData || 'service_charge' in bookingData || 'wallet_credit' in bookingData) {
      const current = await bookingRepository.findById(id);
      if (current) {
        prevWalletCredit = parseFloat(String(current.wallet_credit ?? 0)) || 0;
        bookingData.price_per_person = calcPricePerPerson(
          bookingData.sales_price ?? current.sales_price,
          bookingData.adult ?? current.adult,
          bookingData.child ?? current.child,
          bookingData.discounts ?? current.discounts,
          bookingData.service_charge ?? current.service_charge,
          bookingData.wallet_credit ?? current.wallet_credit,
        );
      }
    }

    // Only a move INTO lost is logged as deal.lost (the repository stamps lost_at the same way).
    const wasLost = bookingData.booking_status === 'LOST' ? (await bookingRepository.findById(id))?.booking_status === 'LOST' : true;
    // The booking rows and any hotel or resort added from iSell are ONE transaction: if anything fails nothing is kept.
    const b = await withDbTransaction(async () => {
      const resolved = await isellCatalogueService.resolve(scope as Scope, { pendingCatalogue, primaryAccommodation: primaryAccommodation as Record<string, unknown> | null | undefined, extraAccommodations });
      const b = Object.keys(bookingData).length > 0
        ? await bookingRepository.update(id, bookingData)
        : await bookingRepository.findById(id);
      if (!b) throw new AppError("Booking not found", 404);
      if (bookingData.booking_status === 'LOST' && !wasLost) {
        activityLogService.recordEntity(scope, "deal.lost", { type: "deal", id: b.transaction_id }, { summary: "Marked a deal as lost" });
      }

      // Contract: absent = untouched; explicit null = delete that flight / the primary accommodation.
      if (outboundFlight === null) {
        await bookingRepository.deleteFlightsByType(id, "outbound");
      } else if (outboundFlight) {
        await bookingRepository.upsertFlightByType(id, "outbound", outboundFlight);
      }
      if (inboundFlight === null) {
        await bookingRepository.deleteFlightsByType(id, "inbound");
      } else if (inboundFlight) {
        await bookingRepository.upsertFlightByType(id, "inbound", inboundFlight);
      }
      if (primaryAccommodation === null) {
        await bookingRepository.deletePrimaryAccommodation(id);
      } else if (primaryAccommodation) {
        await bookingRepository.upsertPrimaryAccommodation(id, resolved.primaryAccommodation as typeof primaryAccommodation);
      }
      if (transfers !== undefined) {
        await bookingRepository.replaceTransfers(id, transfers);
      }
      if (carHires !== undefined) {
        await bookingRepository.replaceCarHires(id, carHires);
      }
      if (attractionTickets !== undefined) {
        await bookingRepository.replaceAttractionTickets(id, attractionTickets);
      }
      if (loungePasses !== undefined) {
        await bookingRepository.replaceLoungePasses(id, loungePasses);
      }
      if (airportParkings !== undefined) {
        await bookingRepository.replaceAirportParkings(id, airportParkings);
      }
      if (resolved.extraAccommodations !== undefined) {
        await bookingRepository.replaceExtraAccommodations(id, resolved.extraAccommodations);
      }
      if ([transfers, carHires, attractionTickets, loungePasses, airportParkings, resolved.extraAccommodations].some((x) => x !== undefined)) {
        await refreshBookingPricePerPerson(id);
      }
      return b;
    });
    if (cruiseData) {
      recordCatalogueCreates("cruise-extras", (await bookingRepository.upsertCruise(id, cruiseData)) ?? []);
    }

    if (childAges !== undefined) {
      await newQuoteRepository.replaceChildPassengers(id, "booking", childAges);
    }

    // The referral reward follows the booking's CURRENT state on every save (state-based, so a failed run is
    // retried by the next save). It must never fail the booking save itself: log and carry on.
    if (b.transaction_id) {
      try {
        await referralService.syncForBookingState({ transactionId: b.transaction_id, booking: b });
      } catch (err) {
        console.error('REFERRAL SYNC (booking.service) - error:', err);
      }
    }

    if (bookingData.package_commission !== undefined && b.transaction_id) {
      await referralService.syncCommissionByTransaction(
        b.transaction_id,
        String(bookingData.package_commission)
      );
    }

    if (bookingData.travel_date !== undefined && b.transaction_id) {
      await referralService.syncTravelDateByTransaction(
        b.transaction_id,
        String(bookingData.travel_date)
      );
    }

    // The return date (travel date + nights) decides whether passports are valid for the trip.
    if (bookingData.travel_date !== undefined || bookingData.num_of_nights !== undefined) {
      await bookingChecklistSync.syncBooking(id);
    }

    if ('wallet_credit' in bookingData && b.transaction_id) {
      const newWalletCredit = parseFloat(String(bookingData.wallet_credit ?? 0)) || 0;
      if (newWalletCredit !== prevWalletCredit) {
        const txn = await transactionRepository.findById(b.transaction_id);
        if (txn?.client_id) {
          await walletService.adjustBookingCredit(txn.client_id, b.id, newWalletCredit);
        }
      }
    }

    activityLogService.recordEntity(scope, "booking.update", { type: "booking", id, label: b.hays_ref }, { summary: "Edited a booking" });
    return bookingRepository.findWithDetails(id);
  },

  async deleteBooking(id: string, scope: ScopeOrTrusted) {
    await assertBookingInScopeForWrite(id, scope);
    const booking = await bookingRepository.findById(id);
    if (booking?.transaction_id) {
      await referralService.voidReferralsByTransaction(booking.transaction_id);
    }
    await bookingRepository.remove(id);
    activityLogService.recordEntity(scope, "booking.delete", { type: "booking", id, label: booking?.hays_ref }, { summary: "Deleted a booking" });
  },

  async addFlight(bookingId: string, flightData: Omit<InsertBookingFlight, 'booking_id'>, scope: ScopeOrTrusted) {
    await assertBookingInScopeForWrite(bookingId, scope);
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, flightData, async () => []);
    return bookingRepository.addFlight({ ...withoutProtectedKeys(flightData), booking_id: bookingId });
  },

  async removeFlight(bookingId: string, flightId: string, scope: ScopeOrTrusted) {
    await assertChildOfBookingForWrite("flight", bookingId, flightId, scope);
    await bookingRepository.removeFlight(flightId);
  },

  async addAccommodation(bookingId: string, accommodationData: Omit<InsertBookingAccomodation, 'booking_id'>, scope: ScopeOrTrusted) {
    await assertBookingInScopeForWrite(bookingId, scope);
    await tourOperatorLinkService.assertPayloadOperatorsLinked(scope, accommodationData, async () => []);
    return bookingRepository.addAccommodation({ ...withoutProtectedKeys(accommodationData), booking_id: bookingId });
  },

  async removeAccommodation(bookingId: string, accommodationId: string, scope: ScopeOrTrusted) {
    await assertChildOfBookingForWrite("accommodation", bookingId, accommodationId, scope);
    await bookingRepository.removeAccommodation(accommodationId);
  },

  async getBookingTags(id: string, scope: ScopeOrTrusted) {
    await assertBookingInScope(id, scope);
    return tagService.getBookingTags(id);
  },

  async updateBookingTags(id: string, tags: string[], scope: ScopeOrTrusted) {
    await assertBookingInScopeForWrite(id, scope);
    await tagService.updateBookingTags(id, tags);
    return tagService.getBookingTags(id);
  },
};
