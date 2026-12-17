import { z } from "zod";
import type { QuoteFormValues as SharedQuoteFormValues } from "@shared/quote-form/quote-form.types";
import type { FormImageItem } from "@/features/quote/lib/form-images";
import type { QuoteSectionKey } from "@/features/quote/lib/quote-form-sections";

// The fixed transfer-type dropdown options shared by the quote and booking
// forms. Anything hydrating `transferType` from outside the form (JSON import,
// stored quotes/bookings) must pass through normalizeTransferType so a value
// not on this list can never leave the select rendering empty.
export const TRANSFER_TYPES = [
  "Private Transfer",
  "Shared Transfer",
  "Seaplane",
  "Speedboat",
  "Self-drive",
  "None",
] as const;

// Maps any incoming transfer-type value onto TRANSFER_TYPES (case-insensitive).
// Unrecognized values — e.g. a scraped "Transfer included" — fall back to "None".
export function normalizeTransferType(value: unknown): string {
  if (typeof value !== "string") return "None";
  const trimmed = value.trim();
  return TRANSFER_TYPES.find((t) => t.toLowerCase() === trimmed.toLowerCase()) ?? "None";
}

// Transfer type applied when a scraped/imported quote is loaded into the form.
// Lodge (Hot Tub Break) imports are always self-drive — Hoseasons scrapes carry
// transfer "None" — and TUI imports always get a shared transfer. Everything
// else keeps the scraped value, normalized onto TRANSFER_TYPES.
export function resolveImportedTransferType({
  isLodge,
  tourOperator,
  scrapedTransferType,
}: {
  isLodge: boolean;
  tourOperator: string;
  scrapedTransferType: unknown;
}): string {
  if (isLodge) return "Self-drive";
  if (tourOperator.toLowerCase().includes("tui")) return "Shared Transfer";
  return normalizeTransferType(scrapedTransferType);
}

// ─── Zod Schemas ─────────────────────────────────────────────────────────────

export const flightLegSchema = z.object({
  departAirportId: z.string().default(""),
  departAirport: z.string().default(""),
  arriveAirportId: z.string().default(""),
  arriveAirport: z.string().default(""),
  departDate: z.string().default(""),
  departTime: z.string().default(""),
  arriveDate: z.string().default(""),
  arriveTime: z.string().default(""),
  flightNumber: z.string().default(""),
});

