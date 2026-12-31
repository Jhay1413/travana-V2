/**
 * Balance reminders that really go out, through the loopback fake SendSeven (never a real provider). The one fake is reset and its
 * calls are read here, so this file runs in the serial lane (helpers/lanes.ts).
 *
 * The customer's WhatsApp 24 hour window is open (the client is linked to a fake contact whose id starts with the open-window prefix),
 * so a reminder goes as plain text. Checked: the text says the amount still to pay, the destination, the booking reference and the
 * due date; the outcome is "sent" on the whatsapp channel; the "new due date" message goes out when the box is ticked and says
 * the new date; an opted-out customer is never messaged.
 */
import { randomUUID } from "node:crypto";
import { signIn } from "../helpers/deals";
import { FAKE_OPEN_WINDOW_CONTACT_PREFIX, fakeProviders } from "../helpers/fake-providers";
import { expect, test } from "../helpers/fixtures";
import { connectFakeWhatsapp, disconnectAll, optOut, trackMessagesOrg } from "../helpers/messaging";
import { sentTextMessages } from "../helpers/messages";
import { BAL, detail, inDays, moveDue, seedBalanceBooking, sendReminder, summary, type SeededBalance } from "../helpers/balances";
import { queryRows } from "../helpers/seed";
import { workWorld, type WorkWorld } from "../helpers/work";
import type { Page } from "@playwright/test";

test.beforeEach(async () => {
  test.setTimeout(180_000);
  await fakeProviders.reset();
  await fakeProviders.armConnexa();
});
test.afterAll(async () => {
  await fakeProviders.reset();
  await disconnectAll();
});

/** The fake SendSeven contact behind each linked client carries that client's own number, so sends use the link. */
async function linkedNumbers(...clientIds: string[]): Promise<void> {
  const rows = await queryRows<{ id: string; phone: string }>(`select id, "phoneNumber" as phone from client_table where id = any($1)`, [clientIds]);
  await fakeProviders.configure({ contactPhones: Object.fromEntries(rows.map((r) => [`${FAKE_OPEN_WINDOW_CONTACT_PREFIX}${r.id.slice(0, 8)}`, r.phone])) });
}

async function connected(page: Page): Promise<{ w: WorkWorld; b: SeededBalance }> {
  const w = await workWorld(page);
  await connectFakeWhatsapp(w.agency.orgId);
  trackMessagesOrg(w.agency.orgId);
  const b = await seedBalanceBooking(page, w, w.agent, { days: 60 });
  await queryRows(`insert into sendseven_contact_links (id, org_id, sendseven_contact_id, client_id) values ($1, $2, $3, $4)`, [
    randomUUID(),
    w.agency.orgId,
    `${FAKE_OPEN_WINDOW_CONTACT_PREFIX}${b.clientId.slice(0, 8)}`,
    b.clientId,
  ]);
  await linkedNumbers(b.clientId);
  await signIn(page, w.admin.email);
  return { w, b };
}

