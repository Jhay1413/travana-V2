import { enquiryTableRepository } from "./enquiry.repository";
import { transactionRepository } from "../transaction/transaction.repository";
import { bookingRepository } from "../booking/booking.repository";
import { AppError } from "../../utils/error-handler";
import { refuseDealWrite } from "../../utils/deal-access";
import type { InsertEnquiryTable } from "@shared/schema";
import type { ScopeOrTrusted } from "../../utils/scope-conditions";
import { pickEditableEnquiryFields } from "./enquiry.types";
import { activityLogService } from "../activity-log/activity-log.service";

async function assertEnquiryInScope(id: string, scope: ScopeOrTrusted) {
  const ok = await enquiryTableRepository.enquiryInScope(id, scope);
  if (!ok) throw new AppError("Enquiry not found", 404);
}

async function assertTransactionInScope(transactionId: string, scope: ScopeOrTrusted) {
  const ok = await enquiryTableRepository.transactionInScope(transactionId, scope);
  if (!ok) throw new AppError("Enquiry not found", 404);
}

// Writes use the shop-pinned write scope (403 for another shop's deal, 404 otherwise).
async function assertEnquiryWritable(id: string, scope: ScopeOrTrusted) {
  if (await enquiryTableRepository.enquiryInScopeForWrite(id, scope)) return;
  refuseDealWrite(await enquiryTableRepository.enquiryInScope(id, scope), "Enquiry not found");
}

async function assertDealWritable(transactionId: string, scope: ScopeOrTrusted) {
  if (await enquiryTableRepository.transactionInScopeForWrite(transactionId, scope)) return;
  refuseDealWrite(await enquiryTableRepository.transactionInScope(transactionId, scope), "Enquiry not found");
}

export const newEnquiryService = {
  async listEnquiries(scope: ScopeOrTrusted) {
    return enquiryTableRepository.findAll(scope);
  },

  async getEnquiryById(id: string, scope: ScopeOrTrusted) {
    await assertEnquiryInScope(id, scope);
    const enquiry = await enquiryTableRepository.findById(id);
    if (!enquiry) throw new AppError("Enquiry not found", 404);
    return enquiry;
  },

  async getEnquiryByTransactionId(transactionId: string, scope: ScopeOrTrusted) {
    await assertTransactionInScope(transactionId, scope);
    const enquiry = await enquiryTableRepository.findByTransactionId(transactionId);
    if (!enquiry) throw new AppError("Enquiry not found for this transaction", 404);
    return enquiry;
  },

  async getEnquiryWithRelations(id: string, scope: ScopeOrTrusted) {
    await assertEnquiryInScope(id, scope);
    const enquiry = await enquiryTableRepository.findWithRelations(id);
    if (!enquiry) throw new AppError("Enquiry not found", 404);
    return enquiry;
  },

  async createEnquiry(data: InsertEnquiryTable, scope: ScopeOrTrusted) {
    if (data.transaction_id) {
      await assertDealWritable(data.transaction_id, scope);
    }
    // Only the enquiry's own columns plus the deal it hangs off (checked above) reach the insert.
    const fields = pickEditableEnquiryFields(data as unknown as Record<string, unknown>);
    const created = await enquiryTableRepository.create({ ...fields, transaction_id: data.transaction_id } as InsertEnquiryTable);
    activityLogService.recordEntity(scope, "enquiry.create", { type: "enquiry", id: created.id }, { summary: "Created an enquiry" });
    return created;
  },

  async updateEnquiry(id: string, data: Partial<InsertEnquiryTable>, relations: any, scope: ScopeOrTrusted) {
    await assertEnquiryWritable(id, scope);
    // Whitelist the editable columns: transaction_id, org / branch, deleted_at, id... can never be set from a body.
    const fields = pickEditableEnquiryFields(data as unknown as Record<string, unknown>) as Partial<InsertEnquiryTable>;
    // Only a move INTO lost is logged (and stamped lost_at by the repository), not a re-save of a lost enquiry.
    const wasLost = fields.status === 'LOST' ? (await enquiryTableRepository.findById(id))?.status === 'LOST' : true;
    const enquiry = await enquiryTableRepository.update(id, fields);
    if (!enquiry) throw new AppError("Enquiry not found", 404);

    if (fields.status === 'LOST' && !wasLost) {
      activityLogService.recordEntity(scope, "deal.lost", { type: "deal", id: enquiry.transaction_id }, { summary: "Marked a deal as lost" });
    }

    if (fields.status === 'LOST' && enquiry.transaction_id) {
      // A deal that holds a LIVE booking (not lost, not cancelled) was won; only the enquiry is lost, so the
      // deal stays active. Decided by the booking row itself, not by the deal's stage label.
      const booking = await bookingRepository.findByTransactionId(enquiry.transaction_id);
      const hasLiveBooking = !!booking && booking.booking_status !== 'LOST' && booking.is_active !== false;
      if (!hasLiveBooking) {
        await transactionRepository.update(enquiry.transaction_id, { is_active: false });
      }
    }

    if (relations) {
      await enquiryTableRepository.clearRelations(id);
      if (relations.destinations?.length) {
        for (const destId of relations.destinations) {
          await enquiryTableRepository.addDestination(id, destId);
        }
      }
      if (relations.resorts?.length) {
        for (const resortId of relations.resorts) {
          await enquiryTableRepository.addResort(id, resortId);
        }
      }
      if (relations.accommodations?.length) {
        for (const accommodationId of relations.accommodations) {
          await enquiryTableRepository.addAccommodation(id, accommodationId);
        }
      }
      if (relations.boardBases?.length) {
        for (const bbId of relations.boardBases) {
          await enquiryTableRepository.addBoardBasis(id, bbId);
        }
      }
      if (relations.departureAirports?.length) {
        for (const airportId of relations.departureAirports) {
          await enquiryTableRepository.addDepartureAirport(id, airportId);
        }
      }
      if (relations.passengers?.length) {
        for (const p of relations.passengers) {
          await enquiryTableRepository.addPassenger(id, p.type, p.age);
        }
      }
    }

    activityLogService.recordEntity(scope, "enquiry.update", { type: "enquiry", id }, { summary: "Edited an enquiry", metadata: { fields: Object.keys(fields) } });
    return enquiryTableRepository.findWithRelations(id);
  },

  /**
   * Soft delete: stamps deleted_at (every enquiry read filters it out). If the
   * deal is still at the enquiry stage, its transaction is deactivated so the
   * pipeline doesn't keep an enquiry-less card — same as marking LOST. A
   * transaction that has already moved on to a quote/booking is left alone.
   */
  async deleteEnquiry(id: string, scope: ScopeOrTrusted) {
    await assertEnquiryWritable(id, scope);
    const enquiry = await enquiryTableRepository.findById(id);
    if (!enquiry) throw new AppError("Enquiry not found", 404);

    const deletedBy = "userId" in scope ? scope.userId : null;
    await enquiryTableRepository.softDelete(id, deletedBy);

    if (enquiry.transaction_id) {
      const txn = await transactionRepository.findById(enquiry.transaction_id);
      if (txn?.status === "on_enquiry") {
        await transactionRepository.update(txn.id, { is_active: false });
      }
    }
    activityLogService.recordEntity(scope, "enquiry.delete", { type: "enquiry", id }, { summary: "Deleted an enquiry" });
  },
};
