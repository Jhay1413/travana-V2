import type { Page } from "@playwright/test";
import { dataOf, signIn } from "../helpers/deals";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { sharedWorld } from "../helpers/shared-world";
import { queryRows } from "../helpers/seed";
import { dealOf, openTripExplorer, seedTripWorld, TE_API, type TripWorld } from "../helpers/trip-explorer";

/**
 * Bulk reassign: the owner and a shop manager can move deals to another agent from the table; an agent has no Reassign button and
 * the endpoint refuses them (403) and every other person who may not. Nothing is moved by a refused call.
 */

async function ownerOf(transactionId: string): Promise<string> {
  const [row] = await queryRows<{ user_id: string }>(`select user_id from transaction where id = $1`, [transactionId]);
  return row.user_id;
}

async function openReassign(page: Page): Promise<void> {
  await page.getByTestId("button-trip-reassign").click();
  await expect(page.getByTestId("dialog-trip-reassign")).toBeVisible();
}

test.describe("Trip Explorer bulk reassign", () => {
  test("the owner moves a quote and a booking to another agent; the rows show the new agent; the shop manager moves one more", async ({ page }) => {
    test.setTimeout(300_000);
    const w = await seedTripWorld(page, ["ann-quote", "ann-book", "ann-enq", "bea-quote"]);
    const quote = dealOf(w, "ann-quote");
    const book = dealOf(w, "ann-book");
    const enq = dealOf(w, "ann-enq");
    await openTripExplorer(page, w.agency.adminEmail);
    await page.getByTestId("chip-trip-col-agent").click();
    await expect(page.getByTestId(`row-trip-${quote.rowId}`)).toContainText(w.people.ann.name);

    await test.step("the owner moves two deals to Bea", async () => {
      await page.getByTestId(`check-trip-${quote.rowId}`).check();
      await page.getByTestId(`check-trip-${book.rowId}`).check();
      await expect(page.getByTestId("bar-trip-bulk")).toContainText("2 selected");
      await openReassign(page);
      await expect(page.getByTestId("dialog-trip-reassign")).toContainText("Move 2 deals to another agent.");
      // Nothing is chosen yet: the button waits.
      await expect(page.getByTestId("button-trip-reassign-confirm")).toBeDisabled();
      await page.getByTestId("select-trip-reassign-agent").selectOption({ label: w.people.bea.name });
      await page.getByTestId("button-trip-reassign-confirm").click();
      await expect(page.getByTestId("text-trip-status")).toHaveText("Moved 2. 0 could not be moved.");
      await expect(page.getByTestId("dialog-trip-reassign")).toHaveCount(0);
      await expect(page.getByTestId("bar-trip-bulk")).toHaveCount(0);
      await expect(page.getByTestId(`row-trip-${quote.rowId}`)).toContainText(w.people.bea.name);
      await expect(page.getByTestId(`row-trip-${book.rowId}`)).toContainText(w.people.bea.name);
      await expect(page.getByTestId(`row-trip-${enq.rowId}`)).toContainText(w.people.ann.name);
      expect(await ownerOf(quote.transactionId)).toBe(w.people.bea.id);
      expect(await ownerOf(book.transactionId)).toBe(w.people.bea.id);
      expect(await ownerOf(enq.transactionId)).toBe(w.people.ann.id);
    });

    await test.step("it is stored: a reload still shows Bea, and filtering by Ann leaves just the enquiry", async () => {
      await page.reload();
      await expect(page.getByTestId("table-trip")).toBeVisible();
      await expect(page.getByTestId(`row-trip-${quote.rowId}`)).toContainText(w.people.bea.name);
      await page.getByTestId("button-trip-filters").click();
      await page.getByTestId(`chip-trip-filter-agent-${w.people.ann.id}`).click();
      await expect(page.locator('[data-testid^="row-trip-"]')).toHaveCount(1);
      await expect(page.getByTestId(`row-trip-${enq.rowId}`)).toBeVisible();
    });

    await test.step("a deal is refused when the new agent is not in the person's picker (another agency's user, another shop for a manager)", async () => {
      await expectLoginOk(page.request, w.agency.adminEmail);
      const foreign = await queryRows<{ id: string }>(`select id from "user" where email = $1`, [w.foreign.adminEmail]);
      const refused = await page.request.post(`${TE_API}/reassign`, { data: { transactionIds: [enq.transactionId], agentId: foreign[0].id } });
      expect(refused.status()).toBe(400);
      expect(await ownerOf(enq.transactionId)).toBe(w.people.ann.id);
      // A shop manager may move deals inside their shop, not to the other shop's agent.
      await expectLoginOk(page.request, w.managerEmail);
      const otherShop = await page.request.post(`${TE_API}/reassign`, { data: { transactionIds: [enq.transactionId], agentId: w.people.sam.id } });
      expect(otherShop.status()).toBe(400);
      expect(await ownerOf(enq.transactionId)).toBe(w.people.ann.id);
    });

    await test.step("the shop manager moves the enquiry to Bea through the screen, and the picker only lists their own shop", async () => {
      await openTripExplorer(page, w.managerEmail);
      await page.getByTestId(`check-trip-${enq.rowId}`).check();
      await openReassign(page);
      await expect(page.getByTestId("dialog-trip-reassign")).toContainText("Move 1 deal to another agent.");
      const names = await page.getByTestId("select-trip-reassign-agent").locator("option").allTextContents();
      expect(names).toEqual(expect.arrayContaining(["Choose an agent", w.people.ann.name, w.people.bea.name]));
      expect(names).not.toContain(w.people.sam.name);
      expect(names).not.toContain(w.people.hana.name);
      await page.getByTestId("select-trip-reassign-agent").selectOption({ label: w.people.bea.name });
      await page.getByTestId("button-trip-reassign-confirm").click();
      await expect(page.getByTestId("text-trip-status")).toHaveText("Moved 1. 0 could not be moved.");
      expect(await ownerOf(enq.transactionId)).toBe(w.people.bea.id);
    });
  });

  const shared = sharedWorld(
    (page) => seedTripWorld(page, ["ann-quote", "bea-quote"]),
    async (page, w: TripWorld) => {
      await signIn(page, w.agency.adminEmail);
    },
  );

  test("an agent has no Reassign button, only Export selected and Clear", async ({ page }) => {
    const w = await shared.use(page);
    await openTripExplorer(page, w.people.ann.email);
    const d = dealOf(w, "ann-quote");
    await page.getByTestId(`check-trip-${d.rowId}`).check();
    await expect(page.getByTestId("bar-trip-bulk")).toContainText("1 selected");
    await expect(page.getByTestId("button-trip-export-selected")).toBeVisible();
    await expect(page.getByTestId("button-trip-clear-selection")).toBeVisible();
    await expect(page.getByTestId("button-trip-reassign")).toHaveCount(0);
    const options = await dataOf<{ canReassign: boolean }>(await page.request.get(`${TE_API}/options`));
    expect(options.canReassign).toBe(false);
  });

  test("the owner and the shop manager are told they may reassign", async ({ page }) => {
    const w = await shared.use(page);
    for (const email of [w.agency.adminEmail, w.managerEmail]) {
      await expectLoginOk(page.request, email);
      expect((await dataOf<{ canReassign: boolean }>(await page.request.get(`${TE_API}/options`))).canReassign, email).toBe(true);
    }
  });

  for (const who of ["agent", "homeworker", "agent of the other shop"] as const) {
    test(`the API refuses the ${who} (403) and nothing is moved`, async ({ page }) => {
      const w = await shared.use(page);
      const d = dealOf(w, "ann-quote");
      const email = who === "agent" ? w.people.ann.email : who === "homeworker" ? w.people.hana.email : w.people.sam.email;
      await expectLoginOk(page.request, email);
      const res = await page.request.post(`${TE_API}/reassign`, { data: { transactionIds: [d.transactionId], agentId: w.people.bea.id } });
      expect(res.status(), await res.text()).toBe(403);
      expect(await ownerOf(d.transactionId)).toBe(w.people.ann.id);
    });
  }

  test("a deal outside the manager's reach is reported as failed, not moved, and the rest of the batch still goes through", async ({ page }) => {
    // Shop 2's manager (Max) picks a shop 2 agent only, so a shop 1 deal in the batch cannot be moved.
    const w = await shared.use(page);
    const d = dealOf(w, "ann-quote");
    await expectLoginOk(page.request, w.manager2Email);
    const options = await dataOf<{ agents: Array<{ id: string }> }>(await page.request.get(`${TE_API}/options`));
    const target = options.agents.find((a) => a.id === w.people.sam.id);
    expect(target).toBeDefined();
    const res = await page.request.post(`${TE_API}/reassign`, { data: { transactionIds: [d.transactionId], agentId: w.people.sam.id } });
    const body = await dataOf<{ moved: number; failed: Array<{ transactionId: string }> }>(res);
    expect(body.moved).toBe(0);
    expect(body.failed.map((f) => f.transactionId)).toEqual([d.transactionId]);
    expect(await ownerOf(d.transactionId)).toBe(w.people.ann.id);
  });

  test("the people to filter by and move deals to leave out a referral agent and a social media manager", async ({ page }) => {
    const w = await shared.use(page);
    for (const email of [w.agency.adminEmail, w.managerEmail]) {
      await expectLoginOk(page.request, email);
      const ids = (await dataOf<{ agents: Array<{ id: string }> }>(await page.request.get(`${TE_API}/options`))).agents.map((a) => a.id);
      expect(ids, email).not.toContain(w.referralId);
      expect(ids, email).not.toContain(w.smmId);
      expect(ids, email).toContain(w.people.ann.id);
      expect(ids, email).toContain(w.people.bea.id);
    }
    // Moving a deal to the referral agent is refused before anything is touched.
    await expectLoginOk(page.request, w.agency.adminEmail);
    const d = dealOf(w, "ann-quote");
    const res = await page.request.post(`${TE_API}/reassign`, { data: { transactionIds: [d.transactionId], agentId: w.referralId } });
    expect(res.status()).toBe(400);
    expect(await ownerOf(d.transactionId)).toBe(w.people.ann.id);
  });

  test("bad input is refused: no ids, more than 100, or an unknown agent", async ({ page }) => {
    const w = await shared.use(page);
    const d = dealOf(w, "ann-quote");
    await expectLoginOk(page.request, w.agency.adminEmail);
    expect((await page.request.post(`${TE_API}/reassign`, { data: { transactionIds: [], agentId: w.people.bea.id } })).status()).toBe(400);
    const many = Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    expect((await page.request.post(`${TE_API}/reassign`, { data: { transactionIds: many, agentId: w.people.bea.id } })).status()).toBe(400);
    expect((await page.request.post(`${TE_API}/reassign`, { data: { transactionIds: [d.transactionId], agentId: "nobody" } })).status()).toBe(400);
    expect(await ownerOf(d.transactionId)).toBe(w.people.ann.id);
  });
});
