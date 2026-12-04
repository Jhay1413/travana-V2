/**
 * The editor's photos: five ticked by default, and a draft remembers them.
 *
 * Real server and database; OnlySocials and the image formatter are never reached, so the account list and the
 * background-formatting endpoints are answered with page.route(). The gallery is seeded with distinct urls
 * (`?i=N` on one static file) so tile order can be read from each tile's src.
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Page, Route } from "@playwright/test";
import { db } from "../../server/v2/config/database";
import { quoteImages } from "../../shared/schema";
import { signIn } from "../helpers/deals";
import { expect, expectToast, test } from "../helpers/fixtures";
import { dbDeal, seedDealsAgency, seedSocialPost } from "../helpers/seed";

const FB_PAGE = 81085;
const BASE = "/images/default-hotel.jpg";
const photo = (i: number) => `${BASE}?i=${i}`;

const json = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });

async function fakeExternalCalls(page: Page): Promise<void> {
  await page.route("**/api/v2/social-settings/accounts**", (route) =>
    json(route, {
      success: true,
      data: { configured: true, accounts: [{ id: FB_PAGE, name: "E2E Travel Page", username: null, image: null, platform: "facebook", authorized: true, selectable: true }] },
    }),
  );
  await page.route("**/api/v2/social-settings/channel", (route) =>
    json(route, {
      success: true,
      data: { provider: "onlysocials", accountId: FB_PAGE, workspaceConfigured: true, apiKeyConfigured: true, label: "Facebook Page via OnlySocials" },
    }),
  );
  // Background formatting would call the paid upscaler: answer it with "nothing to do".
  await page.route("**/api/v2/image-upscale/jobs/preformat", (route) =>
    json(route, { success: true, data: { queued: [], alreadyDone: [], alreadyActive: [], ignored: [], capReached: [] } }),
  );
  // The real draft PATCH checks any ticked account ids against the live OnlySocials list, which the suite cannot reach.
  // Send the same save without the account ids so the real server still stores the photo list.
  await page.route("**/api/v2/social-posts/*", async (route) => {
    const request = route.request();
    if (request.method() !== "PATCH") return route.fallback();
    const { accountIds: _accountIds, ...rest } = request.postDataJSON() as Record<string, unknown>;
    return route.continue({ postData: JSON.stringify(rest), headers: { ...request.headers(), "content-type": "application/json" } });
  });
  await page.route("**/api/v2/image-upscale/jobs?**", (route) => json(route, { success: true, data: [] }));
}

async function draftWithGallery(page: Page, title: string, count: number) {
  const agency = await seedDealsAgency();
  await signIn(page, agency.adminEmail);
  const post = await seedSocialPost({ userId: agency.adminId, orgId: agency.orgId, branchId: agency.branchId, title });
  await db.insert(quoteImages).values(
    Array.from({ length: count }, (_, i) => ({ id: randomUUID(), quoteId: post.quoteId, url: photo(i), isPrimary: i === 0, position: i })),
  );
  await fakeExternalCalls(page);
  return post;
}

async function openEditor(page: Page, quoteId: string): Promise<void> {
  await page.goto("/social-posts");
  await page.getByTestId(`button-edit-post-${quoteId}`).click();
  await expect(page.getByTestId("dialog-social-post-preview")).toBeVisible();
  await expect(page.getByTestId("section-post-order")).toBeVisible();
}

/** Gallery indexes of the posted tiles, in post order (read from each tile's `?i=N`). */
async function postedOrder(page: Page): Promise<number[]> {
  const tiles = page.getByTestId("list-post-images").locator('li[data-testid^="post-image-"] img');
  const srcs = await tiles.evaluateAll((els) => els.map((el) => el.getAttribute("src") ?? ""));
  return srcs.map((src) => Number(new URL(src, "http://x").searchParams.get("i")));
}

