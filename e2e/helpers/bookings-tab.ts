/**
 * Helpers for the staff "Bookings" tab specs (e2e/clients/bookings-tab*.spec.ts). Setup only: the booking is made through
 * the staff API (helpers/portal-bookings.ts) and passengers, files and ticks are written straight to the practice database;
 * the specs assert through the real screens and the real endpoints.
 *
 * The practice server has no cloud storage (no AWS settings, and the outbound block would refuse the call), so the staff
 * upload endpoint cannot store a file here. `stubBookingUpload` answers that one request in the browser after writing the
 * file's row the way the server would (a real file on disk, the section's own category, linked to the booking); everything
 * after it (the tick, the refresh, the Customer Hub) is real.
 */
import "./test-db-env";
import type { Locator, Page } from "@playwright/test";
import type { BookingChecklistCard, BookingDocSection, ChecklistStepKey, ClientBookingChecklistsResponse } from "../../shared/booking-checklist";
import { dataOf } from "./deals";
import { expect } from "./fixtures";
import { daysFromToday } from "./pipeline";
import { seedPortalBooking, type SeededPortalBooking } from "./portal-bookings";
import { seedPortalFile, seedPortalPassenger } from "./portal-paperwork";
import { seedPortalQuoteWorld, type PortalQuoteWorld } from "./portal-quotes";
import { queryRows } from "./seed";

/** Far enough ahead that every passport below is valid past any return date used here. */
export const FAR_EXPIRY = "2040-06-01";

export const SECTION_CATEGORY: Record<Exclude<BookingDocSection, "other">, string> = {
  confirmation: "Booking confirmation",
  tickets: "Tickets",
  boarding: "Boarding passes",
  vouchers: "Hotel vouchers",
};

export interface BookingsWorld {
  q: PortalQuoteWorld;
  trip: SeededPortalBooking;
  clientId: string;
  /** The lead's client_passenger row (complete passport). */
  leadId: string;
  /** yyyy-MM-dd */
  returnDate: string;
}

export interface BookingsWorldOptions {
  /** Days from today to travel. Default 30. */
  travelInDays?: number;
  nights?: number;
  title?: string;
  /** The lead's passport is complete (default true). */
  leadComplete?: boolean;
  /** A second saved passenger: "complete", "missing" (no passport) or none (default). */
  second?: "complete" | "missing" | null;
}

