/**
 * General posts: social posts with no quote. WRITTEN, NOT YET RUN (the test database was not available).
 *
 * Real server and database. OnlySocials and storage are never reached:
 *   - the account list and channel are answered with page.route();
 *   - the presign call is answered with a fake storage URL, and the PUT to it is answered too, so no S3 is hit
 *     (the proxy url served back is a static file of the app);
 *   - the schedule / unschedule calls are answered by the test, which also moves the row in the database so the
 *     board and calendar read it as scheduled (the real server would call OnlySocials).
 * The draft PATCH is sent without account ids, as in draft-photos.spec.ts, because the real server checks them
 * against the live OnlySocials list.
 */
import { and, eq, isNull } from "drizzle-orm";
import type { Page, Route } from "@playwright/test";
import { db } from "../../server/v2/config/database";
import { travel_deal } from "../../shared/schema";
import { signIn } from "../helpers/deals";
import { expect, expectToast, test } from "../helpers/fixtures";
import { daysFromToday } from "../helpers/pipeline";
import { TINY_PNG } from "../helpers/portal-paperwork";
import { seedPortalQuoteWorld } from "../helpers/portal-quotes";
import { startSignedIn } from "../helpers/portal";
import { dbDeal, makeSecondBranch, seedDealsAgency, seedMember, seedSocialPost, type DealsAgency } from "../helpers/seed";

const FB_PAGE = 81085;
const STORAGE_HOST = "https://e2e-storage.test";
const PROXY_PHOTO = "/images/default-hotel.jpg?general=1";

const json = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });

interface Fakes {
  puts: { url: string; contentType: string }[];
}

async function fakeExternalCalls(page: Page): Promise<Fakes> {
  const fakes: Fakes = { puts: [] };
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
  await page.route("**/api/v2/social-posts/*/media", (route) => json(route, { success: true, data: { media: [], postContent: "" } }));
  await page.route("**/api/v2/image-upscale/jobs?**", (route) => json(route, { success: true, data: [] }));

  // Storage: presign answered with a fake target, the PUT answered with 200 (and a CORS preflight answer).
  await page.route("**/api/v2/social-posts/general/uploads/presign", async (route) => {
    const { files } = route.request().postDataJSON() as { files: { filename: string }[] };
    return json(route, {
      success: true,
      data: files.map((f, i) => ({ uploadUrl: `${STORAGE_HOST}/put/${i}/${f.filename}`, key: `social-media/e2e/${i}-${f.filename}`, proxyUrl: PROXY_PHOTO })),
    });
  });
  await page.route(`${STORAGE_HOST}/**`, async (route) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-methods": "PUT,OPTIONS", "access-control-allow-headers": "*" };
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    fakes.puts.push({ url: request.url(), contentType: request.headers()["content-type"] ?? "" });
    return route.fulfill({ status: 200, headers: cors, body: "" });
  });

  // The real draft PATCH checks any ticked account ids against the live OnlySocials list.
  await page.route("**/api/v2/social-posts/*", async (route) => {
    const request = route.request();
    if (request.method() !== "PATCH") return route.fallback();
    const { accountIds: _accountIds, ...rest } = request.postDataJSON() as Record<string, unknown>;
    return route.continue({ postData: JSON.stringify(rest), headers: { ...request.headers(), "content-type": "application/json" } });
  });

  // Schedule / unschedule: answered here, and the row is moved in the database so the screens read the new state.
  await page.route("**/api/v2/social-posts/*/schedule", async (route) => {
    const request = route.request();
    const id = request.url().split("/social-posts/")[1].split("/")[0];
    if (request.method() === "POST" || request.method() === "PUT") {
      const body = request.postDataBuffer()?.toString("latin1") ?? "";
      const when = /name="postSchedule"\r\n\r\n([^\r]+)/.exec(body)?.[1] ?? new Date(Date.now() + 86_400_000).toISOString();
      const [row] = await db.update(travel_deal).set({ onlySocialsId: "os-fake-general", postSchedule: new Date(when) }).where(eq(travel_deal.id, id)).returning();
      return json(route, { success: true, message: "Post scheduled successfully", data: { ...row, failedImageUrls: [], autoUpscale: { upscaled: [], skipped: [] } } });
    }
    if (request.method() === "DELETE") {
      const [row] = await db.update(travel_deal).set({ onlySocialsId: null, postSchedule: null }).where(eq(travel_deal.id, id)).returning();
      return json(route, { success: true, message: "Scheduled post deleted successfully", data: row });
    }
    return route.fallback();
  });
  return fakes;
}