test.describe("photos in the post editor", () => {
  test("a new post starts with 5 photos in the post and the rest faded, click to add", async ({ page }) => {
    const post = await draftWithGallery(page, "Five by default", 7);
    await openEditor(page, post.quoteId);

    await expect.poll(() => postedOrder(page)).toEqual([0, 1, 2, 3, 4]);
    await expect(page.getByTestId("unselected-image-0")).toBeVisible();
    await expect(page.getByTestId("unselected-image-1")).toBeVisible();
    await expect(page.getByTestId("unselected-image-2")).toHaveCount(0);
    await expect(page.getByTestId("section-post-order")).toContainText("Faded images are not in the post");

    // 5 is a default, not a limit: adding a faded photo puts it last in the post.
    await page.getByTestId("button-add-url-image-0").click();
    await expect.poll(() => postedOrder(page)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  test("Save draft remembers the order and what was removed; reopening shows the same", async ({ page }) => {
    const post = await draftWithGallery(page, "Draft remembers photos", 7);
    await openEditor(page, post.quoteId);
    await expect.poll(() => postedOrder(page)).toEqual([0, 1, 2, 3, 4]);
    await expect(page.getByTestId("button-save-draft")).toHaveText("Save draft");

    // Drop photo 2 (gallery index 1), then move the third tile (gallery index 3) one step earlier.
    await page.getByRole("button", { name: "Remove image 2 from the post" }).click({ force: true });
    await expect.poll(() => postedOrder(page)).toEqual([0, 2, 3, 4]);
    await page.getByRole("button", { name: "Move image 3 earlier" }).click({ force: true });
    await expect.poll(() => postedOrder(page)).toEqual([0, 3, 2, 4]);

    await page.getByTestId("button-save-draft").click();
    await expectToast(page, "Draft saved");
    await expect(page.getByTestId("dialog-social-post-preview")).toBeHidden();

    // Ticked photos first in post order, then the faded ones; no status was stored.
    const saved = (await dbDeal(post.dealId)).post_images;
    expect(saved).toEqual([
      { url: photo(0), selected: true },
      { url: photo(3), selected: true },
      { url: photo(2), selected: true },
      { url: photo(4), selected: true },
      { url: photo(1), selected: false },
      { url: photo(5), selected: false },
      { url: photo(6), selected: false },
    ]);

    await openEditor(page, post.quoteId);
    await expect.poll(() => postedOrder(page)).toEqual([0, 3, 2, 4]);
    await expect(page.getByTestId("unselected-image-0")).toBeVisible();
    await expect(page.getByTestId("unselected-image-2")).toBeVisible();
    await expect(page.getByTestId("unselected-image-3")).toHaveCount(0);
  });

  test("swapping the cover in the editor and saving changes the quote's cover and the card thumbnail", async ({ page }) => {
    const post = await draftWithGallery(page, "Cover swap", 4);
    await page.goto("/social-posts");
    const thumbnail = page.getByTestId(`card-social-post-${post.quoteId}`).locator("img").first();
    await expect(thumbnail).toHaveAttribute("src", photo(0));

    await page.getByTestId(`button-edit-post-${post.quoteId}`).click();
    await expect(page.getByTestId("section-post-order")).toBeVisible();
    await expect.poll(() => postedOrder(page)).toEqual([0, 1, 2, 3]);

    // Move the second photo to the front: it is now the post's cover.
    await page.getByRole("button", { name: "Move image 2 earlier" }).click({ force: true });
    await expect.poll(() => postedOrder(page)).toEqual([1, 0, 2, 3]);
    await page.getByTestId("button-save-draft").click();
    await expectToast(page, "Draft saved");
    await expect(page.getByTestId("dialog-social-post-preview")).toBeHidden();

    // The card re-reads the quote: its thumbnail is the new cover without a reload.
    await expect(thumbnail).toHaveAttribute("src", photo(1));

    // The quote itself changed: new cover first and the only primary, the rest keep their order.
    const rows = await db.select().from(quoteImages).where(eq(quoteImages.quoteId, post.quoteId));
    const inOrder = rows.sort((a, b) => a.position - b.position);
    expect(inOrder.map((r) => r.url)).toEqual([photo(1), photo(0), photo(2), photo(3)]);
    expect(inOrder.map((r) => r.isPrimary)).toEqual([true, false, false, false]);
  });

  test("a text-only save after the quote's cover was changed elsewhere does not revert that cover", async ({ page }) => {
    const post = await draftWithGallery(page, "Cover kept", 4);
    await openEditor(page, post.quoteId);
    await expect.poll(() => postedOrder(page)).toEqual([0, 1, 2, 3]);

    // Someone makes photo 3 the quote's cover on the quote page while this editor is open.
    const rows = await db.select().from(quoteImages).where(eq(quoteImages.quoteId, post.quoteId));
    for (const row of rows) {
      const index = Number(new URL(row.url ?? "", "http://x").searchParams.get("i"));
      await db.update(quoteImages).set({ isPrimary: index === 3, position: index === 3 ? 0 : index + 1 }).where(eq(quoteImages.id, row.id));
    }

    // The editor's photos are untouched: only the text changes, then Save draft.
    await page.getByTestId("editor-post-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" TEXT-ONLY-CHANGE");
    await page.getByTestId("button-save-draft").click();
    await expectToast(page, "Draft saved");
    await expect(page.getByTestId("dialog-social-post-preview")).toBeHidden();

    const after = await db.select().from(quoteImages).where(eq(quoteImages.quoteId, post.quoteId));
    const cover = after.filter((r) => r.isPrimary === true);
    expect(cover.map((r) => r.url)).toEqual([photo(3)]);
  });

  test("a photo added to the quote after the draft was saved shows up faded, not in the post", async ({ page }) => {
    const post = await draftWithGallery(page, "Gallery grows", 3);
    await openEditor(page, post.quoteId);
    await page.getByTestId("button-save-draft").click();
    await expectToast(page, "Draft saved");

    await db.insert(quoteImages).values({ id: randomUUID(), quoteId: post.quoteId, url: photo(9), isPrimary: false, position: 9 });
    await openEditor(page, post.quoteId);
    await expect.poll(() => postedOrder(page)).toEqual([0, 1, 2]);
    await expect(page.getByTestId("unselected-image-0")).toBeVisible();
  });
});
