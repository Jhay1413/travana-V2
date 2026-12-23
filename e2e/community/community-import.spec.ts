/**
 * Community Posts: Super Admin "Import JSON" (POST /api/v2/platform-admin/community-posts/import).
 *
 * Real server and database. Nothing reaches the outside:
 *  - every deal is sent with no photos (the server would download them);
 *  - every deal keeps country, destination and resort, so the catalogue mapper never asks the AI to fill a gap
 *    (and the test server has no OpenAI key anyway);
 *  - the hotel name and code are unique per test, so the shared feed never leaks between specs.
 * The file is chosen through the real file input (setInputFiles); the result dialog and the list are the real screens.
 */
import "../helpers/test-db-env";
import type { Page } from "@playwright/test";
import { AKOYA_DEAL } from "../../server/v2/modules/community-post-import/community-post-import.fixtures";
import { signIn } from "../helpers/deals";
import { apiAdd } from "../helpers/community";
import { expect, test } from "../helpers/fixtures";
import { queryRows, seedAgency, seedDealsAgency, seedPlatformAdmin, unique } from "../helpers/seed";

const IMPORT_URL = "/api/v2/platform-admin/community-posts/import";

interface DealJson {
  hotel: { name: string; hotel_code: string };
  price: Record<string, unknown>;
  images?: unknown;
  [key: string]: unknown;
}

/** The sample deal with the photos removed and a unique hotel name and code. */
function dealWith(tag: string): DealJson {
  const deal = JSON.parse(JSON.stringify(AKOYA_DEAL)) as DealJson;
  deal.hotel = { ...deal.hotel, name: `E2E Akoya ${tag}`, hotel_code: `E2E${tag.toUpperCase()}` };
  deal.images = { hotel_photos: [], room_photos: [], all_captured_links: [] };
  return deal;
}

const file = (name: string, content: unknown, mimeType = "application/json") => ({
  name,
  mimeType,
  buffer: Buffer.from(typeof content === "string" ? content : JSON.stringify(content)),
});

async function openAdminPage(page: Page): Promise<void> {
  await page.goto("/platform-admin/community-posts");
  await expect(page.getByTestId("page-admin-community-posts")).toBeVisible({ timeout: 90_000 });
}

async function postsFor(title: string) {
  return queryRows<{ id: string; source: string; status: string; form_values: Record<string, unknown> | null }>(
    `select id, source, status, form_values from community_posts where title = $1`,
    [title],
  );
}

test.describe("community import: Super Admin Import JSON", () => {
  test.describe.configure({ mode: "serial" });

  const tag = unique("imp");
  const deal = dealWith(tag);
  const title = deal.hotel.name;
  let postId = "";

  test("importing one valid deal file shows '1 created' and the post is then in the admin list", async ({ page }) => {
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    await openAdminPage(page);

    await page.getByTestId("input-admin-community-import-file").setInputFiles(file(`${tag}.json`, deal));

    await expect(page.getByTestId("dialog-admin-community-import-result")).toBeVisible();
    await expect(page.getByTestId("text-admin-community-import-totals")).toHaveText("1 created");
    const row = page.getByTestId("row-admin-community-import-0");
    await expect(row).toContainText(title);
    await expect(row).toContainText("Created");
    await page.getByTestId("button-admin-community-import-close").click();

    const rows = await postsFor(title);
    expect(rows).toHaveLength(1);
    expect(rows[0].source).toBe("json-import");
    expect(rows[0].status).toBe("active");
    expect(rows[0].form_values).not.toBeNull();
    postId = rows[0].id;

    await page.getByTestId("input-admin-community-search").fill(title);
    await expect(page.getByTestId(`row-admin-community-${postId}`)).toBeVisible();
    await expect(page.getByTestId(`status-admin-community-${postId}`)).toHaveText("Active");
  });

  test("importing the same file again shows '1 updated' and still only one post", async ({ page }) => {
    expect(postId, "the first test must have created the post").not.toBe("");
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    await openAdminPage(page);

    await page.getByTestId("input-admin-community-import-file").setInputFiles(file(`${tag}.json`, deal));

    await expect(page.getByTestId("text-admin-community-import-totals")).toHaveText("1 updated");
    await expect(page.getByTestId("row-admin-community-import-0")).toContainText("Updated");
    await page.getByTestId("button-admin-community-import-close").click();

    const rows = await postsFor(title);
    expect(rows.map((r) => r.id)).toEqual([postId]);

    await page.getByTestId("input-admin-community-search").fill(title);
    await expect(page.getByTestId(`row-admin-community-${postId}`)).toBeVisible();
    await expect(page.locator('[data-testid^="row-admin-community-"]').filter({ hasText: title })).toHaveCount(1);
  });
});