async function world(page: Page): Promise<DealsAgency> {
  const agency = await seedDealsAgency();
  await signIn(page, agency.adminEmail);
  return agency;
}

async function generalRows(orgId: string) {
  return db.select().from(travel_deal).where(and(eq(travel_deal.org_id, orgId), isNull(travel_deal.quote_id)));
}

async function openCreateGeneral(page: Page): Promise<void> {
  await page.goto("/social-posts");
  await page.getByTestId("button-create-social-post").click();
  await page.getByTestId("option-general-post").click();
  await expect(page.getByTestId("dialog-social-post-preview")).toBeVisible();
}

const postedTiles = (page: Page) => page.getByTestId("list-post-images").locator('li[data-testid^="post-image-"]');
const card = (page: Page, id: string) => page.getByTestId(`card-general-post-${id}`);

/** Creates a general post through the API as the signed-in user and returns its id. */
async function apiCreate(page: Page, body: { title?: string; post?: string }): Promise<string> {
  const res = await page.request.post("/api/v2/social-posts", { data: body });
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as { data: { id: string } }).data.id;
}

async function listIds(page: Page): Promise<string[]> {
  const res = await page.request.get("/api/v2/social-posts/general?limit=100");
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { data: { items: { id: string }[] } }).data.items.map((i) => i.id);
}

