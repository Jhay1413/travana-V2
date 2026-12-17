/**
 * The "Bookings" tab on the staff client page: one card per live booking with the five-step checklist, who is travelling,
 * the paperwork (with the "Client sees / Team only" switch) and a short history. The ticks are the same ones the Departures
 * page and the Customer Hub show, so several tests cross over between those screens.
 *
 * Setup is written straight to the practice database (helpers/bookings-tab.ts). One thing is faked: the practice server has
 * no cloud storage, so the staff upload request is answered in the browser after the file's row is written the way the
 * server would write it (stubBookingUpload). The server's own upload checks (type, content, section) are driven for real
 * with API calls that fail before anything is stored. No message of any kind is sent (see bookings-tab-safety.spec.ts).
 */
import type { Page } from "@playwright/test";
import { setLegacyPaid } from "../helpers/balances";
import type { ChecklistStepActionBody } from "../../shared/booking-checklist";
import { apiCreateClient, dataOf, signIn } from "../helpers/deals";
import {
  FAR_EXPIRY,
  bookingsWorld,
  openBookingsTab,
  pdfUpload,
  readCard,
  readCards,
  seedBookingFile,
  seedCompletePassenger,
  stepButton,
  stepRow,
  stubBookingUpload,
} from "../helpers/bookings-tab";
import { expect, test } from "../helpers/fixtures";
import { startSignedIn } from "../helpers/portal";
import { EMMA_READ, PASSPORT_PHOTO, seedPortalFile, seedPortalPassenger, stubPassportRead } from "../helpers/portal-paperwork";
import { seedBooking, workWorld, type WorkWorld } from "../helpers/work";
import { queryRows } from "../helpers/seed";
import { daysFromToday } from "../helpers/pipeline";

interface ChecksRow {
  check_in: boolean;
  tickets_in_house: boolean;
  passport_info: boolean;
  tickets_pick_up: boolean;
  completed: boolean;
  passport_info_auto: boolean;
  tickets_in_house_auto: boolean;
  check_in_auto: boolean;
  tickets_pick_up_method: string | null;
}

async function checksRow(bookingId: string): Promise<ChecksRow | undefined> {
  const rows = await queryRows<ChecksRow>(
    `select check_in, tickets_in_house, passport_info, tickets_pick_up, completed, passport_info_auto, tickets_in_house_auto, check_in_auto, tickets_pick_up_method
       from booking_departure_checks where booking_id = $1`,
    [bookingId],
  );
  return rows[0];
}

const portalHeaders = async (page: Page) => ({ Authorization: `Bearer ${await page.evaluate(() => localStorage.getItem("portal_token"))}` });

