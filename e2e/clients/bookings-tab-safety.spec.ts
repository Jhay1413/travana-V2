/**
 * Safety for the Bookings tab: ticking steps, completing and reopening, uploading, changing who travels and a customer's
 * passport save must never send a message to the customer. Serial lane: it compares the shared outbound log and the one fake
 * SMS / WhatsApp provider before and after.
 */
import { OUTBOUND_LOG } from "../helpers/env";
import { bookingsWorld, seedBookingFile, seedCompletePassenger } from "../helpers/bookings-tab";
import { expect, test } from "../helpers/fixtures";
import { fakeProviders } from "../helpers/fake-providers";
import { readOutboundAttempts } from "../helpers/outbound-report";
import { startSignedIn } from "../helpers/portal";
import { seedPortalPassenger } from "../helpers/portal-paperwork";
import { queryRows } from "../helpers/seed";

test("a whole Bookings flow (check in, pick-up, complete, reopen, upload state, who travels, a customer's passport save) sends no customer message and makes no outside connection", async ({ page }) => {
  const w = await bookingsWorld(page, { second: "complete" });
  await fakeProviders.reset();
  const attemptsBefore = readOutboundAttempts(OUTBOUND_LOG).length;
  const api = page.request;
  const step = (data: Record<string, unknown>) => api.patch(`/api/v2/booking-checklists/${w.trip.id}/steps`, { data });

  await seedBookingFile(w, "tickets", "t.pdf");
  await seedBookingFile(w, "boarding", "b1.pdf");
  await seedBookingFile(w, "boarding", "b2.pdf");
  // The tab read is what turns the seeded files into ticks (a real upload syncs by itself).
  expect((await api.get(`/api/v2/neon-clients/${w.clientId}/booking-checklists`)).status()).toBe(200);
  expect((await step({ action: "markCheckedIn" })).status()).toBe(200);
  expect((await step({ action: "setPickUp", method: "emailed" })).status()).toBe(200);
  expect((await step({ action: "complete" })).status()).toBe(200);
  expect((await step({ action: "reopen" })).status()).toBe(200);
  const cards = await (await api.get(`/api/v2/neon-clients/${w.clientId}/booking-checklists`)).json();
  const emma = (cards as { data: { bookings: { passengers: { id: string; isLead: boolean }[] }[] } }).data.bookings[0].passengers.find((p) => !p.isLead)!;
  expect((await api.put(`/api/v2/booking-checklists/${w.trip.id}/passengers`, { data: { passengerIds: [emma.id] } })).status()).toBe(200);
  await seedCompletePassenger(w.clientId, "Late", "Joiner");

  // A customer saves a passport in the Customer Hub.
  const tom = await seedPortalPassenger(w.clientId, { firstName: "Tom", surname: "Bouy", dateOfBirth: "2012-04-01" });
  await startSignedIn(page, w.q.portal);
  await page.goto(`/portal/booking/${w.trip.id}`);
  const token = await page.evaluate(() => localStorage.getItem("portal_token"));
  const save = await api.put(`/api/v2/portal/passengers/${tom}/passport`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { firstName: "Tom", surname: "Bouy", dateOfBirth: "2012-04-01", nationality: "British Citizen", sex: "M", passportNumber: "612345678", passportIssueDate: "2024-01-01", passportExpiry: "2034-01-01" },
  });
  expect(save.status(), await save.text()).toBe(200);
  await expect(page.getByTestId("booking-checklist")).toBeVisible();

  // Nothing went out.
  expect(await fakeProviders.calls()).toEqual([]);
  expect(readOutboundAttempts(OUTBOUND_LOG).length).toBe(attemptsBefore);
  for (const table of ["customer_message_log", "sms_messages", "portal_messages"]) {
    expect(await queryRows(`select 1 from ${table} where client_id = $1`, [w.clientId]), table).toHaveLength(0);
  }
});