test.describe("general posts", () => {
  test("create, save draft, reopen, schedule, see it on the calendar, unschedule, delete", async ({ page }) => {
    const agency = await world(page);
    const fakes = await fakeExternalCalls(page);
    await openCreateGeneral(page);

    // A general post: its label, no Luna, no quote link or price badge, no "not kept" warning for photos.
    await expect(page.getByTestId("badge-general-post")).toHaveText("General post");
    await expect(page.getByTestId("button-write-with-luna")).toHaveCount(0);
    await expect(page.locator("#fb-view-link")).toHaveCount(0);

    await page.getByTestId("input-internal-name").fill("Spring offers reminder");
    await page.getByTestId("editor-post-content").click();
    await page.keyboard.type("Spring offers are live. Ask us today.");
    await page.locator('input[type="file"]').setInputFiles({ name: "spring.png", mimeType: "image/png", buffer: TINY_PNG });
    await expect(postedTiles(page)).toHaveCount(1);
    expect(fakes.puts.map((p) => p.contentType)).toEqual(["image/png"]);

    // Nothing has been created yet.
    expect(await generalRows(agency.orgId)).toHaveLength(0);

    await page.getByTestId("button-save-draft").click();
    await expectToast(page, "Draft saved");
    await expect(page.getByTestId("dialog-social-post-preview")).toBeHidden();

    const [row] = await generalRows(agency.orgId);
    expect(row.title).toBe("Spring offers reminder");
    expect(row.post).toContain("Spring offers are live");
    expect(row.quote_id).toBeNull();
    expect(row.post_images).toEqual([{ url: PROXY_PHOTO, selected: true }]);

    // On the board, among the other posts, with the label and the name.
    await expect(card(page, row.id)).toBeVisible();
    await expect(page.getByTestId(`badge-general-post-${row.id}`)).toHaveText("General post");
    await expect(page.getByTestId(`text-title-${row.id}`)).toHaveText("Spring offers reminder");
    await expect(card(page, row.id)).toContainText("Draft");
    await expect(card(page, row.id).getByRole("link", { name: /view quote/i })).toHaveCount(0);
    await expect(page.getByTestId(`checkbox-portal-${row.id}`)).toHaveCount(0);

    // Reopen: text, name and photo are kept.
    await page.getByTestId(`button-edit-post-${row.id}`).click();
    await expect(page.getByTestId("input-internal-name")).toHaveValue("Spring offers reminder");
    await expect(page.getByTestId("editor-post-content")).toContainText("Spring offers are live");
    await expect(postedTiles(page)).toHaveCount(1);

    // Schedule (OnlySocials faked): the card turns Scheduled.
    await page.getByTestId("input-schedule-date").fill(daysFromToday(1));
    await page.getByTestId("input-schedule-time").fill("09:00");
    await page.getByTestId("button-save-and-schedule").click();
    await expectToast(page, /scheduled/i);
    await expect(page.getByTestId("dialog-social-post-preview")).toBeHidden();
    await expect(card(page, row.id)).toContainText("Scheduled");
    expect((await dbDeal(row.id)).onlySocialsId).not.toBeNull();

    // A scheduled general post has no Delete in its menu.
    await page.getByTestId(`button-card-menu-${row.id}`).click();
    await expect(page.getByRole("menuitem", { name: "Delete" })).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Calendar: labelled chip on its day (the day may fall in next month); clicking opens the editor.
    await page.goto("/social-posts/calendar");
    const chip = page.getByTestId(`calendar-general-chip-${row.id}`);
    // Give the calendar time to load before deciding the day is in next month (an instant check clicked Next too early).
    if (!(await chip.waitFor({ state: "visible", timeout: 8_000 }).then(() => true, () => false))) await page.getByRole("button", { name: "Next" }).click();
    await expect(chip).toBeVisible();
    await expect(chip).toContainText("General post");
    await chip.click();
    await expect(page.getByTestId("dialog-social-post-preview")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("dialog-social-post-preview")).toBeHidden();

    // Unschedule from the board menu: back to a draft.
    await page.goto("/social-posts");
    await page.getByTestId(`button-card-menu-${row.id}`).click();
    await page.getByRole("menuitem", { name: "Move back to drafts" }).click();
    await page.getByRole("button", { name: "Move to drafts" }).click();
    await expect(card(page, row.id)).toContainText("Draft");
    expect((await dbDeal(row.id)).onlySocialsId).toBeNull();

    // Delete the draft (confirm).
    await page.getByTestId(`button-card-menu-${row.id}`).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(card(page, row.id)).toHaveCount(0);
    expect(await generalRows(agency.orgId)).toHaveLength(0);
  });

  test("an abandoned editor leaves nothing behind", async ({ page }) => {
    const agency = await world(page);
    await fakeExternalCalls(page);
    await openCreateGeneral(page);
    await page.getByTestId("editor-post-content").click();
    await page.keyboard.type("Never saved");
    await page.keyboard.press("Escape");
    await page.getByRole("alertdialog").getByRole("button", { name: "Discard" }).click();
    await expect(page.getByTestId("dialog-social-post-preview")).toBeHidden();
    expect(await generalRows(agency.orgId)).toHaveLength(0);
    await expect(page.locator('[data-testid^="card-general-post-"]')).toHaveCount(0);
  });

  test("a card with no name shows the first line of the text, and with nothing at all shows General post", async ({ page }) => {
    const agency = await world(page);
    await fakeExternalCalls(page);
    const withText = await apiCreate(page, { post: "Half term breaks<br>from the shop" });
    const blank = await apiCreate(page, {});
    await page.goto("/social-posts");
    await expect(page.getByTestId(`text-title-${withText}`)).toHaveText("Half term breaks");
    await expect(page.getByTestId(`text-title-${blank}`)).toHaveText("General post");
    expect(await generalRows(agency.orgId)).toHaveLength(2);
  });

  test("scheduling an empty general post is refused with the clear message", async ({ page }) => {
    await world(page);
    await fakeExternalCalls(page);
    await openCreateGeneral(page);
    await page.getByTestId("input-schedule-date").fill(daysFromToday(2));
    await page.getByTestId("input-schedule-time").fill("09:00");
    await page.getByTestId("button-save-and-schedule").click();
    await expectToast(page, "Add some text or a photo before scheduling this post");
  });

  test("the status chips count general posts and the not-generated chip shows none", async ({ page }) => {
    await world(page);
    await fakeExternalCalls(page);
    const id = await apiCreate(page, { title: "Counted draft" });
    await page.goto("/social-posts");
    await expect(card(page, id)).toBeVisible();
    await expect(page.getByTestId("chip-status-draft")).toContainText(/Drafts [1-9]/);
    await page.getByTestId("chip-status-draft").click();
    await expect(card(page, id)).toBeVisible();
    await page.getByTestId("chip-status-scheduled").click();
    await expect(card(page, id)).toHaveCount(0);
    await page.getByTestId("chip-status-not_generated").click();
    await expect(card(page, id)).toHaveCount(0);
  });

  test("another agency never sees the post, and cannot change or delete it", async ({ page }) => {
    const a = await world(page);
    const id = await apiCreate(page, { title: "Agency A only" });
    expect(await listIds(page)).toContain(id);

    const b = await seedDealsAgency();
    await signIn(page, b.adminEmail);
    expect(await listIds(page)).not.toContain(id);
    expect((await page.request.patch(`/api/v2/social-posts/${id}`, { data: { post: "hijack" } })).status()).toBe(404);
    expect((await page.request.delete(`/api/v2/social-posts/${id}`)).status()).toBe(404);
    await page.goto("/social-posts");
    await expect(page.getByText("Agency A only")).toHaveCount(0);
    expect((await dbDeal(id)).org_id).toBe(a.orgId);
  });

  test("an agent from another shop does not see it, the org admin and a same-shop agent do", async ({ page }) => {
    const agency = await world(page);
    const id = await apiCreate(page, { title: "Shop one post" });

    const second = await makeSecondBranch(agency.orgId);
    const otherShopAgent = await seedMember({ orgId: agency.orgId, branchId: second.id, orgRole: "agent" });
    await signIn(page, otherShopAgent.email);
    expect(await listIds(page)).not.toContain(id);
    expect((await page.request.delete(`/api/v2/social-posts/${id}`)).status()).toBe(404);

    await signIn(page, agency.agentEmail);
    expect(await listIds(page)).toContain(id);

    await signIn(page, agency.adminEmail);
    expect(await listIds(page)).toContain(id);
  });

  test("deleting is refused for a post that is on OnlySocials and for a quote post", async ({ page }) => {
    const agency = await world(page);
    const id = await apiCreate(page, { title: "On OnlySocials" });
    await db.update(travel_deal).set({ onlySocialsId: "os-x", postSchedule: new Date(Date.now() + 86_400_000) }).where(eq(travel_deal.id, id));
    const refused = await page.request.delete(`/api/v2/social-posts/${id}`);
    expect(refused.status()).toBe(400);
    expect(await refused.text()).toMatch(/unschedule/i);

    const quotePost = await seedSocialPost({ userId: agency.adminId, orgId: agency.orgId, branchId: agency.branchId, title: "Quote backed" });
    expect((await page.request.delete(`/api/v2/social-posts/${quotePost.dealId}`)).status()).toBe(400);
    expect((await dbDeal(quotePost.dealId)).id).toBe(quotePost.dealId);
  });

  test("the customer portal deals list does not show a general post", async ({ page }) => {
    const q = await seedPortalQuoteWorld(page);
    const secret = "Portal must not show this general post";
    await apiCreate(page, { title: secret, post: secret });
    await startSignedIn(page, q.portal);
    await page.goto("/portal/deals");
    await expect(page.getByTestId("portal-deals")).toBeVisible();
    await page.getByTestId("chip-matching-interests").click();
    expect(await page.getByTestId("portal-deals").innerText()).not.toContain(secret);
  });

  test("smoke: a quote post still opens its editor with Luna and a View quote link", async ({ page }) => {
    const agency = await world(page);
    await fakeExternalCalls(page);
    const post = await seedSocialPost({ userId: agency.adminId, orgId: agency.orgId, branchId: agency.branchId, title: "Quote smoke", withImage: true });
    await page.goto("/social-posts");
    await expect(page.getByTestId(`card-social-post-${post.quoteId}`)).toBeVisible();
    await expect(page.getByTestId(`button-view-quote-${post.quoteId}`)).toBeVisible();
    await page.getByTestId(`button-edit-post-${post.quoteId}`).click();
    await expect(page.getByTestId("dialog-social-post-preview")).toBeVisible();
    await expect(page.getByTestId("badge-general-post")).toHaveCount(0);
    await expect(page.getByTestId("button-write-with-luna")).toBeVisible();
  });
});