test.describe("community import: results and errors", () => {
  test("a file of two deals where one has no price.total: 1 created + 1 failed, the failed row is listed first with its field error", async ({ page }) => {
    const platform = await seedPlatformAdmin();
    const good = dealWith(unique("ok"));
    const bad = dealWith(unique("bad"));
    delete bad.price.total;
    await signIn(page, platform.email);
    await openAdminPage(page);

    await page.getByTestId("input-admin-community-import-file").setInputFiles(file("two-deals.json", [good, bad]));

    await expect(page.getByTestId("text-admin-community-import-totals")).toHaveText("1 created · 1 failed");
    const rows = page.locator('[data-testid^="row-admin-community-import-"]');
    await expect(rows).toHaveCount(2);
    // The bad deal is index 1 in the file but listed first.
    await expect(rows.nth(0)).toHaveAttribute("data-testid", "row-admin-community-import-1");
    await expect(rows.nth(0)).toContainText(bad.hotel.name);
    await expect(rows.nth(0)).toContainText("Failed");
    await expect(rows.nth(0)).toContainText("price.total is required");
    await expect(rows.nth(1)).toHaveAttribute("data-testid", "row-admin-community-import-0");
    await expect(rows.nth(1)).toContainText("Created");

    expect(await postsFor(good.hotel.name)).toHaveLength(1);
    expect(await postsFor(bad.hotel.name)).toHaveLength(0);
  });

  test("a file that is not JSON names the file in the error and sends no request", async ({ page }) => {
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    await openAdminPage(page);
    const sent: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("/community-posts/import")) sent.push(req.url());
    });

    await page.getByTestId("input-admin-community-import-file").setInputFiles(file("notes.txt", "this is not json {", "text/plain"));

    await expect(page.getByText("Could not import", { exact: true })).toBeVisible();
    await expect(page.getByText("notes.txt is not valid JSON.", { exact: true })).toBeVisible();
    await expect(page.getByTestId("dialog-admin-community-import-result")).toHaveCount(0);
    // Give a stray request time to leave the page before asserting none did.
    await page.waitForTimeout(500);
    expect(sent).toEqual([]);
  });
});

test.describe("community import: access and the agency copy", () => {
  test("an agency owner is refused by the import endpoint with 403 and nothing is stored", async ({ page }) => {
    const agency = await seedAgency();
    const d = dealWith(unique("deny"));
    await signIn(page, agency.adminEmail);

    const res = await page.request.post(IMPORT_URL, { data: d });
    expect(res.status(), await res.text()).toBe(403);
    expect(await postsFor(d.hotel.name)).toHaveLength(0);
  });

  test("an agent adds an imported deal to social posts: the quote carries the inbound flight number and the room type", async ({ page }) => {
    const agency = await seedDealsAgency();
    const platform = await seedPlatformAdmin();
    const d = dealWith(unique("add"));
    await signIn(page, platform.email);
    const imported = await page.request.post(IMPORT_URL, { data: d });
    expect(imported.status(), await imported.text()).toBe(200);
    const [post] = await postsFor(d.hotel.name);
    expect(post).toBeDefined();

    await signIn(page, agency.agentEmail);
    const added = await apiAdd(page.request, post.id);
    expect(added.quoteId).not.toBeNull();

    const flights = await queryRows<{ flight_number: string | null }>(`select flight_number from quote_flights where quote_id = $1`, [added.quoteId]);
    expect(flights.map((f) => f.flight_number).sort()).toEqual(["EZY5633", "EZY5634"]);
    const rooms = await queryRows<{ room_type: string | null }>(`select room_type from quote_accomodation where quote_id = $1`, [added.quoteId]);
    expect(rooms.map((r) => r.room_type)).toContain("Bohemian Double Room");
  });
});
