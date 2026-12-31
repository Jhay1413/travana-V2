/**
 * "Check unpaid in iSell" on the Balances page (/agency/balances, API GET and POST /api/v2/balances/isell-check-all).
 * Real server and database against the fake iSell on this machine (helpers/fake-isell.ts); nothing leaves the machine. The
 * background reader worker is OFF in the suite, so queued requests are never fulfilled here: the specs read the request rows.
 *
 *  - Owner and shop manager see the button; an agent has no page, no button and gets 403 on both endpoints.
 *  - The preview counts every unpaid booking whatever the page filters say, and says what is skipped.
 *  - Confirm queues exactly the right bookings (one open manual row, dispatch "reader"); fully paid, lost, no-HAY and
 *    checked-today bookings are not queued; pressing again inside 10 minutes queues nothing new.
 *  - Limits: one press queues up to 200, the agency's day up to the plan's iSell figure (500 by default); a Super Admin
 *    can lift both for one agency.
 *  - A shop manager only queues their own shop. An agency with no iSell login sees the block message and a link to Integrations.
 */
import type { Page } from "@playwright/test";
import { dataOf, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { BAL, expectRefused, openBalances, payInFull, seedBalanceBooking } from "../helpers/balances";
import { FAKE_ISELL_PASSWORD, FAKE_ISELL_USER } from "../helpers/fake-isell";
import { queryRows, seedPlatformAdmin, setOrgPlan, unique } from "../helpers/seed";
import { workWorld, type WorkWorld } from "../helpers/work";

test.describe.configure({ timeout: 240_000 });

const ALL = `${BAL}/isell-check-all`;
const SETTINGS = "/api/v2/isell-settings";

interface Result {
  queued: number;
  skipped: { noHaysRef: number; notLive: number; checkedToday: number; recentlyRequested: number; alreadyWaiting: number };
  total: number;
  estimatedMinutes: number;
  leftForLater: number;
  maxPerPress: number | null;
  dailyLimit: number | null;
  usedToday: number;
  dailyLimitReached: boolean;
}

let refSeq = 7_100_000 + Math.floor(Math.random() * 800_000);
const nextRef = (): string => `HAY-${++refSeq}`;

/** Saves the fake iSell login and passes Test login (the agency is then connected). Signed in as the owner. */
async function connectIsell(page: Page): Promise<void> {
  await page.request.put(`${SETTINGS}/credentials`, { data: { username: FAKE_ISELL_USER, password: FAKE_ISELL_PASSWORD } }).then((r) => dataOf(r, 200));
  const result = await page.request.post(`${SETTINGS}/test-login`).then((r) => dataOf<{ ok: boolean; status: string }>(r, 200));
  expect(result).toMatchObject({ ok: true, status: "connected" });
}

async function seedUnpaid(page: Page, w: WorkWorld, who: WorkWorld["agent"], days: number, ref: string | null = nextRef()): Promise<string> {
  const b = await seedBalanceBooking(page, w, who, { days });
  await queryRows(`update booking_table set hays_ref = $2 where id = $1`, [b.bookingId, ref ?? "HAYS-1"]);
  return b.bookingId;
}

/** A finished iSell check taken now (today, London day). */
const markCheckedToday = (bookingId: string): Promise<unknown> =>
  queryRows(
    `insert into booking_isell_checks (org_id, booking_id, hays_ref, checked_at, deposit_paid, balance_due, departure_date)
       select t.org_id, b.id, b.hays_ref, now(), 0, 0, b.travel_date from booking_table b join transaction t on t.id = b.transaction_id where b.id = $1`,
    [bookingId],
  );

const openRequests = (ids: string[]) =>
  queryRows<{ booking_id: string; reason: string; dispatch_status: string; fulfilled_at: string | null }>(
    `select booking_id, reason, dispatch_status, fulfilled_at from booking_isell_check_requests where booking_id = any($1::uuid[]) order by booking_id`,
    [ids],
  );

/** One agency with a connected iSell and the mix: 2 good unpaid, 1 without HAY, 1 fully paid, 1 lost, 1 checked today. */
async function seedMix(page: Page) {
  const w = await workWorld(page);
  const good1 = await seedUnpaid(page, w, w.agent, 60);
  const good2 = await seedUnpaid(page, w, w.agent, 70);
  const noHay = await seedUnpaid(page, w, w.agent, 80, null);
  const paid = await seedUnpaid(page, w, w.agent, 90);
  await payInFull(paid);
  const lost = await seedUnpaid(page, w, w.agent, 100);
  await queryRows(`update booking_table set booking_status = 'LOST' where id = $1`, [lost]);
  const today = await seedUnpaid(page, w, w.agent, 110);
  await markCheckedToday(today);
  await signIn(page, w.admin.email);
  await connectIsell(page);
  return { w, good1, good2, noHay, paid, lost, today };
}

test.describe("Check unpaid in iSell", () => {
  test("the owner sees the button; the preview counts the unpaid bookings and what is skipped, and the filters on the page do not narrow it", async ({ page }) => {
    const m = await seedMix(page);
    await openBalances(page, "filter=paid");
    await expect(page.getByTestId("button-balances-isell-check-all")).toBeVisible();
    await page.getByTestId("button-balances-isell-check-all").click();
    await expect(page.getByTestId("dialog-isell-check-all")).toBeVisible();
    await expect(page.getByTestId("text-isell-check-all-headline")).toHaveText("2 unpaid bookings will be checked in iSell.", { timeout: 60_000 });
    await expect(page.getByTestId("text-isell-check-all-skipped")).toContainText("1 checked today");
    await expect(page.getByTestId("text-isell-check-all-skipped")).toContainText("1 without a HAY reference");
    await expect(page.getByTestId("text-isell-check-all-time")).toContainText("about 2 minutes");

    // The preview queues nothing.
    expect(await openRequests([m.good1, m.good2, m.noHay, m.paid, m.lost, m.today])).toHaveLength(0);
    const api = await page.request.get(ALL).then((r) => dataOf<Result>(r, 200));
    expect(api).toMatchObject({ queued: 2, total: 4, leftForLater: 0, maxPerPress: 200, dailyLimit: 500, usedToday: 0, estimatedMinutes: 2, skipped: { noHaysRef: 1, notLive: 0, checkedToday: 1, recentlyRequested: 0 } });
    await page.getByTestId("button-isell-check-all-cancel").click();
    await expect(page.getByTestId("dialog-isell-check-all")).toHaveCount(0);
  });

  test("Confirm queues exactly the right bookings for the reader; pressing again inside 10 minutes queues nothing new", async ({ page }) => {
    const m = await seedMix(page);
    await openBalances(page);
    await page.getByTestId("button-balances-isell-check-all").click();
    await expect(page.getByTestId("button-isell-check-all-confirm")).toBeEnabled({ timeout: 60_000 });
    await page.getByTestId("button-isell-check-all-confirm").click();
    await expect(page.getByText("2 bookings queued for iSell", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("dialog-isell-check-all")).toHaveCount(0);

    const rows = await openRequests([m.good1, m.good2, m.noHay, m.paid, m.lost, m.today]);
    expect(rows.map((r) => r.booking_id).sort()).toEqual([m.good1, m.good2].sort());
    for (const r of rows) expect(r).toMatchObject({ reason: "manual", dispatch_status: "reader", fulfilled_at: null });

    // Again straight away: both are inside the 10-minute wait, so nothing new and nothing fails.
    const again = await page.request.post(ALL).then((r) => dataOf<Result>(r, 201));
    expect(again).toMatchObject({ queued: 0, skipped: { recentlyRequested: 2, checkedToday: 1, noHaysRef: 1 } });
    expect(await openRequests([m.good1, m.good2])).toHaveLength(2);
    await page.getByTestId("button-balances-isell-check-all").click();
    await expect(page.getByTestId("text-isell-check-all-headline")).toHaveText("Nothing needs checking right now.", { timeout: 60_000 });
    await expect(page.getByTestId("button-isell-check-all-confirm")).toHaveCount(0);
  });

  test("the row's Check iSell button queues that one booking only", async ({ page }) => {
    const m = await seedMix(page);
    await openBalances(page);
    // The opening filter ("Within a month") does not reach these bookings.
    await page.getByTestId("chip-balances-all").click();
    await expect(page.getByTestId(`button-balance-isell-${m.noHay}`)).toBeDisabled({ timeout: 60_000 });
    const button = page.getByTestId(`button-balance-isell-${m.good1}`);
    await button.click();
    await expect(page.getByText("Check requested", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(button).toHaveText("Requested");
    await expect(button).toBeDisabled();

    const rows = await openRequests([m.good1, m.good2, m.noHay, m.paid, m.lost, m.today]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ booking_id: m.good1, reason: "manual", dispatch_status: "reader", fulfilled_at: null });

    await page.getByTestId("chip-balances-paid").click();
    await expect(page.getByTestId(`row-balance-${m.paid}`)).toBeVisible();
    await expect(page.getByTestId(`button-balance-isell-${m.paid}`)).toHaveCount(0);
  });

  test("a shop manager sees the button and only queues their own shop's bookings", async ({ page }) => {
    const w = await workWorld(page);
    const mine = await seedUnpaid(page, w, w.agent, 60);
    const theirs = await seedUnpaid(page, w, w.agent2, 60);
    await signIn(page, w.admin.email);
    await connectIsell(page);

    await signIn(page, w.manager1.email);
    await openBalances(page);
    await expect(page.getByTestId("button-balances-isell-check-all")).toBeVisible();
    const preview = await page.request.get(ALL).then((r) => dataOf<Result>(r, 200));
    expect(preview).toMatchObject({ queued: 1, total: 1 });
    const done = await page.request.post(ALL).then((r) => dataOf<Result>(r, 201));
    expect(done.queued).toBe(1);
    expect((await openRequests([mine, theirs])).map((r) => r.booking_id)).toEqual([mine]);

    // The owner sees both shops.
    await signIn(page, w.admin.email);
    const all = await page.request.get(ALL).then((r) => dataOf<Result>(r, 200));
    expect(all).toMatchObject({ queued: 1, total: 2, skipped: { recentlyRequested: 1 } });
  });

  test("an agent has no button and both endpoints answer 403", async ({ page }) => {
    const w = await workWorld(page);
    await seedUnpaid(page, w, w.agent, 60);
    await signIn(page, w.agent.email);
    await page.goto("/agency/balances");
    await expect(page.getByTestId("button-balances-isell-check-all")).toHaveCount(0);
    await expectRefused(await page.request.get(ALL), 403);
    await expectRefused(await page.request.post(ALL), 403);
  });

  test("another agency's owner never reaches this agency's bookings", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedUnpaid(page, w, w.agent, 60);
    await signIn(page, w.foreign.admin.email);
    const res = await page.request.get(ALL);
    // Their own agency has no login saved, so the preview is the block; either way nothing of ours is read or queued.
    expect([200, 409]).toContain(res.status());
    if (res.status() === 200) expect((await res.json()).data).toMatchObject({ total: 0, queued: 0 });
    expect(await openRequests([b])).toHaveLength(0);
  });

  test("an agency with no iSell login sees the block message and a link to Integrations, and nothing is queued", async ({ page }) => {
    const w = await workWorld(page);
    const b = await seedUnpaid(page, w, w.agent, 60);
    await signIn(page, w.admin.email);
    await openBalances(page);
    await page.getByTestId("button-balances-isell-check-all").click();
    await expect(page.getByTestId("isell-check-all-error")).toContainText("Save your iSell login on Integrations to switch on iSell checks", { timeout: 60_000 });
    await expect(page.getByTestId("link-isell-check-all-integrations")).toHaveAttribute("href", "/agency/integrations");
    await expect(page.getByTestId("button-isell-check-all-confirm")).toHaveCount(0);
    const res = await page.request.post(ALL);
    expect(res.status()).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ISELL_LOGIN_NEEDED" });
    expect(await openRequests([b])).toHaveLength(0);
  });
});

/** A plan of its own with this many iSell checks a day. */
async function planWithDaily(orgId: string, isellDaily: number): Promise<void> {
  const code = unique("isell").slice(0, 32);
  await queryRows(`insert into plans (code, name, price_cents, seat_limit, is_public, allowances) values ($1, 'E2E iSell', 4900, 10, false, $2::jsonb)`, [
    code,
    JSON.stringify({ isellDaily }),
  ]);
  await setOrgPlan(orgId, code, 10);
}

test.describe("Check unpaid in iSell: limits", () => {
  test("the confirm says how many go now; the soonest balance goes first; the day's limit then stops the next press", async ({ page }) => {
    const w = await workWorld(page);
    const later = await seedUnpaid(page, w, w.agent, 200);
    const soonest = await seedUnpaid(page, w, w.agent, 100);
    const next = await seedUnpaid(page, w, w.agent, 150);
    await planWithDaily(w.agency.orgId, 2);
    await signIn(page, w.admin.email);
    await connectIsell(page);

    await openBalances(page);
    await page.getByTestId("button-balances-isell-check-all").click();
    await expect(page.getByTestId("text-isell-check-all-headline")).toHaveText("2 of 3 will be checked now. Press again later or tomorrow for the rest.", { timeout: 60_000 });
    await expect(page.getByTestId("text-isell-check-all-limit")).toHaveText("Your daily limit is 2 checks. 0 used today.");
    await page.getByTestId("button-isell-check-all-confirm").click();
    await expect(page.getByText("2 bookings queued for iSell", { exact: true })).toBeVisible({ timeout: 60_000 });
    expect((await openRequests([later, soonest, next])).map((r) => r.booking_id).sort()).toEqual([soonest, next].sort());

    await page.getByTestId("button-balances-isell-check-all").click();
    await expect(page.getByTestId("text-isell-check-all-headline")).toHaveText("Today's limit of 2 checks is used up. Try again tomorrow.", { timeout: 60_000 });
    await expect(page.getByTestId("button-isell-check-all-confirm")).toHaveCount(0);
    const res = await page.request.post(ALL);
    expect(res.status()).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ISELL_DAILY_LIMIT" });
    expect(await openRequests([later])).toHaveLength(0);
  });

  test("a Super Admin switches the limits off for one agency", async ({ page }) => {
    const w = await workWorld(page);
    const ids = [await seedUnpaid(page, w, w.agent, 100), await seedUnpaid(page, w, w.agent, 150), await seedUnpaid(page, w, w.agent, 200)];
    await planWithDaily(w.agency.orgId, 1);
    await signIn(page, w.admin.email);
    await connectIsell(page);
    expect(await page.request.get(ALL).then((r) => dataOf<Result>(r, 200))).toMatchObject({ queued: 1, leftForLater: 2 });
    // The owner cannot lift their own limits.
    await expectRefused(await page.request.patch(`/api/v2/platform-admin/organizations/${w.agency.orgId}/unlimited`, { data: { isellChecks: true } }), 403);

    const superAdmin = await seedPlatformAdmin();
    await signIn(page, superAdmin.email);
    await page.goto(`/platform-admin/organizations/${w.agency.orgId}`);
    await page.getByTestId("tab-isell").click();
    const limitSwitch = page.getByTestId("switch-unlimited-isellChecks");
    await expect(limitSwitch).toHaveAttribute("aria-checked", "false", { timeout: 90_000 });
    await limitSwitch.click();
    await expect(limitSwitch).toHaveAttribute("aria-checked", "true");

    await signIn(page, w.admin.email);
    const done = await page.request.post(ALL).then((r) => dataOf<Result>(r, 201));
    expect(done).toMatchObject({ queued: 3, leftForLater: 0, dailyLimit: null, maxPerPress: null });
    expect(await openRequests(ids)).toHaveLength(3);
  });
});