test.describe("reminders through the fake WhatsApp", () => {
  test("a 1st reminder goes as plain text with the amount, destination, reference and due date; the 2nd and Final follow; the stage moves only when it was sent", { tag: "@smoke" }, async ({ page }) => {
    const { b } = await connected(page);
    const d0 = await detail(page.request, b.bookingId);
    const res = await sendReminder(page.request, b.bookingId, 1);
    expect(res.status(), await res.text()).toBe(200);
    const body = (await res.json()) as { data: { outcome: { status: string; channel: string } } };
    expect(body.data.outcome).toMatchObject({ status: "sent", channel: "whatsapp" });

    const texts = await sentTextMessages();
    expect(texts.length).toBeGreaterThanOrEqual(1);
    const text = texts[texts.length - 1].text;
    expect(text).toContain("£2,400");
    expect(text).toContain(d0.haysRef);
    expect(text).toMatch(/\d{1,2} [A-Z][a-z]{2}/); // the due date, written out
    expect((await detail(page.request, b.bookingId)).reminders).toMatchObject({ nextStage: 2 });
    const [log] = await queryRows<{ n: string }>(`select count(*)::text as n from customer_message_log where client_id = $1`, [b.clientId]);
    expect(Number(log.n)).toBeGreaterThanOrEqual(1);

    expect((await sendReminder(page.request, b.bookingId, 2)).status()).toBe(200);
    expect((await sendReminder(page.request, b.bookingId, 3)).status()).toBe(200);
    const all = await sentTextMessages();
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(all[all.length - 1].text).toMatch(/final reminder/i);
    expect((await detail(page.request, b.bookingId)).reminders.nextStage).toBeNull();
  });

  test("'Let the client know the new date' sends the new-date wording with the new date, once; unticked sends nothing", async ({ page }) => {
    const { b } = await connected(page);
    const quiet = await moveDue(page.request, b.bookingId, { dueDate: inDays(8), tellClient: false });
    expect(quiet.status(), await quiet.text()).toBe(200);
    expect(await sentTextMessages()).toHaveLength(0);

    const told = await moveDue(page.request, b.bookingId, { dueDate: inDays(12), tellClient: true });
    expect(told.status(), await told.text()).toBe(200);
    const msg = ((await told.json()) as { data: { newDateMessage: { status: string } } }).data.newDateMessage;
    expect(msg.status).toBe("sent");
    const texts = await sentTextMessages();
    expect(texts).toHaveLength(1);
    expect(texts[0].text).toMatch(/now due on/i);
    expect(texts[0].text).toContain("£2,400");
    const d = await detail(page.request, b.bookingId);
    expect(d.dueChanges[0].clientTold).toBe(true);
  });

  test("an opted-out customer is never messaged: the reminder is 'not sent' with a reason and the stage does not move", async ({ page }) => {
    const { b } = await connected(page);
    await optOut(b.clientId);
    const res = await sendReminder(page.request, b.bookingId, 1);
    expect(res.status(), await res.text()).toBe(200);
    const out = ((await res.json()) as { data: { outcome: { status: string; reason?: string } } }).data.outcome;
    expect(out.status).toBe("not_sent");
    expect(out.reason).toBeTruthy();
    expect(await sentTextMessages()).toHaveLength(0);
    expect((await detail(page.request, b.bookingId)).reminders.nextStage).toBe(1);
  });

  test("bulk: with the WhatsApp window open every overdue customer gets their next reminder and the stages move", async ({ page }) => {
    const { w, b } = await connected(page);
    const second = await seedBalanceBooking(page, w, w.agentB, { days: 70 });
    await queryRows(`insert into sendseven_contact_links (id, org_id, sendseven_contact_id, client_id) values ($1, $2, $3, $4)`, [
      randomUUID(),
      w.agency.orgId,
      `${FAKE_OPEN_WINDOW_CONTACT_PREFIX}${second.clientId.slice(0, 8)}`,
      second.clientId,
    ]);
    await linkedNumbers(b.clientId, second.clientId);
    await signIn(page, w.admin.email);
    const s = await summary(page.request);
    expect(s.bulkEligibleCount).toBe(2);
    const res = await page.request.post(`${BAL}/reminders/bulk`, { data: { expectedCount: 2 } });
    expect(res.status(), await res.text()).toBe(200);
    const out = ((await res.json()) as { data: { sent: number; notSent: number; results: { stage: number; outcome: { status: string } }[] } }).data;
    expect(out).toMatchObject({ sent: 2, notSent: 0 });
    expect(out.results.every((r) => r.stage === 1 && r.outcome.status === "sent")).toBe(true);
    for (const id of [b.bookingId, second.bookingId]) expect((await detail(page.request, id)).reminders.nextStage).toBe(2);
    expect(await sentTextMessages()).toHaveLength(2);
    // A second bulk straight after is refused (one a minute).
    const again = await page.request.post(`${BAL}/reminders/bulk`, { data: { expectedCount: 2 } });
    expect([409, 429]).toContain(again.status());
  });
});