export const quoteFormSchema = z.object({
  // Overview
  packageType: z.string().min(1, "Package type is required"),
  quoteTitle: z.string().default(""),
  quoteLink: z.string().default(""),
  leadSource: z.string().default(""),
  status: z.string().default("draft"),
  tourOperatorId: z.string().default(""),

  // Travel
  travelDate: z.string().default(""),
  nights: z.coerce.number().int().min(1).default(7),
  passengersAdults: z.coerce.number().int().min(1).default(2),
  passengersChildren: z.coerce.number().int().min(0).default(0),
  passengersInfants: z.coerce.number().int().min(0).default(0),
  childAges: z.array(z.coerce.number().int().min(0)).default([]),
  // "None" rather than empty, so a quote saved without picking a transfer
  // stores an explicit "None" instead of no value.
  transferType: z.string().default("None"),
  preBookedSeats: z.string().default(""),
  flightMeals: z.string().default("No"),

  // Destination / Accommodation
  country: z.string().default(""),
  destination: z.string().default(""),
  resort: z.string().default(""),
  accommodationId: z.string().default(""),
  boardBasisId: z.string().default(""),
  checkInDate: z.string().default(""),
  checkInTime: z.string().default(""),
  roomType: z.string().default(""),
  // Hotel Only: 1-5 star rating of the primary hotel ("" = not set).
  starRating: z.string().default(""),
  // Client-only: the Flight add-on in Extras is on (Hotel Only). Never sent to the API.
  flightExtra: z.boolean().default(false),

  // Outbound Flight
  outboundDepartAirportId: z.string().default(""),
  outboundArriveAirportId: z.string().default(""),
  outboundDepartDate: z.string().default(""),
  outboundDepartTime: z.string().default(""),
  outboundArriveDate: z.string().default(""),
  outboundArriveTime: z.string().default(""),
  outboundFlightNumber: z.string().default(""),
  outboundConnectingLegs: z.array(flightLegSchema).default([]),

  // Inbound Flight
  inboundDepartAirportId: z.string().default(""),
  inboundArriveAirportId: z.string().default(""),
  inboundDepartDate: z.string().default(""),
  inboundDepartTime: z.string().default(""),
  inboundArriveDate: z.string().default(""),
  inboundArriveTime: z.string().default(""),
  inboundFlightNumber: z.string().default(""),
  inboundConnectingLegs: z.array(flightLegSchema).default([]),

  // Lodge (Hot Tub Break)
  lodgeId: z.string().default(""),
  parkId: z.string().default(""),
  pets: z.coerce.number().int().min(0).default(0),

  // Cruise
  cruiseTitle: z.string().default(""),
  cruiseLine: z.string().default(""),
  shipName: z.string().default(""),
  cruiseDate: z.string().default(""),
  cabinType: z.string().default(""),
  cabinNumber: z.string().default(""),
  embarkation: z.string().default(""),
  debarkation: z.string().default(""),
  cruiseExtras: z.string().default(""),
  cruiseOnly: z.boolean().default(false),
  // Nights spent in a hotel before / after the cruise. Drive the auto-managed
  // pre/post extra accommodations (see use-cruise-stay-accommodations).
  preCruiseStay: z.coerce.number().int().min(0).default(0),
  postCruiseStay: z.coerce.number().int().min(0).default(0),
  // Day-by-day itinerary — no direct UI; populated from JSON import, persisted on save.
  cruiseItinerary: z.array(z.object({ day: z.number(), description: z.string(), subDescription: z.string().default("") })).default([]),

  // Pricing
  price: z.coerce.number().min(0).default(0),
  commission: z.coerce.number().min(0).default(0),
  discount: z.coerce.number().min(0).default(0),
  serviceCharge: z.coerce.number().min(0).default(0),
  pricePerPerson: z.coerce.number().min(0).default(0),

  // Extras
  transfers: z.array(z.object({
    bookingRef: z.string().default(""),
    tourOperatorId: z.string().default(""),
    pickUpLocation: z.string().default(""),
    dropOffLocation: z.string().default(""),
    pickUpDate: z.string().default(""),
    pickUpTime: z.string().default(""),
    dropOffDate: z.string().default(""),
    dropOffTime: z.string().default(""),
    note: z.string().default(""),
    cost: z.coerce.number().min(0).default(0),
    commission: z.coerce.number().min(0).default(0),
    isIncludedInPackage: z.boolean().default(true),
    // Client-only: true once the agent typed this extra commission by hand (stops auto-calculation).
    commissionManual: z.boolean().optional(),
  })).default([]),

  carHires: z.array(z.object({
    bookingRef: z.string().default(""),
    tourOperatorId: z.string().default(""),
    pickUpLocation: z.string().default(""),
    dropOffLocation: z.string().default(""),
    pickUpDate: z.string().default(""),
    pickUpTime: z.string().default(""),
    dropOffDate: z.string().default(""),
    dropOffTime: z.string().default(""),
    noOfDays: z.coerce.number().int().min(0).default(1),
    driverAge: z.coerce.number().int().min(0).default(25),
    cost: z.coerce.number().min(0).default(0),
    commission: z.coerce.number().min(0).default(0),
    isIncludedInPackage: z.boolean().default(true),
    // Client-only: true once the agent typed this extra commission by hand (stops auto-calculation).
    commissionManual: z.boolean().optional(),
  })).default([]),

  attractionTickets: z.array(z.object({
    bookingRef: z.string().default(""),
    tourOperatorId: z.string().default(""),
    ticketType: z.string().default(""),
    dateOfVisit: z.string().default(""),
    numberOfTickets: z.coerce.number().int().min(1).default(1),
    cost: z.coerce.number().min(0).default(0),
    commission: z.coerce.number().min(0).default(0),
    isIncludedInPackage: z.boolean().default(true),
    // Client-only: true once the agent typed this extra commission by hand (stops auto-calculation).
    commissionManual: z.boolean().optional(),
  })).default([]),

  loungePasses: z.array(z.object({
    bookingRef: z.string().default(""),
    tourOperatorId: z.string().default(""),
    airportId: z.string().default(""),
    terminal: z.string().default(""),
    dateOfUsage: z.string().default(""),
    note: z.string().default(""),
    cost: z.coerce.number().min(0).default(0),
    commission: z.coerce.number().min(0).default(0),
    isIncludedInPackage: z.boolean().default(true),
    // Client-only: true once the agent typed this extra commission by hand (stops auto-calculation).
    commissionManual: z.boolean().optional(),
  })).default([]),

  airportParkings: z.array(z.object({
    bookingRef: z.string().default(""),
    tourOperatorId: z.string().default(""),
    airportId: z.string().default(""),
    parkingType: z.string().default(""),
    parkingDate: z.string().default(""),
    carMake: z.string().default(""),
    carModel: z.string().default(""),
    colour: z.string().default(""),
    carRegNumber: z.string().default(""),
    duration: z.string().default(""),
    cost: z.coerce.number().min(0).default(0),
    commission: z.coerce.number().min(0).default(0),
    isIncludedInPackage: z.boolean().default(true),
    // Client-only: true once the agent typed this extra commission by hand (stops auto-calculation).
    commissionManual: z.boolean().optional(),
  })).default([]),

  extraAccommodations: z.array(z.object({
    bookingRef: z.string().default(""),
    tourOperatorId: z.string().default(""),
    accommodationId: z.string().default(""),
    boardBasisId: z.string().default(""),
    roomType: z.string().default(""),
    checkInDate: z.string().default(""),
    checkInTime: z.string().default(""),
    noOfNights: z.coerce.number().int().min(0).default(0),
    cost: z.coerce.number().min(0).default(0),
    commission: z.coerce.number().min(0).default(0),
    isIncludedInPackage: z.boolean().default(true),
    // Client-only: true once the agent typed this extra commission by hand (stops auto-calculation).
    commissionManual: z.boolean().optional(),
    // Marks rows auto-created from pre/post-cruise stay so they can be
    // reconciled without touching manually-added accommodations.
    cruiseStay: z.enum(["pre", "post"]).optional(),
  })).default([]),
  tags: z.array(z.string()).default([]),
  is_test: z.boolean().default(false),
  not_for_social: z.boolean().default(false),
});

