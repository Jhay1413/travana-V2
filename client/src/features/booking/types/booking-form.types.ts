import { z } from "zod";
import type { IsellImportPreview } from "@/features/isell-import";
import type { PendingCatalogueEntry } from "@shared/isell-import/isell-pending-catalogue.contract";
import type { FormImageItem } from "@/features/quote/lib/form-images";
import type { SharedHolidayFormValues } from "@/features/quote/types/quote-form.types";
import type { BookingSectionKey } from "@/features/booking/lib/booking-form-sections";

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

export const bookingFormSchema = z.object({
  haysRef: z.string().default(""),
  supplierRef: z.string().default(""),
  bookingStatus: z.string().default("BOOKED"),

  packageType: z.string().min(1, "Package type is required"),
  quoteTitle: z.string().default(""),
  leadSource: z.string().default(""),
  tourOperatorId: z.string().default(""),

  travelDate: z.string().default(""),
  nights: z.coerce.number().int().min(1).default(7),
  passengersAdults: z.coerce.number().int().min(1).default(2),
  passengersChildren: z.coerce.number().int().min(0).default(0),
  passengersInfants: z.coerce.number().int().min(0).default(0),
  childAges: z.array(z.coerce.number().int().min(0)).default([]),
  transferType: z.string().default(""),
  preBookedSeats: z.string().default(""),
  flightMeals: z.string().default("No"),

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

  outboundDepartAirportId: z.string().default(""),
  outboundArriveAirportId: z.string().default(""),
  outboundDepartDate: z.string().default(""),
  outboundDepartTime: z.string().default(""),
  outboundArriveDate: z.string().default(""),
  outboundArriveTime: z.string().default(""),
  outboundFlightNumber: z.string().default(""),
  outboundConnectingLegs: z.array(flightLegSchema).default([]),

  inboundDepartAirportId: z.string().default(""),
  inboundArriveAirportId: z.string().default(""),
  inboundDepartDate: z.string().default(""),
  inboundDepartTime: z.string().default(""),
  inboundArriveDate: z.string().default(""),
  inboundArriveTime: z.string().default(""),
  inboundFlightNumber: z.string().default(""),
  inboundConnectingLegs: z.array(flightLegSchema).default([]),

  lodgeId: z.string().default(""),
  parkId: z.string().default(""),
  pets: z.coerce.number().int().min(0).default(0),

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

  price: z.coerce.number().min(0).default(0),
  commission: z.coerce.number().min(0).default(0),
  discount: z.coerce.number().min(0).default(0),
  serviceCharge: z.coerce.number().min(0).default(0),
  pricePerPerson: z.coerce.number().min(0).default(0),
  walletCreditAmount: z.coerce.number().min(0).default(0),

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
  // Upsells: extra line items added to a booking AFTER it was created. Profit is
  // recognised in the month added (`addedAt`), not the booking's creation month.
  upsells: z.array(z.object({
    // Present only for already-persisted rows; absent rows are treated as new
    // creates. Lets the Manage Upsells dialog reconcile edits/deletes by id.
    id: z.string().optional(),
    upsellType: z.enum(["EXTRA_NIGHTS", "TRANSFER", "LOUNGE", "PARKING", "FEE", "OTHER"]).default("EXTRA_NIGHTS"),
    description: z.string().default(""),
    quantity: z.coerce.number().int().min(1).default(1),
    cost: z.coerce.number().min(0).default(0),
    commission: z.coerce.number().min(0).default(0),
    tourOperatorId: z.string().default(""),
  })).default([]),
  tags: z.array(z.string()).default([]),
  is_test: z.boolean().default(false),
});

export type FlightLegValue = z.infer<typeof flightLegSchema>;
export type BookingFormValues = z.infer<typeof bookingFormSchema>;

// Compile-time guard: the shared drawer sections (quote/components/drawer-sections)
// are mounted inside the booking form too, so its values must cover every
// field they read. Fails to type-check if a shared field is renamed or dropped.
type AssertTrue<T extends true> = T;
export type BookingCoversSharedHolidayFields = AssertTrue<
  BookingFormValues extends SharedHolidayFormValues ? true : false
>;
export type ExtrasFormValues = Pick<BookingFormValues, "transfers" | "carHires" | "attractionTickets" | "loungePasses" | "airportParkings" | "extraAccommodations">;
export type UpsellsFormValues = Pick<BookingFormValues, "upsells">;
export type UpsellItemValue = BookingFormValues["upsells"][number];

export const defaultBookingFormValues: BookingFormValues = {
  haysRef: "",
  supplierRef: "",
  bookingStatus: "BOOKED",
  packageType: "",
  quoteTitle: "",
  leadSource: "",
  tourOperatorId: "",
  travelDate: "",
  nights: 7,
  passengersAdults: 2,
  passengersChildren: 0,
  passengersInfants: 0,
  childAges: [],
  transferType: "",
  preBookedSeats: "",
  flightMeals: "No",
  country: "",
  destination: "",
  resort: "",
  accommodationId: "",
  boardBasisId: "",
  checkInDate: "",
  // Prefilled for new bookings; every path that hydrates an existing booking
  // (edit) or an imported/scraped value sets this key explicitly on the
  // object it merges over these defaults, so it always wins over "15:00".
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
  walletCreditAmount: 0,
  transfers: [],
  carHires: [],
  attractionTickets: [],
  loungePasses: [],
  airportParkings: [],
  extraAccommodations: [],
  upsells: [],
  tags: [],
  is_test: false,
};

/** What a booking save carries besides the values when the form was filled from iSell. */
export interface BookingSaveExtra {
  /** The preview the form was filled from, for the HAY being saved. */
  isellPreview: IsellImportPreview | null;
  /** Hotels, resorts and room types the booking still points at that are added to the catalogue on save ("new:..." ids). */
  pendingCatalogue: PendingCatalogueEntry[];
}

export interface BookingRHFFormProps {
  defaultValues?: Partial<BookingFormValues>;
  onSubmit: (
    values: BookingFormValues,
    images?: { files: File[]; urls: string[]; deletedImageIds: string[]; items?: FormImageItem[] },
    /** Set when the form was filled from iSell for the HAY being saved (the operator pick may be remembered after the save). */
    extra?: BookingSaveExtra,
  ) => Promise<void> | void;
  isLoading?: boolean;
  submitLabel?: string;
  onCancel?: () => void;
  /** Reports whether the form has unsaved changes (fields or images). */
  onDirtyChange?: (dirty: boolean) => void;
  initialExtraAccomLabels?: string[];
  existingImages?: Array<{ id: string; url: string }>;
  initialImageUrls?: string[];
  clientId?: string;
  /** Pop-up heading, e.g. "Add booking" / "Edit booking". */
  title?: string;
  /** Muted line under the heading. */
  subtitle?: string;
  /** True when editing a saved booking: changing the holiday type may ask for confirmation first. */
  isExisting?: boolean;
  /** Section to open scrolled to, e.g. "extras". Defaults to the top. */
  initialSection?: BookingSectionKey;
}

export interface BookingCreateDialogProps {
  clientId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (bookingId: string) => void;
  initialValues?: Partial<BookingFormValues>;
}

export interface BookingUpdateDialogProps {
  bookingId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
  clientId?: string;
  /** Section to open scrolled to, e.g. "extras". Defaults to the top. */
  initialSection?: BookingSectionKey;
}