const addDays = (isoDay: string, days: number): string => {
  const [y, m, d] = isoDay.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

/** A saved passenger with a full passport that is valid long after the trip. */
export async function seedCompletePassenger(clientId: string, first: string, surname: string, dob = "1990-03-03"): Promise<string> {
  const id = await seedPortalPassenger(clientId, {
    firstName: first,
    surname,
    dateOfBirth: dob,
    passportNumber: String(100_000_000 + Math.floor(Math.random() * 899_999_999)),
    passportExpiry: FAR_EXPIRY,
    passportIssueDate: "2025-02-09",
    nationality: "British Citizen",
    sex: "F",
  });
  await queryRows(`update client_passenger set title = 'Ms' where id = $1`, [id]);
  return id;
}

/** An agency whose agent is signed in on `page`, with a client (title and date of birth set), one live booking and a complete lead passport. */
export async function bookingsWorld(page: Page, opts: BookingsWorldOptions = {}): Promise<BookingsWorld> {
  const q = await seedPortalQuoteWorld(page);
  const clientId = q.world.clientId;
  await queryRows(`update client_table set title = 'Mrs', "DOB" = '1985-03-09' where id = $1`, [clientId]);
  const nights = opts.nights ?? 7;
  const trip = await seedPortalBooking(page, q, { title: opts.title ?? "Hotel Playa Azul Majorca", travelDate: opts.travelInDays ?? 30, nights });
  const leadId = await seedPortalPassenger(clientId, {
    isLead: true,
    ...(opts.leadComplete === false
      ? {}
      : { passportNumber: "531764821", passportExpiry: FAR_EXPIRY, passportIssueDate: "2025-02-09", nationality: "British Citizen", sex: "M" as const }),
  });
  if (opts.second === "complete") await seedCompletePassenger(clientId, "Emma", "Bouy");
  if (opts.second === "missing") await seedPortalPassenger(clientId, { firstName: "Tom", surname: "Bouy", dateOfBirth: "2012-04-01" });
  return { q, trip, clientId, leadId, returnDate: addDays(trip.travelDate, nights) };
}

/** The tab's own read, as the signed-in staff member. */
export async function readCards(page: Page, clientId: string): Promise<BookingChecklistCard[]> {
  const res = await page.request.get(`/api/v2/neon-clients/${clientId}/booking-checklists`);
  return (await dataOf<ClientBookingChecklistsResponse>(res, 200)).bookings;
}

export async function readCard(page: Page, clientId: string, bookingId: string): Promise<BookingChecklistCard> {
  const card = (await readCards(page, clientId)).find((c) => c.bookingId === bookingId);
  expect(card, `booking ${bookingId} on the client's tab`).toBeTruthy();
  return card!;
}

/** Opens the client page on the Bookings tab and waits for the card to be drawn. */
export async function openBookingsTab(page: Page, clientId: string, bookingId?: string): Promise<void> {
  await page.goto(`/clients/${clientId}`);
  await page.getByTestId("client-side-tab-bookings").click();
  await expect(page.getByTestId("client-bookings-panel")).toBeVisible();
  await expect(page.getByTestId("bookings-loading")).toHaveCount(0);
  if (bookingId) await expect(page.getByTestId(`booking-card-${bookingId}`)).toBeVisible();
}

export const stepRow = (page: Page, bookingId: string, key: ChecklistStepKey): Locator => page.getByTestId(`booking-step-${bookingId}-${key}`);
export const stepButton = (page: Page, bookingId: string, key: ChecklistStepKey, action: string): Locator =>
  page.getByTestId(`booking-step-action-${bookingId}-${key}-${action}`);

/** Writes a ticket-section style file row for the booking (a real file on disk). Returns its id. */
export async function seedBookingFile(w: BookingsWorld, section: Exclude<BookingDocSection, "other">, name: string, opts: { visible?: boolean } = {}): Promise<string> {
  const id = await seedPortalFile(w.clientId, {
    name,
    title: name.replace(/\.pdf$/, ""),
    category: SECTION_CATEGORY[section],
    bookingId: w.trip.id,
    storage: "local",
  });
  if (opts.visible === false) await queryRows(`update client_files set client_visible = false where id = $1`, [id]);
  return id;
}

/**
 * Answers the staff upload request for this booking in the browser (see the file header). The files named in the request
 * are written the way the server would write them, so everything after the answer is real. Returns how many requests it saw.
 */
export async function stubBookingUpload(page: Page, w: BookingsWorld): Promise<{ calls: () => number }> {
  let calls = 0;
  await page.route(`**/api/v2/client-files/client/${w.clientId}/booking/${w.trip.id}`, async (route) => {
    calls += 1;
    const raw = route.request().postDataBuffer()?.toString("latin1") ?? "";
    const section = /name="section"\r\n\r\n([a-z]+)/.exec(raw)?.[1] as Exclude<BookingDocSection, "other"> | undefined;
    const names = [...raw.matchAll(/name="files"; filename="([^"]+)"/g)].map((m) => m[1]);
    expect(section, "the upload names its section").toBeTruthy();
    const files = [];
    for (const name of names) {
      const id = await seedBookingFile(w, section!, name);
      files.push({ id, name, sizeBytes: 240_000, uploadedAt: new Date().toISOString(), clientVisible: true, category: SECTION_CATEGORY[section!] });
    }
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, message: "Uploaded", data: { files } }) });
  });
  return { calls: () => calls };
}

/** A tiny but real PDF the upload input can be given. */
export function pdfUpload(name: string): { name: string; mimeType: string; buffer: Buffer } {
  const body = "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n";
  return { name, mimeType: "application/pdf", buffer: Buffer.from(body, "latin1") };
}

export { daysFromToday };
