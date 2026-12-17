import type { PassengerGap, PickUpMethod, BookingDocSection } from "@shared/booking-checklist";
import type { ChecksState } from "../departures/departures.types";

export type { ChecksState };

/** The four ticks a person can set or that the system derives, plus the pick-up that is manual only. */
export type FourStepKey = "passportInfo" | "ticketsInHouse" | "checkIn" | "ticketsPickUp";
export type DerivedStepKey = "passportInfo" | "ticketsInHouse" | "checkIn";

export type ActorType = "staff" | "client" | "system";

/** Who caused a change: staff (a real user), the client (Customer Hub), or the system (a read-time sync). */
export interface ChecklistActor {
  type: ActorType;
  id: string | null;
  name: string | null;
}

export const SYSTEM_ACTOR: ChecklistActor = { type: "system", id: null, name: "System" };
export const CUSTOMER_HUB_ACTOR: ChecklistActor = { type: "client", id: null, name: "Customer Hub" };

/** One saved passenger of the client, as the rules need it. `id` is "lead" when the lead has no row yet. */
export interface PassengerFact {
  id: string;
  isLead: boolean;
  name: string;
  dateOfBirth: string | null;
  passportNumber: string | null;
  passportExpiry: string | null;
  passportNonUk: boolean;
  nationality: string | null;
}

/** The true/false conditions the derived steps follow. */
export interface Conditions {
  passportInfo: boolean;
  ticketsInHouse: boolean;
  checkIn: boolean;
}

/** A history row waiting to be written. */
export interface HistoryDraft {
  kind: string;
  what: string;
  effect: string | null;
}

/** The booking's own facts (no money amounts). */
export interface BookingFacts {
  bookingId: string;
  transactionId: string;
  clientId: string;
  orgId: string;
  title: string | null;
  destination: string | null;
  reference: string;
  travelDate: string;
  nights: number;
  adult: number;
  child: number;
  infant: number;
  operatorName: string | null;
  /** The due date in force (YYYY-MM-DD): a date moved on Balances, else travel date minus the operator's weeks. */
  effectiveDue: string;
  /** THE shared paid-in-full rule (balances.sql): payments reach the total, or the old tick still counts. */
  paidInFull: boolean;
  /** Not paid in full AND a total above 0. A booking with no price is never owing, so it is never "due". */
  owing: boolean;
  clientTitle: string | null;
  clientFirstName: string;
  clientSurname: string;
  clientDob: string | null;
  /** The client is soft-deleted: the staff tab is read-only for it. */
  clientDeleted: boolean;
}

/** A file on a booking, as the checklist needs it. */
export interface BookingFileFact {
  id: string;
  clientId: string;
  bookingId: string;
  name: string;
  sizeBytes: number;
  uploadedAt: Date;
  clientVisible: boolean;
  category: string | null;
  section: BookingDocSection;
}

export interface HistoryRowFact {
  id: string;
  what: string;
  effect: string | null;
  at: Date;
  actorName: string | null;
}

export interface PassengerGapsById {
  id: string;
  gaps: PassengerGap[];
}

export type { PickUpMethod };
