/**
 * The Social Posts board in the Community Posts design: hero and view switch, holiday type tiles, the Status and
 * Destination groups, filter pills, Clear all, what a quote card and a general card show, Show more, and a phone-width screen.
 *
 * Real server and database. The only fake is the "is OnlySocials connected" answer the cards read.
 */
import { eq } from "drizzle-orm";
import type { Page } from "@playwright/test";
import { db } from "../../server/v2/config/database";
import { quote } from "../../shared/schema";
import { signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { givePrimaryAccommodation, seedDealsAgency, seedSocialPost, type DealsAgency } from "../helpers/seed";
import { expectFitsViewport } from "../helpers/ui";

async function world(page: Page): Promise<DealsAgency> {
  const agency = await seedDealsAgency();
  await signIn(page, agency.adminEmail);
  await page.route("**/api/v2/social-settings/channel", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: { provider: "onlysocials", accountId: 1, workspaceConfigured: true, apiKeyConfigured: true, label: "Facebook Page" } }),
    }),
  );
  return agency;
}

/** A priced quote post with an operator: a draft, or scheduled when a time is given. */
async function quotePost(agency: DealsAgency, title: string, scheduledAt?: Date) {
  const post = await seedSocialPost({ userId: agency.adminId, orgId: agency.orgId, branchId: agency.branchId, title, scheduledAt });
  await db
    .update(quote)
    .set({ price_per_person: "499.00", num_of_nights: 7, main_tour_operator_id: agency.ref.operator })
    .where(eq(quote.id, post.quoteId));
  return post;
}

/** A general post made through the API as the signed-in user; returns its id. */
async function generalPost(page: Page, title: string): Promise<string> {
  const res = await page.request.post("/api/v2/social-posts", { data: { title, post: title } });
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as { data: { id: string } }).data.id;
}

const quoteCard = (page: Page, id: string) => page.getByTestId(`card-social-post-${id}`);
const generalCard = (page: Page, id: string) => page.getByTestId(`card-general-post-${id}`);