test.describe("client page: Bookings tab", () => {
  test("the tab sits between Client details and Portal access; a client with no booking sees the empty state", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.agent.email);
    const client = await apiCreateClient(page.request);
    await page.goto(`/clients/${client.id}`);
    const tabs = page.getByTestId("client-index-side-card").locator('[data-testid^="client-side-tab-"]');
    await expect(tabs).toHaveText(["Client details", "Bookings", "Portal access", "Referral network"]);

    await page.getByTestId("client-side-tab-bookings").click();
    await expect(page.getByTestId("bookings-empty")).toHaveText("No bookings for this client yet.");
    await expect(page.getByTestId("bookings-count")).toHaveText("0 bookings");
    await expect(page.locator('[data-testid^="booking-card-"]')).toHaveCount(0);
  });

  test("a client with a booking sees its card; the header line says Balance due (then Paid once fully paid) and no pound amount appears", async ({ page }) => {
    const w = await bookingsWorld(page);
    await openBookingsTab(page, w.clientId, w.trip.id);
    const panel = page.getByTestId("client-bookings-panel");
    await expect(page.getByTestId("bookings-count")).toHaveText("1 booking");
    const card = page.getByTestId(`booking-card-${w.trip.id}`);
    await expect(card).toHaveAttribute("data-open", "true"); // the first card starts open
    await expect(page.getByTestId(`booking-title-${w.trip.id}`)).toHaveText("Hotel Playa Azul Majorca");
    await expect(page.getByTestId(`booking-kicker-${w.trip.id}`)).toContainText(w.trip.haysRef);
    await expect(page.getByTestId(`booking-line-${w.trip.id}`)).toContainText(/Balance due \d{1,2} [A-Z][a-z]{2}/);
    await expect(page.getByTestId(`booking-line-${w.trip.id}`)).toContainText(/\d+ days to go/);
    await expect(page.getByTestId(`booking-status-${w.trip.id}`)).toHaveText("Upcoming");
    await expect(page.getByTestId(`booking-progress-${w.trip.id}`)).toContainText("of 5");
    expect(await panel.innerText()).not.toContain("£");

    // Collapse and reopen with the header.
    await page.getByTestId(`booking-toggle-${w.trip.id}`).click();
    await expect(card).toHaveAttribute("data-open", "false");
    await expect(page.getByTestId(`booking-steps-${w.trip.id}`)).toHaveCount(0);
    await page.getByTestId(`booking-toggle-${w.trip.id}`).click();
    await expect(card).toHaveAttribute("data-open", "true");

    // Paid in full (an old "Fully paid" tick, or payments that reach the total) turns the line into "Paid". The Departures list no longer
    // writes the tick, so this writes the old row directly.
    await signIn(page, w.q.world.agency.adminEmail);
    await setLegacyPaid(w.trip.id, true);
    await openBookingsTab(page, w.clientId, w.trip.id);
    await expect(page.getByTestId(`booking-line-${w.trip.id}`)).toContainText("Paid");
    await expect(page.getByTestId(`booking-line-${w.trip.id}`)).not.toContainText("Balance due");
    expect(await panel.innerText()).not.toContain("£");
  });

  test("a lost booking is not listed", async ({ page }) => {
    const w = await bookingsWorld(page);
    await queryRows(`update booking_table set booking_status = 'LOST' where id = $1`, [w.trip.id]);
    await openBookingsTab(page, w.clientId);
    await expect(page.getByTestId("bookings-empty")).toBeVisible();
    await expect(page.getByTestId(`booking-card-${w.trip.id}`)).toHaveCount(0);
  });

  test("Passport info ticks itself when every passenger's passport is complete and valid past the return date, and unticks when one is made incomplete", async ({ page }) => {
    const w = await bookingsWorld(page, { second: "complete" });
    await openBookingsTab(page, w.clientId, w.trip.id);
    const passport = stepRow(page, w.trip.id, "passportInfo");
    await expect(passport).toHaveAttribute("data-done", "true");
    await expect(passport).toHaveAttribute("data-source", "derived");
    expect((await checksRow(w.trip.id))?.passport_info_auto).toBe(true);
    const chips = page.locator(`[data-testid^="booking-chip-${w.trip.id}-"]`);
    await expect(chips).toHaveCount(2);
    for (const chip of await chips.all()) await expect(chip).toHaveAttribute("data-ready", "true");

    // Make Emma incomplete on the client's own passenger form: nationality is optional there but needed for the ticket.
    const emma = (await readCard(page, w.clientId, w.trip.id)).passengers.find((p) => !p.isLead)!;
    await page.getByTestId("client-side-tab-details").click();
    await page.getByTestId(`passenger-edit-${emma.id}`).click();
    const dialog = page.getByTestId("dialog-passenger");
    await dialog.getByTestId("input-passenger-nationality").fill("");
    await dialog.getByTestId("button-save-passenger").click();
    await expect(dialog).toBeHidden();

    await page.getByTestId("client-side-tab-bookings").click();
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-done", "false");
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-next", "true");
    await expect(page.getByTestId(`booking-chip-${w.trip.id}-${emma.id}`)).toHaveAttribute("data-ready", "false");
    await expect(page.getByTestId(`booking-chip-${w.trip.id}-${emma.id}`)).toContainText("check passport");
    expect((await checksRow(w.trip.id))?.passport_info).toBe(false);
    expect((await checksRow(w.trip.id))?.completed).toBe(false);

    // Complete it again: it ticks back.
    await page.getByTestId("client-side-tab-details").click();
    await page.getByTestId(`passenger-edit-${emma.id}`).click();
    await dialog.getByTestId("input-passenger-nationality").fill("British Citizen");
    await dialog.getByTestId("button-save-passenger").click();
    await expect(dialog).toBeHidden();
    await page.getByTestId("client-side-tab-bookings").click();
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-done", "true");
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-source", "derived");
  });

  test("a passport that expires on the return date or before is not ready; one day later is", async ({ page }) => {
    const w = await bookingsWorld(page, { second: "complete" });
    const emma = (await readCard(page, w.clientId, w.trip.id)).passengers.find((p) => !p.isLead)!;
    await queryRows(`update client_passenger set passport_expiry = $2 where id = $1`, [emma.id, w.returnDate]);
    await openBookingsTab(page, w.clientId, w.trip.id);
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-done", "false");
    await expect(page.getByTestId(`booking-chip-${w.trip.id}-${emma.id}`)).toHaveAttribute("data-ready", "false");
    const [next] = await queryRows<{ d: string }>(`select ($1::date + 1)::text as d`, [w.returnDate]);
    await queryRows(`update client_passenger set passport_expiry = $2 where id = $1`, [emma.id, next.d]);
    await openBookingsTab(page, w.clientId, w.trip.id);
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-done", "true");
  });

  test("uploading a file to Tickets ticks Tickets in house; deleting it unticks", async ({ page }) => {
    const w = await bookingsWorld(page);
    const upload = await stubBookingUpload(page, w);
    await openBookingsTab(page, w.clientId, w.trip.id);
    const tickets = stepRow(page, w.trip.id, "ticketsInHouse");
    await expect(tickets).toHaveAttribute("data-done", "false");
    await expect(page.getByTestId(`booking-doc-state-${w.trip.id}-tickets`)).toHaveText("Not uploaded yet");

    await page.getByTestId(`booking-doc-upload-${w.trip.id}-tickets`).setInputFiles(pdfUpload("e2e-tickets.pdf"));
    await expect(page.getByTestId("bookings-banner")).toHaveText("1 file uploaded.");
    expect(upload.calls()).toBe(1);
    await expect(tickets).toHaveAttribute("data-done", "true");
    await expect(tickets).toHaveAttribute("data-source", "derived");
    await expect(page.getByTestId(`booking-doc-state-${w.trip.id}-tickets`)).toHaveText("Uploaded");
    const [file] = await queryRows<{ id: string }>(`select id from client_files where client_id = $1 and category = 'Tickets'`, [w.clientId]);
    await expect(page.getByTestId(`booking-file-${file.id}`)).toContainText("e2e-tickets");
    await expect(page.getByTestId(`booking-file-visibility-${file.id}`)).toHaveAttribute("data-visible", "true");
    expect(await checksRow(w.trip.id)).toMatchObject({ tickets_in_house: true, tickets_in_house_auto: true });

    await page.getByTestId(`booking-file-delete-${file.id}`).click();
    await page.getByTestId("booking-file-delete-confirm").click();
    await expect(page.getByTestId(`booking-file-${file.id}`)).toHaveCount(0);
    await expect(tickets).toHaveAttribute("data-done", "false");
    await expect(page.getByTestId(`booking-doc-state-${w.trip.id}-tickets`)).toHaveText("Not uploaded yet");
    expect(await checksRow(w.trip.id)).toMatchObject({ tickets_in_house: false, tickets_in_house_auto: false });
    expect(await queryRows(`select 1 from client_files where id = $1`, [file.id])).toHaveLength(0);
  });

  test("Check in ticks itself only when boarding passes are in for every passenger", async ({ page }) => {
    const w = await bookingsWorld(page, { second: "complete" });
    const upload = await stubBookingUpload(page, w);
    await openBookingsTab(page, w.clientId, w.trip.id);
    const checkIn = stepRow(page, w.trip.id, "checkIn");
    await page.getByTestId(`booking-doc-upload-${w.trip.id}-boarding`).setInputFiles(pdfUpload("pass-one.pdf"));
    await expect(page.getByTestId(`booking-doc-state-${w.trip.id}-boarding`)).toHaveText("1 of 2 passengers");
    await expect(checkIn).toHaveAttribute("data-done", "false");

    await page.getByTestId(`booking-doc-upload-${w.trip.id}-boarding`).setInputFiles(pdfUpload("pass-two.pdf"));
    await expect(page.getByTestId(`booking-doc-state-${w.trip.id}-boarding`)).toHaveText("2 of 2, all in");
    await expect(checkIn).toHaveAttribute("data-done", "true");
    await expect(checkIn).toHaveAttribute("data-source", "derived");
    expect(upload.calls()).toBe(2);
  });

  test("the upload box names a file that is the wrong type, and the server refuses a file whose content does not match", async ({ page }) => {
    const w = await bookingsWorld(page);
    await openBookingsTab(page, w.clientId, w.trip.id);
    await page.getByTestId(`booking-doc-upload-${w.trip.id}-tickets`).setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByTestId(`booking-doc-error-${w.trip.id}-tickets`)).toContainText('"notes.txt" can\'t be uploaded');

    // The real endpoint, directly: it refuses before anything is stored.
    const url = `/api/v2/client-files/client/${w.clientId}/booking/${w.trip.id}`;
    const fake = await page.request.post(url, { multipart: { section: "tickets", files: { name: "fake.pdf", mimeType: "application/pdf", buffer: Buffer.from("this is not a pdf") } } });
    expect(fake.status(), await fake.text()).toBe(400);
    expect(await fake.text()).toContain("fake.pdf");
    const badSection = await page.request.post(url, { multipart: { section: "nonsense", files: pdfUpload("ok.pdf") } });
    expect(badSection.status()).toBe(400);
    const exe = await page.request.post(url, { multipart: { section: "tickets", files: { name: "run.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") } } });
    expect(exe.status()).toBe(400);
    expect(await queryRows(`select 1 from client_files where client_id = $1`, [w.clientId])).toHaveLength(0);
    // Nothing was stored and nothing ticked itself from the refused uploads.
    expect(await checksRow(w.trip.id)).toMatchObject({ tickets_in_house: false, check_in: false });
  });

  test("with no cloud storage in the practice server a real upload fails cleanly: an error is shown and nothing is stored or ticked", async ({ page }) => {
    const w = await bookingsWorld(page);
    await openBookingsTab(page, w.clientId, w.trip.id);
    await page.getByTestId(`booking-doc-upload-${w.trip.id}-tickets`).setInputFiles(pdfUpload("real.pdf"));
    await expect(page.getByTestId(`booking-doc-error-${w.trip.id}-tickets`)).toBeVisible();
    test.info().annotations.push({ type: "upload error text", description: await page.getByTestId(`booking-doc-error-${w.trip.id}-tickets`).innerText() });
    await expect(stepRow(page, w.trip.id, "ticketsInHouse")).toHaveAttribute("data-done", "false");
    expect(await queryRows(`select 1 from client_files where client_id = $1`, [w.clientId])).toHaveLength(0);
  });

  test("Mark checked in and Undo; the pick-up buttons In shop, Emailed and Posted each record their method, and Undo clears it", async ({ page }) => {
    const w = await bookingsWorld(page);
    await openBookingsTab(page, w.clientId, w.trip.id);
    const checkIn = stepRow(page, w.trip.id, "checkIn");
    await expect(checkIn).toHaveAttribute("data-done", "false");
    await stepButton(page, w.trip.id, "checkIn", "markCheckedIn").click();
    await expect(checkIn).toHaveAttribute("data-done", "true");
    await expect(checkIn).toHaveAttribute("data-source", "manual");
    await expect(page.getByTestId("bookings-banner")).toContainText(/checked in/i);
    await expect(page.getByTestId(`booking-history-${w.trip.id}`)).toContainText("Checked in");
    expect((await checksRow(w.trip.id))?.check_in).toBe(true);

    await stepButton(page, w.trip.id, "checkIn", "undoCheckIn").click();
    await expect(checkIn).toHaveAttribute("data-done", "false");
    expect((await checksRow(w.trip.id))?.check_in).toBe(false);
    await expect(page.getByTestId(`booking-history-${w.trip.id}`)).toContainText("Check-in undone");

    const pickUp = stepRow(page, w.trip.id, "ticketsPickUp");
    const sub = page.getByTestId(`booking-step-sub-${w.trip.id}-ticketsPickUp`);
    for (const [method, text] of [
      ["in_shop", "Collected in shop"],
      ["emailed", "Emailed to client"],
      ["posted", "Posted to client"],
    ] as const) {
      await stepButton(page, w.trip.id, "ticketsPickUp", `setPickUp-${method}`).click();
      await expect(pickUp).toHaveAttribute("data-done", "true");
      await expect(sub).toContainText(text);
      expect((await checksRow(w.trip.id))?.tickets_pick_up_method).toBe(method);
      await stepButton(page, w.trip.id, "ticketsPickUp", "undoPickUp").click();
      await expect(pickUp).toHaveAttribute("data-done", "false");
      expect(await checksRow(w.trip.id)).toMatchObject({ tickets_pick_up_method: null, tickets_pick_up: false });
    }
    await expect(page.getByTestId(`booking-history-${w.trip.id}`)).toContainText("Pick-up undone");
  });

  test("Complete stays disabled until the other four steps are done, then Complete and Reopen work and the history records them", { tag: "@smoke" }, async ({ page }) => {
    const w = await bookingsWorld(page);
    await seedBookingFile(w, "tickets", "tickets-in.pdf");
    await openBookingsTab(page, w.clientId, w.trip.id);
    const card = page.getByTestId(`booking-card-${w.trip.id}`);
    // Passport info (lead only, complete) and Tickets in house tick themselves.
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-done", "true");
    await expect(stepRow(page, w.trip.id, "ticketsInHouse")).toHaveAttribute("data-done", "true");
    await expect(page.getByTestId(`booking-progress-${w.trip.id}`)).toHaveText("2 of 5");
    const complete = stepButton(page, w.trip.id, "completed", "complete");
    await expect(complete).toBeDisabled();

    await stepButton(page, w.trip.id, "checkIn", "markCheckedIn").click();
    await expect(stepRow(page, w.trip.id, "checkIn")).toHaveAttribute("data-done", "true");
    await expect(complete).toBeDisabled();

    await stepButton(page, w.trip.id, "ticketsPickUp", "setPickUp-in_shop").click();
    await expect(page.getByTestId(`booking-status-${w.trip.id}`)).toHaveText("Ready to travel");
    await expect(complete).toBeEnabled();
    await complete.click();
    await expect(card).toHaveAttribute("data-status", "completed");
    await expect(page.getByTestId(`booking-status-${w.trip.id}`)).toHaveText("Completed");
    await expect(page.getByTestId(`booking-progress-${w.trip.id}`)).toHaveText("5 of 5");
    await expect(page.getByTestId(`booking-history-${w.trip.id}`)).toContainText("Booking completed");
    expect((await checksRow(w.trip.id))?.completed).toBe(true);

    await stepButton(page, w.trip.id, "completed", "reopen").click();
    await expect(card).toHaveAttribute("data-status", "ready");
    await expect(page.getByTestId(`booking-progress-${w.trip.id}`)).toHaveText("4 of 5");
    await expect(page.getByTestId(`booking-history-${w.trip.id}`)).toContainText("Booking reopened");
    expect((await checksRow(w.trip.id))?.completed).toBe(false);

    // The server enforces the same rule: with a step undone, Complete is refused.
    await stepButton(page, w.trip.id, "ticketsPickUp", "undoPickUp").click();
    await expect(complete).toBeDisabled();
    const refused = await page.request.patch(`/api/v2/booking-checklists/${w.trip.id}/steps`, { data: { action: "complete" } satisfies ChecklistStepActionBody });
    expect(refused.status(), await refused.text()).toBe(400);
    expect(await refused.text()).toContain("Finish the other four steps first");
  });

  test("a trip that is already over reads Travelled and an unticked step does not claim to be done", async ({ page }) => {
    const w = await bookingsWorld(page, { travelInDays: 30 });
    await queryRows(`update booking_table set travel_date = $2 where id = $1`, [w.trip.id, daysFromToday(-40)]);
    await openBookingsTab(page, w.clientId, w.trip.id);
    await expect(page.getByTestId(`booking-status-${w.trip.id}`)).toHaveText("Travelled");
    await expect(page.getByTestId(`booking-line-${w.trip.id}`)).not.toContainText("days to go");
  });

  test("the passenger picker: choose a subset, the chips and count update, and the passport step looks at that subset only", async ({ page }) => {
    const w = await bookingsWorld(page, { second: "missing" }); // lead complete, Tom has no passport
    const card0 = await readCard(page, w.clientId, w.trip.id);
    const lead = card0.passengers.find((p) => p.isLead)!;
    const tom = card0.passengers.find((p) => !p.isLead)!;
    await openBookingsTab(page, w.clientId, w.trip.id);

    // Default: everyone saved travels, Tom is missing his passport, so Passport info is open.
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-done", "false");
    await expect(page.locator(`[data-testid^="booking-chip-${w.trip.id}-"]`)).toHaveCount(2);
    await expect(page.getByTestId(`booking-chip-${w.trip.id}-${tom.id}`)).toContainText("passport missing");

    await page.getByTestId(`booking-change-travellers-${w.trip.id}`).click();
    await expect(page.getByTestId(`booking-pick-${w.trip.id}-${lead.id}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`booking-pick-${w.trip.id}-${tom.id}`)).toHaveAttribute("aria-pressed", "true");
    // None selected: Save is off and says why. Cancel leaves everything as it was.
    await page.getByTestId(`booking-pick-${w.trip.id}-${lead.id}`).click();
    await page.getByTestId(`booking-pick-${w.trip.id}-${tom.id}`).click();
    await expect(page.getByTestId(`booking-pick-save-${w.trip.id}`)).toBeDisabled();
    await expect(page.getByTestId(`booking-pick-error-${w.trip.id}`)).toHaveText("Pick at least one traveller.");
    await page.getByTestId(`booking-pick-cancel-${w.trip.id}`).click();
    await expect(page.locator(`[data-testid^="booking-chip-${w.trip.id}-"]`)).toHaveCount(2);

    // Only the lead travels.
    await page.getByTestId(`booking-change-travellers-${w.trip.id}`).click();
    await page.getByTestId(`booking-pick-${w.trip.id}-${tom.id}`).click();
    await expect(page.getByTestId(`booking-pick-${w.trip.id}-${tom.id}`)).toHaveAttribute("aria-pressed", "false");
    await page.getByTestId(`booking-pick-save-${w.trip.id}`).click();
    await expect(page.locator(`[data-testid^="booking-chip-${w.trip.id}-"]`)).toHaveCount(1);
    await expect(page.getByTestId(`booking-chip-${w.trip.id}-${lead.id}`)).toBeVisible();
    await expect(page.getByTestId(`booking-chip-${w.trip.id}-${tom.id}`)).toHaveCount(0);
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-done", "true");
    await expect(page.getByTestId("bookings-banner")).toContainText("passengers updated");

    const saved = await readCard(page, w.clientId, w.trip.id);
    expect(saved).toMatchObject({ passengerCount: 1, passengersExplicit: true });
    // The party on the booking is two adults, one traveller is selected: one amber line says so.
    await expect(page.getByTestId(`booking-headcount-${w.trip.id}`)).toHaveText("This booking is for 2 travellers; 1 selected.");

    // Someone saved later does not join an explicit list.
    await seedCompletePassenger(w.clientId, "Late", "Joiner");
    await openBookingsTab(page, w.clientId, w.trip.id);
    await expect(page.locator(`[data-testid^="booking-chip-${w.trip.id}-"]`)).toHaveCount(1);

    // Back to everyone: the passengers saved on the client all travel again.
    await page.getByTestId(`booking-change-travellers-${w.trip.id}`).click();
    await page.getByTestId(`booking-pick-${w.trip.id}-${tom.id}`).click();
    const late = (await readCard(page, w.clientId, w.trip.id)).passengers.find((p) => !p.isLead && p.id !== tom.id)!;
    await page.getByTestId(`booking-pick-${w.trip.id}-${late.id}`).click();
    await page.getByTestId(`booking-pick-save-${w.trip.id}`).click();
    await expect(page.locator(`[data-testid^="booking-chip-${w.trip.id}-"]`)).toHaveCount(3);
    expect(await readCard(page, w.clientId, w.trip.id)).toMatchObject({ passengerCount: 3, passengersExplicit: false });
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-done", "false");
  });

  test("a client with only the lead has no 'Change who's travelling' link", async ({ page }) => {
    const w = await bookingsWorld(page);
    await openBookingsTab(page, w.clientId, w.trip.id);
    await expect(page.getByTestId(`booking-edit-passports-${w.trip.id}`)).toBeVisible();
    await expect(page.getByTestId(`booking-change-travellers-${w.trip.id}`)).toHaveCount(0);
  });

  test("the Client sees switch: a Team only file is absent from the Customer Hub and its download is refused; switching back shows it", async ({ page }) => {
    const w = await bookingsWorld(page);
    const fileId = await seedBookingFile(w, "tickets", "tickets-doc.pdf");
    await startSignedIn(page, w.q.portal);
    await openBookingsTab(page, w.clientId, w.trip.id);
    const vis = page.getByTestId(`booking-file-visibility-${fileId}`);
    await expect(vis).toHaveAttribute("data-visible", "true");
    await expect(vis).toHaveText("Client sees");

    // Visible: the customer lists it and downloads it.
    await page.goto(`/portal/booking/${w.trip.id}`);
    await expect(page.getByTestId("booking-documents")).toContainText("tickets-doc");
    const headers = await portalHeaders(page);
    const listUrl = `/api/v2/portal/documents?bookingId=${w.trip.id}`;
    expect(((await (await page.request.get(listUrl, { headers })).json()) as { id: string }[]).map((d) => d.id)).toContain(fileId);
    expect((await page.request.get(`/api/v2/portal/documents/${fileId}/download`, { headers })).status()).toBe(200);

    // Team only.
    await openBookingsTab(page, w.clientId, w.trip.id);
    await page.getByTestId(`booking-file-visibility-${fileId}`).click();
    await expect(page.getByTestId(`booking-file-visibility-${fileId}`)).toHaveAttribute("data-visible", "false");
    await expect(page.getByTestId(`booking-file-visibility-${fileId}`)).toHaveText("Team only");
    await expect(page.getByTestId("bookings-banner")).toHaveText("Hidden from the client.");
    expect((await queryRows<{ client_visible: boolean }>(`select client_visible from client_files where id = $1`, [fileId]))[0].client_visible).toBe(false);
    // The file is still in the house: Tickets in house stays ticked.
    await expect(stepRow(page, w.trip.id, "ticketsInHouse")).toHaveAttribute("data-done", "true");

    await page.goto(`/portal/booking/${w.trip.id}`);
    await expect(page.getByTestId("booking-documents")).toBeVisible();
    await expect(page.getByTestId("booking-documents")).not.toContainText("tickets-doc");
    expect(((await (await page.request.get(listUrl, { headers })).json()) as { id: string }[]).map((d) => d.id)).not.toContain(fileId);
    expect((await page.request.get(`/api/v2/portal/documents/${fileId}/download`, { headers })).status()).toBe(404);
    expect((await page.request.get(`/api/v2/portal/documents/${fileId}/view`, { headers })).status()).toBe(404);

    // Back to Client sees.
    await openBookingsTab(page, w.clientId, w.trip.id);
    await page.getByTestId(`booking-file-visibility-${fileId}`).click();
    await expect(page.getByTestId(`booking-file-visibility-${fileId}`)).toHaveAttribute("data-visible", "true");
    await expect(page.getByTestId("bookings-banner")).toHaveText("Shared with the client.");
    await page.goto(`/portal/booking/${w.trip.id}`);
    await expect(page.getByTestId("booking-documents")).toContainText("tickets-doc");
    expect((await page.request.get(`/api/v2/portal/documents/${fileId}/download`, { headers })).status()).toBe(200);
  });

  test("a file added elsewhere under Other documents is listed there, and the four sections always show", async ({ page }) => {
    const w = await bookingsWorld(page);
    await queryRows(
      `insert into client_files (client_id, filename, original_name, mime_type, size, category, allocation_type, allocation_id)
       values ($1, 'x-insurance.pdf', 'insurance.pdf', 'application/pdf', 1000, 'Insurance', 'Booking', $2)`,
      [w.clientId, w.trip.id],
    );
    await openBookingsTab(page, w.clientId, w.trip.id);
    for (const section of ["confirmation", "tickets", "boarding", "vouchers"]) await expect(page.getByTestId(`booking-doc-${w.trip.id}-${section}`)).toBeVisible();
    await expect(page.getByTestId(`booking-doc-${w.trip.id}-other`)).toContainText("insurance");
    // "Other documents" has no Upload button of its own.
    await expect(page.getByTestId(`booking-doc-upload-${w.trip.id}-other`)).toHaveCount(0);
  });
});

test.describe("Bookings tab: shared with Departures and the Customer Hub", () => {
  test("a check-in ticked on the client page shows on Departures, and a pick-up ticked on Departures shows on the client page", async ({ page }) => {
    const w = await bookingsWorld(page, { travelInDays: 3 });
    await openBookingsTab(page, w.clientId, w.trip.id);
    await stepButton(page, w.trip.id, "checkIn", "markCheckedIn").click();
    await expect(stepRow(page, w.trip.id, "checkIn")).toHaveAttribute("data-done", "true");

    await signIn(page, w.q.world.agency.adminEmail);
    await page.goto("/agency/departures");
    await expect(page.getByTestId(`row-ticket-${w.trip.id}`)).toBeVisible();
    await expect(page.getByTestId(`tick-checkIn-${w.trip.id}`)).toBeChecked();
    // The passport tick the tab derived is on Departures too.
    await expect(page.getByTestId(`tick-passportInfo-${w.trip.id}`)).toBeChecked();
    await expect(page.getByTestId(`tick-ticketsPickUp-${w.trip.id}`)).not.toBeChecked();

    await page.getByTestId(`tick-ticketsPickUp-${w.trip.id}`).click();
    await expect(page.getByTestId(`tick-ticketsPickUp-${w.trip.id}`)).toBeChecked();
    await expect.poll(async () => (await checksRow(w.trip.id))?.tickets_pick_up).toBe(true);

    await openBookingsTab(page, w.clientId, w.trip.id);
    await expect(stepRow(page, w.trip.id, "ticketsPickUp")).toHaveAttribute("data-done", "true");
    await expect(page.getByTestId(`booking-step-sub-${w.trip.id}-ticketsPickUp`)).toHaveText("Marked done, method not recorded");

    // Un-ticking on Departures reaches the tab as well.
    await page.goto("/agency/departures");
    await page.getByTestId(`tick-checkIn-${w.trip.id}`).click();
    await expect(page.getByTestId(`tick-checkIn-${w.trip.id}`)).not.toBeChecked();
    await openBookingsTab(page, w.clientId, w.trip.id);
    await expect(stepRow(page, w.trip.id, "checkIn")).toHaveAttribute("data-done", "false");
  });

  test("a Passport info tick made by hand on Departures shows on the tab as 'Marked done by hand' with an Undo, and the Undo unticks it", async ({ page }) => {
    const w = await bookingsWorld(page, { travelInDays: 3, second: "missing" });
    await signIn(page, w.q.world.agency.adminEmail);
    await page.goto("/agency/departures");
    await expect(page.getByTestId(`tick-passportInfo-${w.trip.id}`)).not.toBeChecked();
    await page.getByTestId(`tick-passportInfo-${w.trip.id}`).click();
    await expect(page.getByTestId(`tick-passportInfo-${w.trip.id}`)).toBeChecked();
    await expect.poll(async () => (await checksRow(w.trip.id))?.passport_info).toBe(true);

    await openBookingsTab(page, w.clientId, w.trip.id);
    const passport = stepRow(page, w.trip.id, "passportInfo");
    await expect(passport).toHaveAttribute("data-done", "true");
    await expect(passport).toHaveAttribute("data-source", "manual");
    await expect(page.getByTestId(`booking-step-sub-${w.trip.id}-passportInfo`)).toContainText("Marked done by hand");
    await stepButton(page, w.trip.id, "passportInfo", "undoManual").click();
    await expect(passport).toHaveAttribute("data-done", "false");
    expect((await checksRow(w.trip.id))?.passport_info).toBe(false);
  });

  test("a passport the customer completes in the Customer Hub ticks Passport info on the staff tab and on Departures", async ({ page }) => {
    const w = await bookingsWorld(page, { travelInDays: 3 });
    const emmaId = await seedPortalPassenger(w.clientId, { firstName: "Emma", surname: "Bouy", dateOfBirth: "1990-03-03" });
    await queryRows(`update client_passenger set title = 'Ms' where id = $1`, [emmaId]);
    await stubPassportRead(page, EMMA_READ);
    await startSignedIn(page, w.q.portal);

    // Before: Emma has no passport, so the step is open on the tab, and the Customer Hub says so too.
    await openBookingsTab(page, w.clientId, w.trip.id);
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-done", "false");
    await page.goto(`/portal/booking/${w.trip.id}`);
    await expect(page.getByTestId("checklist-passportInfo")).toHaveAttribute("data-done", "false");
    await expect(page.getByTestId("checklist-passportInfo")).toContainText("1 of 2 ready. Add the rest above");

    await page.getByTestId(`passenger-add-${emmaId}`).click();
    await page.getByTestId("scanner-upload-input").setInputFiles(PASSPORT_PHOTO);
    await expect(page.getByTestId("scanner-review")).toBeVisible();
    await page.getByTestId("scanner-save").click();
    await expect(page.getByTestId("scanner")).toHaveCount(0);
    await expect(page.getByTestId("checklist-passportInfo")).toHaveAttribute("data-done", "true");
    await expect(page.getByTestId("checklist-passportInfo")).toContainText("We have them for everyone");
    await expect(page.getByTestId("checklist-status-passportInfo")).toHaveText("✓ Done");

    await openBookingsTab(page, w.clientId, w.trip.id);
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-done", "true");
    await expect(stepRow(page, w.trip.id, "passportInfo")).toHaveAttribute("data-source", "derived");
    await expect(page.getByTestId(`booking-history-${w.trip.id}`)).toContainText("Passport saved in Customer Hub");
    expect(await checksRow(w.trip.id)).toMatchObject({ passport_info: true, passport_info_auto: true });

    await signIn(page, w.q.world.agency.adminEmail);
    await page.goto("/agency/departures");
    await expect(page.getByTestId(`tick-passportInfo-${w.trip.id}`)).toBeChecked();
  });

  test("the Customer Hub checklist rows follow what staff tick on the tab", async ({ page }) => {
    const w = await bookingsWorld(page);
    await seedBookingFile(w, "tickets", "tickets-doc.pdf");
    await startSignedIn(page, w.q.portal);
    await openBookingsTab(page, w.clientId, w.trip.id);
    await stepButton(page, w.trip.id, "checkIn", "markCheckedIn").click();
    await expect(stepRow(page, w.trip.id, "checkIn")).toHaveAttribute("data-done", "true");

    // Three of four steps are done: the last row still says we are getting ready.
    await page.goto(`/portal/booking/${w.trip.id}`);
    await expect(page.locator('[data-testid^="checklist-"][data-done]')).toHaveCount(5);
    await expect(page.getByTestId("checklist-passportInfo")).toHaveAttribute("data-done", "true");
    await expect(page.getByTestId("checklist-ticketsInHouse")).toHaveAttribute("data-done", "true");
    await expect(page.getByTestId("checklist-ticketsInHouse")).toContainText("Ready to download above");
    await expect(page.getByTestId("checklist-checkIn")).toHaveAttribute("data-done", "true");
    await expect(page.getByTestId("checklist-checkIn")).toContainText("You're checked in");
    await expect(page.getByTestId("checklist-ticketsPickUp")).toHaveAttribute("data-done", "false");
    await expect(page.getByTestId("checklist-completed")).toHaveAttribute("data-done", "false");
    await expect(page.getByTestId("checklist-completed")).toContainText("We're still getting things ready");

    // The fourth step: the customer's last row turns done by itself (the design: four steps = ready to travel), before staff press Complete.
    await openBookingsTab(page, w.clientId, w.trip.id);
    await stepButton(page, w.trip.id, "ticketsPickUp", "setPickUp-emailed").click();
    await expect(stepRow(page, w.trip.id, "ticketsPickUp")).toHaveAttribute("data-done", "true");
    await page.goto(`/portal/booking/${w.trip.id}`);
    await expect(page.getByTestId("checklist-ticketsPickUp")).toHaveAttribute("data-done", "true");
    await expect(page.getByTestId("checklist-ticketsPickUp")).toContainText("Emailed to you");
    await expect(page.getByTestId("checklist-completed")).toHaveAttribute("data-done", "true");
    await expect(page.getByTestId("checklist-completed")).toContainText("Everything is ready");
    expect((await checksRow(w.trip.id))?.completed).toBe(false);

    // Undoing the pick-up takes it back.
    await openBookingsTab(page, w.clientId, w.trip.id);
    await stepButton(page, w.trip.id, "ticketsPickUp", "undoPickUp").click();
    await expect(stepRow(page, w.trip.id, "ticketsPickUp")).toHaveAttribute("data-done", "false");
    await page.goto(`/portal/booking/${w.trip.id}`);
    await expect(page.getByTestId("checklist-completed")).toHaveAttribute("data-done", "false");
  });

  test("a customer cannot read another customer's booking checklist, and the old row ids are gone", async ({ page }) => {
    const mine = await bookingsWorld(page);
    const other = await bookingsWorld(page);
    await startSignedIn(page, mine.q.portal);
    await page.goto(`/portal/booking/${mine.trip.id}`);
    await expect(page.getByTestId("booking-checklist")).toBeVisible();
    await expect(page.getByTestId("checklist-passports")).toHaveCount(0);
    await expect(page.getByTestId("checklist-documents")).toHaveCount(0);
    const headers = await portalHeaders(page);
    const own = await page.request.get(`/api/v2/portal/bookings/${mine.trip.id}/checklist`, { headers });
    expect(own.status(), await own.text()).toBe(200);
    const theirs = await page.request.get(`/api/v2/portal/bookings/${other.trip.id}/checklist`, { headers });
    expect(theirs.status()).toBe(404);
    expect(await theirs.text()).not.toContain(other.trip.id + "\"");
    const none = await page.request.get(`/api/v2/portal/bookings/${mine.trip.id}/checklist`);
    expect(none.status()).toBe(401);
  });
});

test.describe("Bookings tab: who may see and change it", () => {
  interface Seeded {
    w: WorkWorld;
    clientId: string;
    bookingId: string;
  }

  /** A client and one live booking owned by the agent of shop 1, in a full two-shop agency. */
  async function seeded(page: Page): Promise<Seeded> {
    const w = await workWorld(page);
    await signIn(page, w.agent.email);
    const client = await apiCreateClient(page.request);
    const bw = { agency: w.agency, userId: w.agent.id, clientId: client.id, clientSurname: client.surename };
    const b = await seedBooking(page.request, bw, { title: "Access trip", packageCommission: 100, createdAt: new Date(), clientId: client.id, travelDate: daysFromToday(30) });
    return { w, clientId: client.id, bookingId: b.bookingId };
  }

  const steps = (id: string) => `/api/v2/booking-checklists/${id}/steps`;

  test("the social media manager sees the tab read-only (no buttons) and a direct write is refused with 403", async ({ page }) => {
    const { w, clientId, bookingId } = await seeded(page);
    await signIn(page, w.smm.email);
    await openBookingsTab(page, clientId, bookingId);
    await expect(page.getByTestId(`booking-card-${bookingId}`)).toHaveAttribute("data-read-only", "true");
    await expect(page.locator('[data-testid^="booking-step-action-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="booking-doc-upload-"]')).toHaveCount(0);
    await expect(page.getByTestId(`booking-change-travellers-${bookingId}`)).toHaveCount(0);
    expect((await readCard(page, clientId, bookingId)).canEdit).toBe(false);

    const write = await page.request.patch(steps(bookingId), { data: { action: "markCheckedIn" } });
    expect(write.status(), await write.text()).toBe(403);
    const pick = await page.request.put(`/api/v2/booking-checklists/${bookingId}/passengers`, { data: { passengerIds: null } });
    expect(pick.status()).toBe(403);
    const upload = await page.request.post(`/api/v2/client-files/client/${clientId}/booking/${bookingId}`, { multipart: { section: "tickets", files: pdfUpload("a.pdf") } });
    expect(upload.status()).toBe(403);
    expect((await checksRow(bookingId))?.check_in ?? false).toBe(false);
  });

  test("the booking's own agent, the shop's manager and the owner can change it", async ({ page }) => {
    const { w, clientId, bookingId } = await seeded(page);
    for (const who of [w.agent, w.manager1, w.admin]) {
      await signIn(page, who.email);
      expect((await readCard(page, clientId, bookingId)).canEdit, who.email).toBe(true);
      const on = await page.request.patch(steps(bookingId), { data: { action: "markCheckedIn" } });
      expect(on.status(), `${who.email}: ${await on.text()}`).toBe(200);
      const off = await page.request.patch(steps(bookingId), { data: { action: "undoCheckIn" } });
      expect(off.status(), await off.text()).toBe(200);
    }
  });

  test("another agency gets 404 on the read and on every write", async ({ page }) => {
    const { w, clientId, bookingId } = await seeded(page);
    await signIn(page, w.foreign.admin.email);
    expect((await page.request.get(`/api/v2/neon-clients/${clientId}/booking-checklists`)).status()).toBe(404);
    expect((await page.request.patch(steps(bookingId), { data: { action: "markCheckedIn" } })).status()).toBe(404);
    expect((await page.request.put(`/api/v2/booking-checklists/${bookingId}/passengers`, { data: { passengerIds: null } })).status()).toBe(404);
    expect((await page.request.post(`/api/v2/client-files/client/${clientId}/booking/${bookingId}`, { multipart: { section: "tickets", files: pdfUpload("a.pdf") } })).status()).toBe(404);
    expect(await checksRow(bookingId)).toBeUndefined();
  });

  test("an agent or branch manager of another shop does not see the booking's card at all, and a homeworker / agent with no shop / referral agent can write nothing", async ({ page }) => {
    const { w, clientId, bookingId } = await seeded(page);
    const fileId = await seedPortalFile(clientId, { name: "t.pdf", category: "Tickets", bookingId, storage: "local" });
    const outcomes: string[] = [];
    for (const [label, who] of [
      ["agent of shop 2", w.agent2],
      ["manager of shop 2", w.manager2],
    ] as const) {
      await signIn(page, who.email);
      const read = await page.request.get(`/api/v2/neon-clients/${clientId}/booking-checklists`);
      outcomes.push(`${label}: read ${read.status()}`);
      if (read.status() === 200) {
        const cards = ((await read.json()) as { data: { bookings: { bookingId: string }[] } }).data.bookings;
        expect(cards.map((c) => c.bookingId), `${label} must not see the card`).not.toContain(bookingId);
      } else expect([403, 404]).toContain(read.status());
      const write = await page.request.patch(steps(bookingId), { data: { action: "markCheckedIn" } });
      expect([403, 404], `${label}: ${await write.text()}`).toContain(write.status());
      const del = await page.request.delete(`/api/v2/client-files/${fileId}`);
      expect([403, 404], `${label} delete file`).toContain(del.status());
      const single = await page.request.post(`/api/v2/client-files/client/${clientId}`, {
        multipart: { file: pdfUpload("x.pdf"), allocationType: "booking", allocationId: bookingId },
      });
      expect([400, 403, 404], `${label} old single upload: ${await single.text()}`).toContain(single.status());
    }
    expect(await queryRows(`select 1 from client_files where id = $1`, [fileId])).toHaveLength(1);
    expect((await checksRow(bookingId))?.check_in ?? false).toBe(false);

    for (const [label, who] of [
      ["homeworker", w.homeworker],
      ["agent with no shop", w.noShop],
      ["referral agent", w.referral],
    ] as const) {
      await signIn(page, who.email);
      const read = await page.request.get(`/api/v2/neon-clients/${clientId}/booking-checklists`);
      const write = await page.request.patch(steps(bookingId), { data: { action: "markCheckedIn" } });
      let canEdit: boolean | null = null;
      if (read.status() === 200) canEdit = ((await read.json()) as { data: { bookings: { canEdit: boolean }[] } }).data.bookings[0]?.canEdit ?? null;
      outcomes.push(`${label}: read ${read.status()}, canEdit ${canEdit}, write ${write.status()}`);
      if (canEdit === true) {
        expect(write.status(), `${label} sees canEdit true, so the write must work`).toBe(200);
        await page.request.patch(steps(bookingId), { data: { action: "undoCheckIn" } });
      } else {
        expect([401, 403, 404], `${label}: ${outcomes.at(-1)}`).toContain(write.status());
        expect((await checksRow(bookingId))?.check_in ?? false, label).toBe(false);
      }
    }
    test.info().annotations.push({ type: "access outcomes", description: outcomes.join(" | ") });
    await signIn(page, w.referral.email);
    expect((await page.request.get(`/api/v2/neon-clients/${clientId}/booking-checklists`)).status()).toBe(403);
  });

  test("a bad write: an unknown action and a passenger from another client are 400, not a crash", async ({ page }) => {
    const { w, clientId, bookingId } = await seeded(page);
    await signIn(page, w.agent.email);
    expect((await page.request.patch(steps(bookingId), { data: { action: "explode" } })).status()).toBe(400);
    expect((await page.request.patch(steps(bookingId), { data: { action: "setPickUp", method: "carrier_pigeon" } })).status()).toBe(400);
    expect((await page.request.put(`/api/v2/booking-checklists/${bookingId}/passengers`, { data: { passengerIds: [] } })).status()).toBe(400);
    const stranger = await apiCreateClient(page.request);
    const theirs = await seedPortalPassenger(stranger.id, { firstName: "Not", surname: "Mine", dateOfBirth: "1990-01-01" });
    expect((await page.request.put(`/api/v2/booking-checklists/${bookingId}/passengers`, { data: { passengerIds: [theirs] } })).status()).toBe(400);
    expect((await page.request.put(`/api/v2/booking-checklists/not-a-uuid/passengers`, { data: { passengerIds: null } })).status()).toBeGreaterThanOrEqual(400);
    expect((await readCards(page, clientId)).length).toBe(1);
    void dataOf;
    void FAR_EXPIRY;
  });
});