// ─── Inferred Types ───────────────────────────────────────────────────────────

export type FlightLegValue = z.infer<typeof flightLegSchema>;
// The shape lives in shared/ (pure TS) so the server builds the same create-quote payload; the schema above must stay
// assignable to it and back, which the two assertions below enforce at compile time.
export type QuoteFormValues = SharedQuoteFormValues;
type SchemaQuoteFormValues = z.infer<typeof quoteFormSchema>;
const _schemaMatchesShared: [SchemaQuoteFormValues] extends [SharedQuoteFormValues]
  ? [SharedQuoteFormValues] extends [SchemaQuoteFormValues] ? true : never
  : never = true;
void _schemaMatchesShared;

// ─── Default Values ───────────────────────────────────────────────────────────

export const defaultQuoteFormValues: QuoteFormValues = {
  packageType: "",
  quoteTitle: "",
  quoteLink: "",
  leadSource: "",
  status: "draft",
  tourOperatorId: "",
  travelDate: "",
  nights: 7,
  passengersAdults: 2,
  passengersChildren: 0,
  passengersInfants: 0,
  childAges: [],
  transferType: "None",
  preBookedSeats: "",
  flightMeals: "No",
  country: "",
  destination: "",
  resort: "",
  accommodationId: "",
  boardBasisId: "",
  checkInDate: "",
  // Prefilled for new quotes; every path that hydrates an existing quote
  // (edit, copy) or an imported/scraped value sets this key explicitly on
  // the object it merges over these defaults, so it always wins over "15:00".
  checkInTime: "15:00",
  roomType: "",
  starRating: "",
  flightExtra: false,
  outboundDepartAirportId: "",
  outboundArriveAirportId: "",
  outboundDepartDate: "",
  outboundDepartTime: "",
  outboundArriveDate: "",
  outboundArriveTime: "",
  outboundFlightNumber: "",
  outboundConnectingLegs: [],
  inboundDepartAirportId: "",
  inboundArriveAirportId: "",
  inboundDepartDate: "",
  inboundDepartTime: "",
  inboundArriveDate: "",
  inboundArriveTime: "",
  inboundFlightNumber: "",
  inboundConnectingLegs: [],
  parkId: "",
  lodgeId: "",
  pets: 0,
  cruiseTitle: "",
  cruiseLine: "",
  shipName: "",
  cruiseDate: "",
  cabinType: "",
  cabinNumber: "",
  embarkation: "",
  debarkation: "",
  cruiseExtras: "",
  cruiseOnly: false,
  preCruiseStay: 0,
  postCruiseStay: 0,
  cruiseItinerary: [],
  price: 0,
  commission: 0,
  discount: 0,
  serviceCharge: 0,
  pricePerPerson: 0,
  transfers: [],
  carHires: [],
  attractionTickets: [],
  loungePasses: [],
  airportParkings: [],
  extraAccommodations: [],
  tags: [],
  is_test: false,
  not_for_social: false,
};