test.describe("social posts board design", () => {
  test("the hero shows the title and counts, and switches between Grid and Calendar", async ({ page }) => {
    const agency = await world(page);
    await quotePost(agency, "Hero draft");
    await page.goto("/social-posts");
    await expect(page.getByTestId("text-social-title")).toHaveText("Social posts");
    await expect(page.getByTestId("text-social-counts")).toHaveText("1 post · 0 scheduled · 1 draft · 0 posted");
    await expect(page.getByTestId("toggle-view-grid")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("link-social-settings")).toBeVisible();
    await expect(page.getByTestId("button-create-social-post")).toBeVisible();

    await page.getByTestId("toggle-view-calendar").click();
    await expect(page).toHaveURL(/\/social-posts\/calendar$/);
    await expect(page.getByTestId("toggle-view-calendar")).toHaveAttribute("aria-selected", "true");
    await page.getByTestId("toggle-view-grid").click();
    await expect(page).toHaveURL(/\/social-posts$/);
  });

  test("status options filter, a pill removes a filter, and Clear all removes the rest", async ({ page }) => {
    const agency = await world(page);
    const draft = await quotePost(agency, "Tile draft");
    const scheduled = await quotePost(agency, "Tile scheduled", new Date(Date.now() + 3 * 86_400_000));
    await page.goto("/social-posts");
    await expect(page.getByTestId("text-result-count")).toHaveText("2 posts");

    await page.getByTestId("chip-status-scheduled").click();
    await expect(page.getByTestId("chip-status-scheduled")).toHaveAttribute("aria-pressed", "true");
    await expect(quoteCard(page, scheduled.quoteId)).toBeVisible();
    await expect(quoteCard(page, draft.quoteId)).toHaveCount(0);
    await expect(page).toHaveURL(/status=scheduled/);
    // Pressing the active status goes back to All posts.
    await page.getByTestId("chip-status-scheduled").click();
    await expect(quoteCard(page, draft.quoteId)).toBeVisible();

    await page.getByTestId("input-search-social-posts").fill("Tile draft");
    await expect(page.getByTestId("pill-q-Tile draft")).toBeVisible();
    await expect(quoteCard(page, scheduled.quoteId)).toHaveCount(0);
    await page.getByTestId("pill-q-Tile draft").click();
    await expect(page.getByTestId("input-search-social-posts")).toHaveValue("");
    await expect(quoteCard(page, scheduled.quoteId)).toBeVisible();

    await page.getByTestId("option-when-today").click();
    await page.getByTestId("option-show-portal").click();
    await expect(page.getByTestId("pill-when-today")).toBeVisible();
    await expect(page.getByTestId("empty-social-posts")).toContainText("No posts match these filters");
    await page.getByTestId("button-clear-filters").click();
    await expect(page.getByTestId("pill-when-today")).toHaveCount(0);
    await expect(page.getByTestId("option-show-portal")).toHaveAttribute("aria-pressed", "false");
    await expect(quoteCard(page, draft.quoteId)).toBeVisible();
    await expect(page).toHaveURL(/\/social-posts$/);
  });

  test("a type tile and a destination filter, survive a reload, and are removed by their pills", async ({ page }) => {
    const agency = await world(page);
    const spain = await quotePost(agency, "In Majorca");
    await givePrimaryAccommodation(spain.quoteId, agency.ref.accommodation);
    const elsewhere = await quotePost(agency, "Nowhere in particular");
    const generalId = await generalPost(page, "A general note");
    await page.goto("/social-posts");
    await expect(page.getByTestId("tile-region-all")).toContainText("3 posts");
    await expect(page.getByTestId("tile-region-med")).toContainText("1 post");

    await page.getByTestId("tile-region-med").click();
    await expect(page.getByTestId("tile-region-med")).toHaveAttribute("aria-pressed", "true");
    await expect(quoteCard(page, spain.quoteId)).toBeVisible();
    await expect(quoteCard(page, elsewhere.quoteId)).toHaveCount(0);
    await expect(generalCard(page, generalId)).toHaveCount(0);
    await expect(page.getByTestId("text-result-count")).toHaveText("1 post");
    // All types still counts everything, the general post included.
    await expect(page.getByTestId("tile-region-all")).toContainText("3 posts");

    await page.getByTestId("filter-dest-Majorca").click();
    await expect(page.getByTestId("pill-dests-Majorca")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("pill-types-med")).toBeVisible();
    await expect(page.getByTestId("filter-dest-Majorca")).toHaveAttribute("aria-pressed", "true");
    await expect(quoteCard(page, spain.quoteId)).toBeVisible();
    await expect(quoteCard(page, elsewhere.quoteId)).toHaveCount(0);

    await page.getByTestId("pill-types-med").click();
    await expect(quoteCard(page, spain.quoteId)).toBeVisible();
    await expect(generalCard(page, generalId)).toHaveCount(0);
    await page.getByTestId("pill-dests-Majorca").click();
    await expect(quoteCard(page, elsewhere.quoteId)).toBeVisible();
    await expect(generalCard(page, generalId)).toBeVisible();
    await expect(page).toHaveURL(/\/social-posts$/);
  });

  test("the status counts follow the picked type", async ({ page }) => {
    const agency = await world(page);
    const spain = await quotePost(agency, "Majorca draft");
    await givePrimaryAccommodation(spain.quoteId, agency.ref.accommodation);
    await quotePost(agency, "Other draft");
    await quotePost(agency, "Other scheduled", new Date(Date.now() + 3 * 86_400_000));
    await page.goto("/social-posts");
    await expect(page.getByTestId("chip-status-all")).toHaveText(/All posts\s*3$/);
    await expect(page.getByTestId("chip-status-draft")).toHaveText(/Drafts\s*2$/);

    await page.getByTestId("tile-region-med").click();
    await expect(page.getByTestId("chip-status-all")).toHaveText(/All posts\s*1$/);
    await expect(page.getByTestId("chip-status-draft")).toHaveText(/Drafts\s*1$/);
    await expect(page.getByTestId("chip-status-scheduled")).toHaveText(/Scheduled\s*0$/);
    // The hero keeps describing the whole board.
    await expect(page.getByTestId("text-social-counts")).toHaveText("3 posts · 1 scheduled · 2 drafts · 0 posted");
  });

  test("a quote card and a general card show their parts", async ({ page }) => {
    const agency = await world(page);
    const post = await quotePost(agency, "Card parts");
    const generalId = await generalPost(page, "A general note");
    await page.goto("/social-posts");

    const card = quoteCard(page, post.quoteId);
    await expect(page.getByTestId(`badge-price-${post.quoteId}`)).toHaveText("£499");
    await expect(card).toContainText("per person");
    await expect(card).toContainText("7 nights");
    await expect(card).toContainText("Draft, not scheduled");
    await expect(card.getByRole("button", { name: "Schedule", exact: true })).toBeVisible();
    await expect(page.getByTestId(`button-view-quote-${post.quoteId}`)).toBeVisible();
    await expect(page.getByTestId(`button-edit-post-${post.quoteId}`)).toHaveText("Edit post");
    await expect(page.getByTestId(`button-card-menu-${post.quoteId}`)).toBeVisible();
    await expect(page.getByTestId(`checkbox-portal-${post.quoteId}`)).toBeVisible();
    await expect(page.getByTestId(`checkbox-featured-${post.quoteId}`)).toBeVisible();

    const general = generalCard(page, generalId);
    await expect(page.getByTestId(`badge-general-post-${generalId}`)).toHaveText("General post");
    await expect(page.getByTestId(`text-title-${generalId}`)).toHaveText("A general note");
    await expect(page.getByTestId(`text-poster-${generalId}`)).toBeVisible();
    await expect(page.getByTestId(`badge-price-${generalId}`)).toHaveCount(0);
    await expect(general.getByRole("link", { name: /view quote/i })).toHaveCount(0);
    await expect(page.getByTestId(`button-edit-post-${generalId}`)).toHaveText("Edit post");
  });

  test("Show more loads the next posts", async ({ page }) => {
    await world(page);
    for (let i = 1; i <= 13; i++) await generalPost(page, `Paged ${i}`);
    await page.goto("/social-posts");
    const cards = page.locator('[data-testid^="card-general-post-"]');
    await expect(cards).toHaveCount(12);
    await expect(page.getByTestId("text-shown-count")).toHaveText("Showing 12 of 13");
    await expect(page.getByTestId("button-show-more")).toHaveText("Show 1 more");
    await page.getByTestId("button-show-more").click();
    await expect(cards).toHaveCount(13);
    await expect(page.getByTestId("button-show-more")).toHaveCount(0);
  });

  test("a 390px screen has no sideways page scroll", async ({ page }) => {
    const agency = await world(page);
    const post = await quotePost(agency, "Phone width card with a rather long title that has to wrap onto more lines");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/social-posts");
    await expect(quoteCard(page, post.quoteId)).toBeVisible();
    await expectFitsViewport(page, 390, "Social posts");
  });
});
