/**
 * The Balances list (/agency/departures/balances): every unpaid booking, "Balance due" (final-balance date reached) first then
 * "Due <date>", soonest departure first inside each group, the status line, and ?branchId= scoping. A branch manager cannot widen
 * their scope with another branch's id.
 *
 * Seeded (default operator weeks = 14, so the final balance is due 98 days before travel; T = today):
 *   shop 1 (Ann): A +60 days (due), B +20 (due), C +150 (not yet, due T+52), D +120 (not yet, due T+22)
 *   shop 2 (Sam): E +40 (due)
 * Agency view order: B, E, A (due, soonest travel first), then D, C. "5 bookings · 0 fully paid · 5 still to pay: 3 balance due now,
 * 2 not due yet". Shop 1 only: 4 bookings, 2 due now, 2 not due yet.
 */
import type { Page } from "@playwright/test";
import { apiCreateClient, dataOf, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { seedBooking, workWorld, type Person, type WorkWorld } from "../helpers/work";

test.describe.configure({ timeout: 150_000 });

const DAY = 86_400_000;
const ymdPlus = (days: number): string => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

interface World {
  w: WorkWorld;
  ids: { a: string; b: string; c: string; d: string; e: string };
}

async function seed(page: Page): Promise<World> {
  const w = await workWorld(page);
  const make = async (who: Person, title: string, days: number): Promise<string> => {
    await signIn(page, who.email);
    const client = await apiCreateClient(page.request);
    const bw = { agency: w.agency, userId: who.id, clientId: client.id, clientSurname: client.surename };
    return (await seedBooking(page.request, bw, { title, packageCommission: 100, createdAt: new Date(), clientId: client.id, travelDate: ymdPlus(days) })).bookingId;
  };
  const a = await make(w.agent, "A due", 60);
  const b = await make(w.agent, "B due", 20);
  const c = await make(w.agent, "C not yet", 150);
  const d = await make(w.agent, "D not yet", 120);
  const e = await make(w.agent2, "E other shop", 40);
  return { w, ids: { a, b, c, d, e } };
}

async function rowIds(page: Page): Promise<string[]> {
  return page.locator('[data-testid^="row-balance-"]').evaluateAll((els) => els.map((e) => (e.getAttribute("data-testid") ?? "").replace("row-balance-", "")));
}

test.describe("Balances list", () => {
  test("agency view: badges, order and status line", { tag: "@smoke" }, async ({ page }) => {
    const { w, ids } = await seed(page);
    await signIn(page, w.admin.email);
    await page.goto("/agency/departures/balances");
    await expect(page.getByTestId("card-balances")).toBeVisible();
    await expect(page.getByTestId("text-balances-status")).toHaveText("5 bookings · 0 fully paid · 5 still to pay: 3 balance due now, 2 not due yet");
    await expect.poll(() => rowIds(page)).toEqual([ids.b, ids.e, ids.a, ids.d, ids.c]);

    for (const id of [ids.a, ids.b, ids.e]) {
      await expect(page.getByTestId(`badge-due-${id}`)).toHaveAttribute("data-due-now", "true");
      await expect(page.getByTestId(`badge-due-${id}`)).toContainText("Balance due");
    }
    // Not due yet: "Due <final-balance date>" = travel minus 14 weeks. D: T+22, C: T+52.
    const label = (days: number): string => {
      const d = new Date(Date.now() + days * DAY);
      return `Due ${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}`;
    };
    await expect(page.getByTestId(`badge-due-${ids.d}`)).toHaveAttribute("data-due-now", "false");
    await expect(page.getByTestId(`badge-due-${ids.d}`)).toContainText(label(22));
    await expect(page.getByTestId(`badge-due-${ids.c}`)).toContainText(label(52));
    await expect(page.getByTestId("segment-balances-unpaid")).toContainText("Not paid 5");

    // Marking the soonest one fully paid removes its badge and one from the due count.
    expect((await page.request.patch(`/api/v2/departures/${ids.b}/checks`, { data: { key: "fullyPaid", value: true } })).status()).toBe(200);
    await page.reload();
    await expect(page.getByTestId("text-balances-status")).toHaveText("5 bookings · 1 fully paid · 4 still to pay: 2 balance due now, 2 not due yet");
  });

  test("?branchId= limits the list to that shop", async ({ page }) => {
    const { w, ids } = await seed(page);
    await signIn(page, w.admin.email);
    await page.goto(`/agency/departures/balances?branchId=${w.agency.branchId}`);
    await expect(page.getByTestId("text-balances-status")).toHaveText("4 bookings · 0 fully paid · 4 still to pay: 2 balance due now, 2 not due yet");
    await expect.poll(() => rowIds(page)).toEqual([ids.b, ids.a, ids.d, ids.c]);
    await page.goto(`/agency/departures/balances?branchId=${w.branch2Id}`);
    await expect(page.getByTestId("text-balances-status")).toHaveText("1 booking · 0 fully paid · 1 still to pay: 1 balance due now, 0 not due yet");
    await expect.poll(() => rowIds(page)).toEqual([ids.e]);
    // A malformed id means the whole agency.
    await page.goto("/agency/departures/balances?branchId=nope");
    await expect(page.getByTestId("text-balances-status")).toContainText("5 bookings");
  });

  test("a branch manager sees only their own shop and cannot widen it with another branch id", async ({ page }) => {
    const { w, ids } = await seed(page);
    await signIn(page, w.manager1.email);
    await page.goto("/agency/departures/balances");
    await expect(page.getByTestId("text-balances-status")).toHaveText("4 bookings · 0 fully paid · 4 still to pay: 2 balance due now, 2 not due yet");
    // Asking for the other shop (screen and API) never returns its bookings.
    await page.goto(`/agency/departures/balances?branchId=${w.branch2Id}`);
    await page.waitForLoadState("load");
    await expect(page.getByTestId(`row-balance-${ids.e}`)).toHaveCount(0);
    const res = await page.request.get(`/api/v2/departures?branchId=${w.branch2Id}&from=${ymdPlus(-1)}&to=${ymdPlus(400)}`);
    if (res.status() === 200) {
      const rows = await dataOf<Array<{ bookingId: string }>>(res);
      expect(rows.map((r) => r.bookingId)).not.toContain(ids.e);
    } else {
      expect([400, 403, 404]).toContain(res.status());
    }
  });
});