// ─── Component Prop Types ─────────────────────────────────────────────────────

/** Lead-source options offered on quote and booking forms (stored as-is). */
export const LEAD_SOURCES = ["SHOP", "FACEBOOK", "WHATSAPP", "INSTAGRAM", "PHONE_ENQUIRY"] as const;

/**
 * The fields the quote and booking forms have in common. The drawer sections
 * under `components/drawer-sections/` are typed against this so they can be
 * mounted inside either form; `booking-form.types.ts` asserts at compile time
 * that `BookingFormValues` still covers it.
 */
export type SharedHolidayFormValues = Omit<QuoteFormValues, "quoteLink" | "status" | "not_for_social">;

/** How an edit form is presented: a centered modal or the right-hand drawer. */
export type FormPresentation = "dialog" | "drawer";

export interface QuoteRHFFormProps {
  /** The saved quote being edited; lets the tag picker detach a tag from this quote. Absent when creating. */
  quoteId?: string;
  defaultValues?: Partial<QuoteFormValues>;
  onSubmit: (values: QuoteFormValues, images?: { files: File[]; urls: string[]; deletedImageIds: string[]; items?: FormImageItem[] }) => Promise<void> | void;
  isLoading?: boolean;
  submitLabel?: string;
  onCancel?: () => void;
  /** Reports whether the form has unsaved changes (fields or images). */
  onDirtyChange?: (dirty: boolean) => void;
  existingImages?: { id: string; url: string }[];
  initialImageUrls?: string[];
  initialExtraAccomLabels?: string[];
  /** Pop-up heading, e.g. "Add quote" / "Edit quote". */
  title?: string;
  /** Muted line under the heading, e.g. the client the quote is for. */
  subtitle?: string;
  /** Shown in a green bar under the heading when the form opens pre-filled (e.g. from an enquiry). */
  note?: string;
  /**
   * Set when this form creates a social post (`QuoteCreateDialog`'s
   * `socialPost` mode). Hides "Not For Social" — checking it there makes
   * `createSocialQuote` reject the submission (quote.service.ts).
   */
  socialPost?: boolean;
  /** Section to open scrolled to, e.g. "extras". Defaults to the top. */
  initialSection?: QuoteSectionKey;
  /**
   * "deal-finder" is the Community Posts Add deal form: it behaves like a social post and drops what only an agency
   * needs (costings other than the total price, extras, tags, profit, Test / Not for social, lead source, Add new).
   * Defaults to "quote", the form every staff screen uses.
   */
  variant?: QuoteFormVariant;
  /**
   * Deal-finder variant only: the Community post's hook, caption and who it's for. They are a Community post's own
   * fields (not a quote's), so the dialog owns them and the form just renders the "Community card" section.
   */
  communityCard?: { value: CommunityCardValue; onChange: (next: CommunityCardValue) => void };
}

export type QuoteFormVariant = "quote" | "deal-finder";

/** The deal finder form's "Community card" section values. `whoFor` is "" or one of COMMUNITY_WHO_FOR_OPTIONS. */
export interface CommunityCardValue {
  hook: string;
  caption: string;
  whoFor: string;
}

export interface QuoteEditDialogProps {
  quoteId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
  /** Section to open scrolled to, e.g. "extras". Defaults to the top. */
  initialSection?: QuoteSectionKey;
}

export interface QuoteCreateDialogProps {
  transactionId?: string;
  clientId?: string;
  userId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (quoteId: string) => void;
  initialValues?: Partial<QuoteFormValues>;
  initialImages?: string[];
  socialPost?: boolean;
  markAsCopy?: boolean;
  /**
   * Id of the quote being copied. When set, the dialog submits through the
   * server's duplicate endpoint instead of plain create, so the source's extras
   * (transfers, car hires, attraction tickets, lounge passes, airport parking,
   * additional accommodations) come across with their own cost/commission —
   * the create path can't carry them, since the form never loads them.
   */
  duplicateFromQuoteId?: string;
  /** Quote a "Copy to client" is made from; sent as `source_quote_id` so its operators stay allowed. */
  sourceQuoteId?: string;
  /** Green bar under the heading, e.g. when pre-filled from an enquiry. */
  note?: string;
}
