import type { Locator, Page } from "@playwright/test";
import { dataOf, apiCreateClient, signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { INBOX_CONVERSATION_ID, PACKAGE_INTENT, stubInbox } from "../helpers/inbox";
import { boardWorld, card, enquiryDeal, openBoard } from "../helpers/pipeline";
import { seedDealsAgency } from "../helpers/seed";

/**
 * Long unbroken text (a URL, a 300 character "word") must wrap inside its box. WRITTEN, NOT YET RUN.
 * Checks the pipeline deal drawer's Notes section and an inbox message bubble: the container does not scroll sideways
 * (scrollWidth <= clientWidth) and the text element's right edge stays inside the container's right edge.
 * The inbox is answered in the browser (stubInbox) so nothing real is sent.
 */

const LONG_URL = `https://example.com/${"long-path-segment-".repeat(22)}end?utm=${"x".repeat(20)}`;
const LONG_WORD = "A".repeat(300);

/** The element does not scroll sideways, and `text` ends inside `container` (1px of rounding allowed). */
async function expectWrapped(container: Locator, text: Locator, what: string): Promise<void> {
  await expect(text, `${what}: text is on screen`).toBeVisible();
  const fits = await container.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  expect(fits, `${what}: container does not scroll sideways`).toBe(true);
  const [c, t] = await Promise.all([container.boundingBox(), text.boundingBox()]);
  expect(c, `${what}: container has a box`).not.toBeNull();
  expect(t, `${what}: text has a box`).not.toBeNull();
  expect((t?.x ?? 0) + (t?.width ?? 0), `${what}: text right edge inside the container`).toBeLessThanOrEqual((c?.x ?? 0) + (c?.width ?? 0) + 1);
}

async function addNote(page: Page, transactionId: string, agentId: string, text: string): Promise<void> {
  await dataOf(await page.request.post("/api/v2/notes", { data: { transaction_id: transactionId, content: `<p>${text}</p>`, agent_id: agentId } }), 201);
}

test.describe("long text wraps instead of overflowing", () => {
  test("pipeline deal drawer: a note with a long URL and a long unbroken word stays inside the Notes section", async ({ page }) => {
    const w = await boardWorld(page);
    const deal = await enquiryDeal(page.request, w);
    await addNote(page, deal.transactionId, w.userId, LONG_URL);
    await addNote(page, deal.transactionId, w.userId, LONG_WORD);
    await openBoard(page);
    await card(page, deal.transactionId).click();
    const drawer = page.getByTestId("transaction-detail-panel");
    await expect(drawer).toBeVisible();

    const notes = drawer.getByTestId("drawer-notes-list");
    await expect(notes).toBeVisible();
    for (const [name, text] of [["long URL", LONG_URL], ["long word", LONG_WORD]] as const) {
      await expectWrapped(notes, notes.locator("p", { hasText: text }), `drawer note with a ${name}`);
    }
    await expectWrapped(drawer, notes, "drawer");
  });

  test("inbox: a very long message with no spaces wraps inside its bubble and the thread pane", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    await stubInbox(page, { client, intent: PACKAGE_INTENT, chatText: `${LONG_WORD} ${LONG_URL}` });
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto("/conversations");
    await page.getByTestId(`conversation-row-${INBOX_CONVERSATION_ID}`).click();

    const thread = page.getByTestId("conversation-thread");
    await expect(thread).toBeVisible();
    const text = thread.locator("p", { hasText: LONG_WORD });
    const bubble = text.locator("xpath=..");
    await expectWrapped(bubble, text, "inbox message bubble");
    await expectWrapped(thread, bubble, "inbox thread pane");
  });
});
