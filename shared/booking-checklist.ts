// Contract for the staff client page "Bookings" tab. Shared by server and client.
// No passport numbers and no money amounts ever appear in these shapes.

export type ChecklistStepKey = "passportInfo" | "ticketsInHouse" | "checkIn" | "ticketsPickUp" | "completed";

export type PickUpMethod = "in_shop" | "emailed" | "posted";

/** How a done step got done; null when the step is not done. */
export type StepSource = "derived" | "manual" | null;

export type StepAction =
  | { type: "goToDetails" }
  | { type: "markCheckedIn" }
  | { type: "undoCheckIn" }
  /** Rendered as three buttons: In shop / Emailed / Posted. */
  | { type: "setPickUp" }
  | { type: "undoPickUp" }
  | { type: "complete"; disabled: boolean }
  | { type: "reopen" }
  | { type: "undoManual"; step: "passportInfo" | "ticketsInHouse" };

export interface ChecklistStep {
  key: ChecklistStepKey;
  label: string;
  done: boolean;
  source: StepSource;
  /** The first step that is not done. */
  isNext: boolean;
  sub: string;
  actions: StepAction[];
}

export type PassengerGap = "dateOfBirth" | "passportNumber" | "passportExpiry" | "expiresBeforeReturn" | "nationality";

export interface BookingPassengerChip {
  /** client_passenger row id, or "lead" when the lead has no row yet. */
  id: string;
  isLead: boolean;
  name: string;
  /** Travelling on this booking. */
  onBooking: boolean;
  ready: boolean;
  flag: "missing" | "check" | null;
  gaps: PassengerGap[];
}

export type BookingDocSection = "confirmation" | "tickets" | "boarding" | "vouchers" | "other";

export interface BookingDocFile {
  id: string;
  name: string;
  sizeBytes: number;
  uploadedAt: string;
  clientVisible: boolean;
  category: string | null;
}

export interface BookingDocGroup {
  section: BookingDocSection;
  label: string;
  /** Files needed for the section to read as complete (boarding = passengers on the booking, otherwise 1). */
  needed: number;
  files: BookingDocFile[];
}

export interface BookingHistoryEntry {
  id: string;
  what: string;
  effect: string | null;
  at: string;
  actorName: string | null;
}

export type BookingMoneyLine = { state: "paid" } | { state: "balanceDue"; date: string; dueNow: boolean; /** No price set (total 0 or less, not paid in full): never due; show "No price set" instead of the date. */ noPrice: boolean };

export type BookingCardStatus = "completed" | "travelled" | "ready" | "upcoming";

export interface BookingChecklistCard {
  bookingId: string;
  transactionId: string;
  operatorName: string | null;
  reference: string;
  title: string;
  travelDate: string;
  /** Equals travelDate when no nights are recorded. */
  returnDate: string;
  nights: number | null;
  /** Passengers on the booking (explicit list, or everyone saved on the client). */
  passengerCount: number;
  /** adult + child + infant recorded on the booking. */
  partySize: number;
  passengersExplicit: boolean;
  money: BookingMoneyLine;
  status: BookingCardStatus;
  /** null when the departure is today or past. */
  daysToGo: number | null;
  doneCount: number;
  steps: ChecklistStep[];
  /** Every saved passenger of the client; onBooking marks the travelling ones. */
  passengers: BookingPassengerChip[];
  /** The four designed sections always; "other" only when it has files. */
  documents: BookingDocGroup[];
  /** Newest three. */
  history: BookingHistoryEntry[];
  canEdit: boolean;
}

export interface ClientBookingChecklistsResponse {
  bookings: BookingChecklistCard[];
}

export interface ChecklistMutationResponse {
  booking: BookingChecklistCard;
  /** Plain sentences for the green status banner, e.g. "Lanzarote: checked in." */
  notices: string[];
}

export type ChecklistStepActionBody =
  | { action: "markCheckedIn" }
  | { action: "undoCheckIn" }
  | { action: "setPickUp"; method: PickUpMethod }
  | { action: "undoPickUp" }
  | { action: "complete" }
  | { action: "reopen" }
  | { action: "undoManual"; step: "passportInfo" | "ticketsInHouse" };

export interface SetBookingPassengersBody {
  /** null = back to "everyone saved on the client"; "lead" is allowed as an id. */
  passengerIds: string[] | null;
}
