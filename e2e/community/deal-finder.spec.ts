/**
 * Deal finder: a role with no agency that can only see Community Posts, and "Add deal" (the quote form saves a
 * community post, source 'deal-finder'). Real server and database. Nothing reaches the outside:
 *  - the photo upload is answered in the browser (presign, the storage PUT and the image proxy) with page.route(), as in
 *    e2e/social/general-post.spec.ts, so S3 is never called;
 *  - Import Deal is answered with page.route() on the two deal-finder import endpoints (no scraping, no AI);
 *  - OnlySocials is answered with page.route() on the agent's Social Posts page (as in community-posts.spec.ts);
 *  - the last test of the file checks the shared outbound log is empty.
 * The feed is shared by every spec, so each test finds its own posts by a unique title.
 */
import "../helpers/test-db-env";
import type { Page, Route } from "@playwright/test";
import { signIn } from "../helpers/deals";
import { seedDealFinder, travelDateIn, communityFixture, createCommunityPost, type SeededDealFinder } from "../helpers/community";
import { OUTBOUND_LOG } from "../helpers/env";
import { expect, expectToast, loginViaApi, test } from "../helpers/fixtures";
import { readOutboundAttempts } from "../helpers/outbound-report";
import { TINY_PNG } from "../helpers/portal-paperwork";
import { queryRows, REF, seedAgency, seedDealsAgency, seedPlatformAdmin, unique } from "../helpers/seed";
import { chooseSearchable, pickDate, setNumber } from "../helpers/ui";

const json = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });

const STORAGE_HOST = "https://e2e-storage.test";
const POSTS = "/api/v2/deal-finder/posts";

/** Photos: presign, the storage PUT and the image proxy are all answered here, so S3 is never reached. */
async function fakeStorage(page: Page): Promise<{ puts: string[] }> {
  const fakes = { puts: [] as string[] };
  await page.route("**/api/v2/deal-finder/images/presign", async (route) => {
    const { files } = route.request().postDataJSON() as { files: { filename: string }[] };
    return json(route, {
      success: true,
      data: files.map((f, i) => ({
        uploadUrl: `${STORAGE_HOST}/put/${i}/${f.filename}`,
        key: `community-posts/uploads/e2e/${i}-${f.filename}`,
        proxyUrl: `/api/v2/files/img?key=${encodeURIComponent(`community-posts/uploads/e2e/${i}-${f.filename}`)}`,
      })),
    });
  });
  await page.route(`${STORAGE_HOST}/**`, async (route) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-methods": "PUT,OPTIONS", "access-control-allow-headers": "*" };
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    fakes.puts.push(request.url());
    return route.fulfill({ status: 200, headers: cors, body: "" });
  });
  // The photo is shown through the app's image proxy, which would read S3.
  await page.route("**/api/v2/files/img**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: TINY_PNG }));
  return fakes;
}

/** The Social Posts page asks OnlySocials for accounts and the channel: answer here so nothing real is called. */
async function fakeOnlySocials(page: Page): Promise<void> {
  await page.route("**/api/v2/social-settings/accounts**", (route) =>
    json(route, { success: true, data: { configured: true, accounts: [{ id: 81085, name: "E2E Travel Page", username: null, image: null, platform: "facebook", authorized: true, selectable: true }] } }),
  );
  await page.route("**/api/v2/social-settings/channel", (route) =>
    json(route, { success: true, data: { provider: "onlysocials", accountId: 81085, workspaceConfigured: true, apiKeyConfigured: true, label: "Facebook Page via OnlySocials" } }),
  );
  await page.route("**/api/v2/social-posts/*/media", (route) => json(route, { success: true, data: { media: [], postContent: "" } }));
  await page.route("**/api/v2/image-upscale/jobs?**", (route) => json(route, { success: true, data: [] }));
}

async function postIdByTitle(title: string): Promise<string> {
  const rows = await queryRows<{ id: string }>(`select id from community_posts where title = $1`, [title]);
  expect(rows, `community post titled ${title}`).toHaveLength(1);
  return rows[0].id;
}

interface FormDeal {
  title: string;
  nights: number;
  adults: number;
  total: number;
  travelDate: string;
  photo?: boolean;
}

/** Opens Add deal and fills the quote form by hand (no import). Does not save. */
async function openAndFillDealForm(page: Page, deal: FormDeal): Promise<ReturnType<Page["getByTestId"]>> {
  await page.goto("/community-posts");
  await page.getByTestId("button-add-deal").click();
  const dialog = page.getByTestId("community-deal-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("input-drawer-title")).toBeVisible({ timeout: 30_000 });

  await dialog.getByTestId("input-drawer-title").fill(deal.title);
  await chooseSearchable(page, dialog.getByRole("combobox").filter({ hasText: /Select operator/i }), REF.operator);
  await pickDate(page, dialog.getByLabel("Travel Date"), deal.travelDate);
  await setNumber(dialog.getByLabel("Nights"), deal.nights);
  await setNumber(dialog.getByLabel("Adults", { exact: true }), deal.adults);
  await chooseSearchable(page, dialog.getByRole("combobox").filter({ hasText: "Select country" }), "Spain");
  await chooseSearchable(page, dialog.getByRole("combobox").filter({ hasText: "Search destinations" }), "Majorca");
  await chooseSearchable(page, dialog.getByRole("combobox").filter({ hasText: "Search resort" }), REF.resort);
  await chooseSearchable(page, dialog.getByRole("combobox").filter({ hasText: "Search accommodation" }), REF.accommodation);
  await chooseSearchable(page, dialog.getByRole("combobox").filter({ hasText: "Select board basis" }), REF.boardBasis[0]);
  await chooseSearchable(page, dialog.getByTestId("drawer-flight-outbound").getByRole("combobox").first(), REF.airport.name);
  await dialog.getByTestId("drawer-costing-price").fill(String(deal.total));
  if (deal.photo) await dialog.locator('input[type="file"]').first().setInputFiles({ name: "beach.png", mimeType: "image/png", buffer: TINY_PNG });
  return dialog;
}

interface DealFinderRow {
  id: string;
  title: string;
  status: string;
  source: string;
  created_by: string | null;
  price: string | null;
  price_basis: string | null;
  nights: number | null;
  travel_date: string | null;
  destination: string | null;
  hotel_name: string | null;
  departure_airport: string | null;
  board_basis: string | null;
  images: { url: string }[];
  form_values: Record<string, unknown> | null;
  content_updated_at: Date;
}

async function dealRow(id: string): Promise<DealFinderRow> {
  const [row] = await queryRows<DealFinderRow>(`select * from community_posts where id = $1`, [id]);
  return row;
}

/** Creates a deal through the form and returns its id. */
async function addViaForm(page: Page, df: SeededDealFinder, deal: FormDeal): Promise<string> {
  await signIn(page, df.email);
  const dialog = await openAndFillDealForm(page, deal);
  await dialog.getByTestId("form-drawer-submit").click();
  await expectToast(page, "Deal added");
  await expect(page.getByTestId("community-deal-dialog")).toHaveCount(0);
  return postIdByTitle(deal.title);
}

const newDeal = (over: Partial<FormDeal> = {}): FormDeal => ({
  title: `E2E Finder Deal ${unique("d")}`,
  nights: 7,
  adults: 2,
  total: 2000,
  travelDate: travelDateIn(120),
  ...over,
});

/** An API-made deal (the form is covered by its own tests). The body is the full contract. */
async function apiDeal(page: Page, title: string, over: Record<string, unknown> = {}): Promise<string> {
  const res = await page.request.post(POSTS, {
    data: {
      deal: {
        title, subtitle: null, destination: "Majorca", country: "Spain", hotelName: "Hotel Playa Azul", tourOperator: "E2E Sun Holidays",
        departureAirport: "Newcastle International (NCL)", boardBasis: "All Inclusive", nights: 7, travelDate: travelDateIn(90),
        price: 999, priceBasis: "pp", currency: "GBP", dealUrl: null, hashtags: [], ...over,
      },
      images: [],
      formValues: {},
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as { data: { id: string } }).data.id;
}

async function feedFor(page: Page, qs: string): Promise<{ id: string; mine: boolean; status: string }[]> {
  const res = await page.request.get(`${POSTS}?${qs}&pageSize=100`);
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { data: { items: { id: string; mine: boolean; status: string }[] } }).data.items;
}

test.describe("deal finder: Super Admin accounts", () => {
  test("Super Admin creates a deal finder on the Deal finders tab; they can sign in; deactivate refuses them and ends their session; reactivate lets them in; reset password retires the old one", async ({ page, playwright }) => {
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    await page.goto("/platform-admin/users");
    await page.getByTestId("tab-users-deal-finders").click();
    await expect(page.getByTestId("tab-deal-finders")).toBeVisible();

    const email = `finder-${unique("f")}@e2e.test`;
    const password = "Finder-Passw0rd!";
    await page.getByTestId("button-create-deal-finder").click();
    await page.getByTestId("input-deal-finder-first-name").fill("Grace");
    await page.getByTestId("input-deal-finder-last-name").fill("Finder");
    await page.getByTestId("input-deal-finder-email").fill(email);
    await page.getByTestId("input-deal-finder-password").fill("short");
    await page.getByTestId("button-submit-deal-finder").click();
    // Too short: refused on the form, nothing stored.
    await expect(page.getByTestId("text-deal-finder-error")).toBeVisible();
    expect(await queryRows(`select id from "user" where email = $1`, [email])).toHaveLength(0);
    await page.getByTestId("input-deal-finder-password").fill(password);
    await page.getByTestId("button-submit-deal-finder").click();
    await expectToast(page, "Deal finder created");

    const [row] = await queryRows<{ id: string; role: string; org_id: string | null; email_verified: boolean; banned: boolean | null }>(
      `select id, role, org_id, "emailVerified" as email_verified, banned from "user" where email = $1`,
      [email],
    );
    expect(row.role).toBe("deal_finder");
    expect(row.org_id).toBeNull();
    expect(row.email_verified).toBe(true);
    const tableRow = page.getByTestId(`row-deal-finder-${row.id}`);
    await expect(tableRow).toContainText("Grace Finder");
    await expect(tableRow).toContainText("active");
    // A second account with the same email is refused.
    const dup = await page.request.post("/api/v2/platform-admin/deal-finders", { data: { firstName: "G", lastName: "F", email, password } });
    expect(dup.status()).toBe(409);

    // The deal finder signs in (their own browser context) and lands on the deal-finder API.
    const finder = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
    try {
      expect((await loginViaApi(finder, email, password)).status()).toBe(200);
      const me = (await (await finder.get("/api/auth/user")).json()) as { role: string; orgId: string | null; orgRole: string };
      expect(me).toMatchObject({ role: "deal_finder", orgId: null, orgRole: "deal_finder" });
      expect((await finder.get(`${POSTS}?pageSize=1`)).status()).toBe(200);

      // Deactivate: the live session ends and a new sign-in is refused.
      await tableRow.getByTestId(`button-toggle-deal-finder-${row.id}`).click();
      await expectToast(page, "Account deactivated");
      await expect(tableRow).toContainText("deactivated");
      expect((await queryRows<{ banned: boolean }>(`select banned from "user" where id = $1`, [row.id]))[0].banned).toBe(true);
      const after = await finder.get(`${POSTS}?pageSize=1`);
      expect(after.status(), await after.text()).toBe(401);
      const refused = await loginViaApi(finder, email, password);
      expect(refused.status(), await refused.text()).not.toBe(200);
      expect((await finder.get(`${POSTS}?pageSize=1`)).status()).toBe(401);

      // Reactivate: they can sign in again.
      await tableRow.getByTestId(`button-toggle-deal-finder-${row.id}`).click();
      await expectToast(page, "Account reactivated");
      await expect(tableRow).toContainText("active");
      expect((await loginViaApi(finder, email, password)).status()).toBe(200);
      expect((await finder.get(`${POSTS}?pageSize=1`)).status()).toBe(200);

      // Reset the password: the open session ends, the old password fails, the new one works.
      const newPassword = "Brand-New-Passw0rd!";
      await tableRow.getByTestId(`button-reset-password-${row.id}`).click();
      await page.getByTestId("input-deal-finder-new-password").fill("short");
      await page.getByTestId("button-submit-reset-password").click();
      await expect(page.getByTestId("dialog-reset-deal-finder-password").getByRole("alert")).toBeVisible();
      await page.getByTestId("input-deal-finder-new-password").fill(newPassword);
      await page.getByTestId("button-submit-reset-password").click();
      await expectToast(page, "Password reset");
      expect((await finder.get(`${POSTS}?pageSize=1`)).status()).toBe(401);
      expect((await loginViaApi(finder, email, password)).status()).not.toBe(200);
      expect((await loginViaApi(finder, email, newPassword)).status()).toBe(200);
      expect((await finder.get(`${POSTS}?pageSize=1`)).status()).toBe(200);
    } finally {
      await finder.dispose();
    }
  });

  test("the same account lifecycle through the admin API (independent of the list screen): create, sign in, deactivate ends the session and refuses sign-in, reactivate, reset password", async ({ page, playwright }) => {
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    const email = `finder-api-${unique("a")}@e2e.test`;
    const password = "Finder-Passw0rd!";
    const created = await page.request.post("/api/v2/platform-admin/deal-finders", { data: { firstName: "Ada", lastName: "Api", email, password } });
    expect(created.status(), await created.text()).toBe(201);
    const { id } = ((await created.json()) as { data: { id: string } }).data;
    // A short password is refused.
    expect((await page.request.post("/api/v2/platform-admin/deal-finders", { data: { firstName: "A", lastName: "B", email: `s-${unique("s")}@e2e.test`, password: "short" } })).status()).toBe(400);

    const finder = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
    try {
      expect((await loginViaApi(finder, email, password)).status()).toBe(200);
      expect((await finder.get(`${POSTS}?pageSize=1`)).status()).toBe(200);

      expect((await page.request.patch(`/api/v2/platform-admin/deal-finders/${id}/deactivate`, { data: { reason: "e2e" } })).status()).toBe(200);
      const after = await finder.get(`${POSTS}?pageSize=1`);
      expect(after.status(), await after.text()).toBe(401);
      const refused = await loginViaApi(finder, email, password);
      expect(refused.status(), await refused.text()).not.toBe(200);

      expect((await page.request.patch(`/api/v2/platform-admin/deal-finders/${id}/reactivate`)).status()).toBe(200);
      expect((await loginViaApi(finder, email, password)).status()).toBe(200);

      const newPassword = "Brand-New-Passw0rd!";
      expect((await page.request.post(`/api/v2/platform-admin/deal-finders/${id}/password`, { data: { password: "short" } })).status()).toBe(400);
      expect((await page.request.post(`/api/v2/platform-admin/deal-finders/${id}/password`, { data: { password: newPassword } })).status()).toBe(200);
      expect((await finder.get(`${POSTS}?pageSize=1`)).status()).toBe(401);
      expect((await loginViaApi(finder, email, password)).status()).not.toBe(200);
      expect((await loginViaApi(finder, email, newPassword)).status()).toBe(200);
    } finally {
      await finder.dispose();
    }
  });

  test("the Deal finders admin endpoints are Super Admin only, and a staff member cannot be deactivated through them", async ({ page }) => {
    const agency = await seedAgency();
    await signIn(page, agency.adminEmail);
    expect((await page.request.get("/api/v2/platform-admin/deal-finders")).status()).toBe(403);
    expect((await page.request.post("/api/v2/platform-admin/deal-finders", { data: { firstName: "A", lastName: "B", email: `x-${unique("x")}@e2e.test`, password: "Some-Passw0rd!" } })).status()).toBe(403);

    // Even a Super Admin cannot use them on a user who is not a deal finder.
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    const staff = await queryRows<{ id: string }>(`select id from "user" where email = $1`, [agency.adminEmail]);
    const res = await page.request.patch(`/api/v2/platform-admin/deal-finders/${staff[0].id}/deactivate`, { data: {} });
    expect(res.status()).toBe(404);
    expect((await queryRows<{ banned: boolean | null }>(`select banned from "user" where id = $1`, [staff[0].id]))[0].banned).not.toBe(true);
  });
});

test.describe("deal finder: the simple shell and its limits", () => {
  test("a deal finder lands on Community Posts with a logo, their name and Sign out and no sidebar; every other address ends there; the agency APIs refuse them with 403", async ({ page }) => {
    const df = await seedDealFinder({ firstName: "Gwen", lastName: unique("Shell") });
    await signIn(page, df.email);

    await page.goto("/");
    await expect(page.getByTestId("deal-finder-shell")).toBeVisible({ timeout: 90_000 });
    await expect(page).toHaveURL(/\/community-posts$/);
    await expect(page.getByTestId("text-community-title")).toBeVisible();
    await expect(page.getByAltText("Travana")).toBeVisible();
    await expect(page.getByTestId("text-deal-finder-name")).toHaveText(df.name);
    await expect(page.getByTestId("button-deal-finder-signout")).toBeVisible();
    await expect(page.getByTestId("button-add-deal")).toBeVisible();
    await expect(page.getByTestId("app-sidenav")).toHaveCount(0);
    await expect(page.locator('[data-testid^="nav-"]')).toHaveCount(0);

    for (const path of ["/pipeline", "/clients", "/social-posts", "/platform-admin", "/platform-admin/users", "/no-such-page"]) {
      await page.goto(path);
      await expect(page.getByTestId("deal-finder-shell"), path).toBeVisible();
      await expect(page, path).toHaveURL(/\/community-posts$/);
      await expect(page.getByTestId("app-sidenav"), path).toHaveCount(0);
    }

    // The agency APIs and the staff Community Posts API are closed to them.
    for (const url of ["/api/v2/clients", "/api/v2/quotes", "/api/v2/social-posts", "/api/v2/platform-admin/users", "/api/v2/community-posts", "/api/v2/tour-operators", "/api/v2/platform-admin/deal-finders"]) {
      const res = await page.request.get(url);
      expect(res.status(), `${url}: ${await res.text()}`).toBe(403);
    }
    expect((await page.request.post("/api/v2/community-posts/00000000-0000-4000-8000-000000000000/add-to-social")).status()).toBe(403);

    // Sign out ends the session.
    await page.goto("/community-posts");
    await page.getByTestId("button-deal-finder-signout").click();
    await expect(page.getByTestId("deal-finder-shell")).toHaveCount(0, { timeout: 30_000 });
    expect((await page.request.get(`${POSTS}?pageSize=1`)).status()).toBe(401);
  });

  test("staff and Super Admin get 403 on the deal-finder API; nobody signed in gets 401", async ({ page, request }) => {
    expect((await request.get(`${POSTS}?pageSize=1`)).status()).toBe(401);
    const agency = await seedDealsAgency();
    const platform = await seedPlatformAdmin();
    const probes: [string, string][] = [
      ["get", POSTS],
      ["get", "/api/v2/deal-finder/airports"],
      ["get", "/api/v2/deal-finder/tour-operators"],
      ["get", "/api/v2/deal-finder/supplier-scrapers"],
    ];
    for (const email of [agency.agentEmail, agency.adminEmail, platform.email]) {
      await signIn(page, email);
      for (const [, url] of probes) expect((await page.request.get(url)).status(), `${email} ${url}`).toBe(403);
      const post = await page.request.post(POSTS, { data: { deal: { title: "Nope" }, images: [], formValues: {} } });
      expect(post.status(), email).toBe(403);
      expect((await page.request.post("/api/v2/deal-finder/map-to-ids", { data: {} })).status(), email).toBe(403);
      expect((await page.request.post("/api/v2/deal-finder/import-page", { data: {} })).status(), email).toBe(403);
    }
  });
});

test.describe("deal finder: Add deal", () => {
  test("Add deal through the real form saves a community post; the card shows the per-person price; Mine shows it, All shows it plus others' posts, which have no Edit or Remove", async ({ page, request }) => {
    const df = await seedDealFinder();
    const other = await seedDealFinder({ lastName: unique("Other") });
    const fakes = await fakeStorage(page);

    // Another deal finder's deal and an ingested deal (both only in All).
    await signIn(page, other.email);
    const othersTitle = `E2E Others Deal ${unique("o")}`;
    const othersId = await apiDeal(page, othersTitle);
    const ingest = communityFixture();
    const ingestId = await createCommunityPost(request, ingest);

    await signIn(page, df.email);
    const deal = newDeal({ photo: true });
    const dialog = await openAndFillDealForm(page, deal);
    // The deal-finder variant: no agency-only parts (client, lead source, profit, Test / Not for social, Add new buttons).
    await expect(dialog.getByTestId("form-profit")).toHaveCount(0);
    await expect(dialog.getByTestId("form-drawer-test-checkbox")).toHaveCount(0);
    await expect(dialog.getByTestId("form-drawer-not-for-social")).toHaveCount(0);
    await expect(dialog.getByTestId("drawer-costing-commission")).toHaveCount(0);
    await dialog.getByTestId("form-drawer-submit").click();
    await expectToast(page, "Deal added");
    await expect(page.getByTestId("community-deal-dialog")).toHaveCount(0);
    expect(fakes.puts).toHaveLength(1);

    const id = await postIdByTitle(deal.title);
    const row = await dealRow(id);
    expect(row).toMatchObject({ source: "deal-finder", status: "active", created_by: df.id, price_basis: "pp", nights: 7, travel_date: deal.travelDate });
    expect(Number(row.price)).toBe(1000); // 2000 total / 2 adults
    expect(row.destination).toContain("Majorca");
    expect(row.hotel_name).toBe(REF.accommodation);
    expect(row.departure_airport).toContain(REF.airport.name);
    expect(row.board_basis).toBe(REF.boardBasis[0]);
    expect(row.images).toHaveLength(1);
    expect(decodeURIComponent(row.images[0].url)).toContain("community-posts/");
    expect(row.form_values).not.toBeNull();

    // The card: per-person price, Edit and Remove, no "Add to social posts".
    await page.goto("/community-posts");
    await page.getByTestId("input-search-community-posts").fill(deal.title);
    await expect(page.getByTestId(`card-community-post-${id}`)).toBeVisible();
    await expect(page.getByTestId(`badge-price-${id}`)).toHaveText("£1,000");
    await expect(page.getByTestId(`card-community-post-${id}`)).toContainText("per person");
    // The poster line names the deal finder.
    await expect(page.getByTestId(`text-poster-${id}`)).toHaveText(df.name);
    await expect(page.getByTestId(`badge-type-${id}`)).toHaveText("Mediterranean"); // Spain
    await expect(page.getByTestId(`button-edit-deal-${id}`)).toBeVisible();
    await expect(page.getByTestId(`button-remove-deal-${id}`)).toBeVisible();
    await expect(page.getByTestId(`button-add-to-social-${id}`)).toHaveCount(0);
    await expect(page.getByTestId(`badge-hidden-${id}`)).toHaveCount(0);

    // Mine: this one only (the other finder's and the ingested one are not mine).
    await page.getByTestId("input-search-community-posts").fill("");
    await page.getByTestId("chip-deal-owner-mine").click();
    await expect(page.getByTestId(`card-community-post-${id}`)).toBeVisible();
    await expect(page.getByTestId(`card-community-post-${othersId}`)).toHaveCount(0);
    expect((await feedFor(page, "owner=mine")).map((p) => p.id)).toEqual([id]);

    // All: mine, the other finder's and the ingested deal; the others' cards are read-only.
    await page.getByTestId("chip-deal-owner-all").click();
    await page.getByTestId("input-search-community-posts").fill("E2E ");
    await expect(page.getByTestId(`card-community-post-${id}`)).toBeVisible();
    await expect(page.getByTestId(`card-community-post-${othersId}`)).toBeVisible();
    await expect(page.getByTestId(`button-edit-deal-${othersId}`)).toHaveCount(0);
    await expect(page.getByTestId(`button-remove-deal-${othersId}`)).toHaveCount(0);
    await page.getByTestId("input-search-community-posts").fill(ingest.title);
    await expect(page.getByTestId(`card-community-post-${ingestId}`)).toBeVisible();
    await expect(page.getByTestId(`button-edit-deal-${ingestId}`)).toHaveCount(0);
    await expect(page.getByTestId(`button-remove-deal-${ingestId}`)).toHaveCount(0);
    const all = await feedFor(page, "owner=all");
    expect(all.find((p) => p.id === id)?.mine).toBe(true);
    expect(all.find((p) => p.id === othersId)?.mine).toBe(false);
    expect(all.find((p) => p.id === ingestId)?.mine).toBe(false);

    // Other people's deals cannot be edited or removed through the API either, and look like they do not exist.
    expect((await page.request.put(`${POSTS}/${othersId}`, { data: { deal: { title: "Hijack" }, images: [], formValues: {} } })).status()).toBe(404);
    expect((await page.request.delete(`${POSTS}/${othersId}`)).status()).toBe(404);
    expect((await page.request.delete(`${POSTS}/${ingestId}`)).status()).toBe(404);
    expect((await dealRow(othersId)).status).toBe("active");
    expect((await dealRow(ingestId)).status).toBe("active");
  });

  test("the Community card section (hook, caption, who it's for) is saved, shows on the card for the deal finder and for an agency, and the Who it's for filter finds it; editing only the caption counts as a change", async ({ page }) => {
    const df = await seedDealFinder();
    const agency = await seedDealsAgency();
    await fakeStorage(page);
    await signIn(page, df.email);
    const deal = newDeal();
    const dialog = await openAndFillDealForm(page, deal);
    await expect(dialog.getByTestId("drawer-section-community-card")).toBeVisible();
    await dialog.getByTestId("input-community-hook").fill("Price drop");
    await dialog.getByTestId("textarea-community-caption").fill("A week of sun for the whole family");
    await dialog.getByTestId("select-community-who-for").selectOption("Families");
    await dialog.getByTestId("form-drawer-submit").click();
    await expectToast(page, "Deal added");
    const id = await postIdByTitle(deal.title);
    const row = (await queryRows<{ hook: string | null; caption: string | null; who_for: string | null; region: string | null }>(`select hook, caption, who_for, region from community_posts where id = $1`, [id]))[0];
    expect(row).toMatchObject({ hook: "Price drop", caption: "A week of sun for the whole family", who_for: "Families", region: "med" });

    // The deal finder's own board: hook in the headline, caption and the Families chip; the Who it's for filter finds it.
    await page.goto(`/community-posts?q=${encodeURIComponent(deal.title)}`);
    await expect(page.getByTestId(`text-title-${id}`)).toHaveText(`Price drop: ${deal.title}`);
    const card = page.getByTestId(`card-community-post-${id}`);
    await expect(card).toContainText("A week of sun for the whole family");
    await expect(card).toContainText("Families");
    await expect(page.getByTestId("filter-who-Families")).toContainText("1");
    await expect(page.getByTestId("filter-who-Couples")).toBeDisabled();
    await page.getByTestId("filter-who-Families").click();
    await expect(page.getByTestId(`pill-who-Families`)).toBeVisible();
    await expect(card).toBeVisible();
    // The deal finder has no Add to Social Posts; "Edit post" and "Remove" are on its own card.
    await expect(page.getByTestId(`button-add-to-social-${id}`)).toHaveCount(0);
    await expect(page.getByTestId(`button-edit-deal-${id}`)).toHaveText("Edit post");

    // An agency sees the same card content (no Edit).
    await signIn(page, agency.agentEmail);
    await page.goto(`/community-posts?q=${encodeURIComponent(deal.title)}`);
    await expect(page.getByTestId(`text-title-${id}`)).toHaveText(`Price drop: ${deal.title}`);
    await expect(page.getByTestId(`text-poster-${id}`)).toHaveText(df.name);
    await expect(page.getByTestId(`card-community-post-${id}`)).toContainText("Families");
    await expect(page.getByTestId(`button-edit-deal-${id}`)).toHaveCount(0);
    const { quoteId } = await (async () => {
      const res = await page.request.post(`/api/v2/community-posts/${id}/add-to-social`);
      expect(res.status(), await res.text()).toBe(200);
      return ((await res.json()) as { data: { quoteId: string } }).data;
    })();
    const warning = async () => ((await (await page.request.get(`/api/v2/quotes/free/${quoteId}`)).json()) as { data: { communitySourceWarning: string | null } }).data.communitySourceWarning;
    expect(await warning()).toBeNull();

    // Editing only the caption is a content change: the agency's quote says the source changed.
    await page.waitForTimeout(1100);
    await signIn(page, df.email);
    await page.goto(`/community-posts?q=${encodeURIComponent(deal.title)}`);
    await page.getByTestId(`button-edit-deal-${id}`).click();
    const edit = page.getByTestId("community-deal-dialog");
    await expect(edit.getByTestId("textarea-community-caption")).toHaveValue("A week of sun for the whole family", { timeout: 30_000 });
    await expect(edit.getByTestId("input-community-hook")).toHaveValue("Price drop");
    await edit.getByTestId("textarea-community-caption").fill("Now with free kids places");
    await edit.getByTestId("form-drawer-submit").click();
    await expectToast(page, "Agencies that added it will see that it changed");
    await signIn(page, agency.agentEmail);
    expect(await warning()).toBe("changed");
  });

  test("Mine is kept in the address (owner=mine) across a reload, and another person's card has no footer buttons", async ({ page }) => {
    const df = await seedDealFinder();
    const other = await seedDealFinder({ lastName: unique("Oth") });
    await signIn(page, other.email);
    const othersId = await apiDeal(page, `E2E Others Footer ${unique("o")}`);
    await signIn(page, df.email);
    const mineTitle = `E2E Mine Footer ${unique("m")}`;
    const mineId = await apiDeal(page, mineTitle);

    await page.goto("/community-posts");
    await page.getByTestId("chip-deal-owner-mine").click();
    await expect.poll(() => new URL(page.url()).searchParams.get("owner")).toBe("mine");
    await page.reload();
    await expect(page.getByTestId("chip-deal-owner-mine")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId(`card-community-post-${mineId}`)).toBeVisible();
    await expect(page.getByTestId(`card-community-post-${othersId}`)).toHaveCount(0);

    // All: the other person's card shows no Edit, Remove or Add buttons.
    await page.getByTestId("chip-deal-owner-all").click();
    await page.getByTestId("input-search-community-posts").fill("E2E Others Footer");
    await expect(page.getByTestId(`card-community-post-${othersId}`)).toBeVisible();
    await expect(page.getByTestId(`card-community-post-${othersId}`).getByRole("button")).toHaveCount(0);
  });

  test("saving an empty form is refused and stores nothing", async ({ page }) => {
    const df = await seedDealFinder();
    await signIn(page, df.email);
    await page.goto("/community-posts");
    await page.getByTestId("button-add-deal").click();
    const dialog = page.getByTestId("community-deal-dialog");
    await expect(dialog.getByTestId("input-drawer-title")).toBeVisible({ timeout: 30_000 });
    await dialog.getByTestId("form-drawer-submit").click();
    // Nothing saved while the form is not valid or the deal has no name.
    await expect(dialog).toBeVisible();
    expect(await queryRows(`select id from community_posts where created_by = $1`, [df.id])).toHaveLength(0);
    await page.keyboard.press("Escape");
  });

  test("Import Deal inside the form fills it from a captured page (the two import calls are answered by the test, so no scraping and no AI)", async ({ page }) => {
    const df = await seedDealFinder();
    const importedTitle = `E2E Imported Deal ${unique("i")}`;
    const calls: string[] = [];
    await signIn(page, df.email);
    await page.addInitScript((text) => {
      Object.defineProperty(navigator, "clipboard", { value: { readText: async () => text }, configurable: true });
    }, JSON.stringify({ url: "https://supplier.example/deal/1", text: "captured page text" }));
    await page.route("**/api/v2/deal-finder/import-page", (route) => {
      calls.push("import-page");
      return json(route, { success: true, message: "", data: { quote_title: importedTitle, travel_date: travelDateIn(100), sales_price: "1800", no_of_nights: 5, hotels: [], flights: [] } });
    });
    await page.route("**/api/v2/deal-finder/map-to-ids", (route) => {
      calls.push("map-to-ids");
      return json(route, {
        success: true,
        data: {
          countryId: "", destinationId: "", resortId: "", accommodationId: "", boardBasisId: "", tourOperatorId: "",
          outboundDepartAirportId: "", outboundArriveAirportId: "", inboundDepartAirportId: "", inboundArriveAirportId: "",
          roomTypeId: "", isLodge: false, lodgeId: "", parkId: "", cruiseLineId: "", shipId: "", cruiseItineraryId: "",
          extraAccommodations: [], transfers: [], carHires: [], attractionTickets: [], loungePasses: [], airportParkings: [], warnings: [],
        },
      });
    });
    // The staff endpoints must never be used by a deal finder's form.
    await page.route("**/api/v2/scrapers/import-page", (route) => { calls.push("STAFF import-page"); return route.abort(); });
    await page.route("**/api/v2/json-mapper/map-to-ids", (route) => { calls.push("STAFF map-to-ids"); return route.abort(); });

    await page.goto("/community-posts");
    await page.getByTestId("button-add-deal").click();
    const dialog = page.getByTestId("community-deal-dialog");
    await expect(dialog.getByTestId("button-import-deal")).toBeVisible({ timeout: 30_000 });
    await dialog.getByTestId("button-import-deal").click();
    await expect(dialog.getByTestId("input-drawer-title")).toHaveValue(importedTitle);
    await expect(dialog.getByTestId("drawer-costing-price")).toHaveValue("1800");
    await expect(dialog.getByLabel("Nights")).toHaveValue("5");
    expect(calls).toEqual(["import-page", "map-to-ids"]);
  });

  test("an import with more than 10 photos keeps the first 10 and says so", async ({ page }) => {
    const df = await seedDealFinder();
    await signIn(page, df.email);
    await page.addInitScript((text) => {
      Object.defineProperty(navigator, "clipboard", { value: { readText: async () => text }, configurable: true });
    }, JSON.stringify({ url: "https://supplier.example/deal/2", text: "captured page text" }));
    const photos = Array.from({ length: 12 }, (_, i) => `https://photos.example.com/p${i + 1}.jpg`);
    await page.route("**/api/v2/deal-finder/import-page", (route) =>
      json(route, { success: true, message: "", data: { quote_title: "E2E Many Photos", travel_date: travelDateIn(100), sales_price: "900", no_of_nights: 3, hotels: [], flights: [], hotel_images: photos } }),
    );
    await page.route("**/api/v2/deal-finder/map-to-ids", (route) =>
      json(route, {
        success: true,
        data: {
          countryId: "", destinationId: "", resortId: "", accommodationId: "", boardBasisId: "", tourOperatorId: "",
          outboundDepartAirportId: "", outboundArriveAirportId: "", inboundDepartAirportId: "", inboundArriveAirportId: "",
          roomTypeId: "", isLodge: false, lodgeId: "", parkId: "", cruiseLineId: "", shipId: "", cruiseItineraryId: "",
          extraAccommodations: [], transfers: [], carHires: [], attractionTickets: [], loungePasses: [], airportParkings: [], warnings: [],
        },
      }),
    );
    // The photos are external addresses: keep the browser from fetching them.
    await page.route("https://photos.example.com/**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: TINY_PNG }));
    await page.goto("/community-posts");
    await page.getByTestId("button-add-deal").click();
    const dialog = page.getByTestId("community-deal-dialog");
    await expect(dialog.getByTestId("button-import-deal")).toBeVisible({ timeout: 30_000 });
    await dialog.getByTestId("button-import-deal").click();
    await expect(dialog.getByTestId("input-drawer-title")).toHaveValue("E2E Many Photos");
    await expectToast(page, "Only the first 10 photos were kept");
    // Nothing is saved by an import.
    expect(await queryRows(`select id from community_posts where created_by = $1`, [df.id])).toHaveLength(0);
  });
});

test.describe("deal finder: the agent's copy follows the deal", () => {
  test("an agent sees the deal and adds it to social posts; a change that is not card content raises no warning; a title change shows 'Source deal changed'; Remove withdraws it for staff and from Mine", async ({ page }) => {
    test.setTimeout(150_000); // seven sign-ins and a dozen page loads in one flow
    const agency = await seedDealsAgency();
    const df = await seedDealFinder();
    await fakeStorage(page);
    await fakeOnlySocials(page);
    const deal = newDeal();
    const id = await addViaForm(page, df, deal);

    // The agent sees it and adds it with the existing flow.
    await signIn(page, agency.agentEmail);
    await page.goto("/community-posts");
    await page.getByTestId("input-search-community-posts").fill(deal.title);
    await expect(page.getByTestId(`card-community-post-${id}`)).toBeVisible();
    await expect(page.getByTestId(`badge-price-${id}`)).toHaveText("£1,000");
    await expect(page.getByTestId(`button-edit-deal-${id}`)).toHaveCount(0);
    await page.getByTestId(`button-add-to-social-${id}`).click();
    // The agent stays on Community Posts and the card turns to Added.
    await expect(page.getByTestId(`link-open-added-${id}`)).toContainText("Added ✓");
    await expect(page).toHaveURL(/\/community-posts/);
    const copies = await queryRows<{ id: string; quote_id: string }>(`select id, quote_id from travel_deal where community_post_id = $1 and org_id = $2`, [id, agency.orgId]);
    expect(copies).toHaveLength(1);
    const copyId = copies[0].quote_id;
    // The copy is a free social quote built from the deal finder's own form: no client, their dates, people and price.
    const [q] = await queryRows<{ isFreeQuote: boolean; client_id: string | null; travel_date: string; adult: number; num_of_nights: number; sales_price: string; title: string }>(
      `select q."isFreeQuote", t.client_id, q.travel_date, q.adult, q.num_of_nights, q.sales_price, q.title
         from quote_table q join transaction t on t.id = q.transaction_id where q.id = $1`,
      [copyId],
    );
    expect(q).toMatchObject({ isFreeQuote: true, client_id: null, travel_date: deal.travelDate, adult: 2, num_of_nights: 7, title: deal.title });
    expect(Number(q.sales_price)).toBe(2000);
    await page.keyboard.press("Escape");
    const warningOf = async () => {
      const res = await page.request.get(`/api/v2/quotes/free/${copyId}`);
      expect(res.status(), await res.text()).toBe(200);
      return ((await res.json()) as { data: { communitySourceWarning: string | null } }).data.communitySourceWarning;
    };
    expect(await warningOf()).toBeNull();

    // Edit a value that is not on the card (infants live only in the form): saved, no warning, content stamp unchanged.
    await page.waitForTimeout(1100);
    const stampBefore = (await dealRow(id)).content_updated_at.getTime();
    await signIn(page, df.email);
    await page.goto("/community-posts");
    await page.getByTestId("input-search-community-posts").fill(deal.title);
    await page.getByTestId(`button-edit-deal-${id}`).click();
    const dialog = page.getByTestId("community-deal-dialog");
    await expect(dialog.getByTestId("input-drawer-title")).toHaveValue(deal.title, { timeout: 30_000 });
    await setNumber(dialog.getByLabel("Infants", { exact: true }), 1);
    await dialog.getByTestId("form-drawer-submit").click();
    await expectToast(page, "Nothing on the card changed");
    await expect(page.getByTestId("community-deal-dialog")).toHaveCount(0);
    expect((await dealRow(id)).content_updated_at.getTime()).toBe(stampBefore);
    expect(((await dealRow(id)).form_values as { passengersInfants?: number }).passengersInfants).toBe(1);
    await signIn(page, agency.agentEmail);
    expect(await warningOf()).toBeNull();

    // Change the title: the agent's copy says the source changed (card and editor).
    await page.waitForTimeout(1100);
    await signIn(page, df.email);
    await page.goto("/community-posts");
    await page.getByTestId("input-search-community-posts").fill(deal.title);
    await page.getByTestId(`button-edit-deal-${id}`).click();
    await expect(dialog.getByTestId("input-drawer-title")).toHaveValue(deal.title, { timeout: 30_000 });
    const newTitle = `${deal.title} Updated`;
    await dialog.getByTestId("input-drawer-title").fill(newTitle);
    await dialog.getByTestId("form-drawer-submit").click();
    await expectToast(page, "Agencies that added it will see that it changed");
    await expect(page.getByTestId("community-deal-dialog")).toHaveCount(0);
    expect((await dealRow(id)).title).toBe(newTitle);
    // An edit never changes status.
    expect((await dealRow(id)).status).toBe("active");

    await signIn(page, agency.agentEmail);
    expect(await warningOf()).toBe("changed");
    await page.goto("/social-posts");
    await expect(page.getByTestId(`warning-community-source-${copyId}`)).toHaveText("Source deal changed since you added it");

    // Remove (with the confirmation): gone for staff, withdrawn on the copy, gone from Mine.
    await signIn(page, df.email);
    await page.goto("/community-posts");
    await page.getByTestId("input-search-community-posts").fill(newTitle);
    await page.getByTestId(`button-remove-deal-${id}`).click();
    await expect(page.getByTestId("remove-deal-confirm")).toContainText(newTitle);
    await page.getByTestId("remove-deal-cancel").click();
    expect((await dealRow(id)).status).toBe("active"); // cancelling removes nothing
    await page.getByTestId(`button-remove-deal-${id}`).click();
    await page.getByTestId("remove-deal-confirm-button").click();
    await expectToast(page, "Deal removed");
    await expect(page.getByTestId(`card-community-post-${id}`)).toHaveCount(0);
    expect((await dealRow(id)).status).toBe("withdrawn");
    expect((await feedFor(page, "owner=mine")).map((p) => p.id)).not.toContain(id);
    expect((await feedFor(page, "owner=all")).map((p) => p.id)).not.toContain(id);
    expect((await page.request.get(`${POSTS}/${id}`)).status()).toBe(404);
    // Removing again is harmless.
    expect((await page.request.delete(`${POSTS}/${id}`)).status()).toBe(200);

    await signIn(page, agency.agentEmail);
    expect(await warningOf()).toBe("withdrawn");
    const staffFeed = await page.request.get(`/api/v2/community-posts?search=${encodeURIComponent(deal.title)}&pageSize=100`);
    expect(((await staffFeed.json()) as { data: { items: unknown[] } }).data.items).toHaveLength(0);
    await page.goto("/social-posts");
    await expect(page.getByTestId(`warning-community-source-${copyId}`)).toHaveText("Source deal withdrawn");
    expect((await page.request.post(`/api/v2/community-posts/${id}/add-to-social`)).status()).toBe(404);
  });

  test("Super Admin hides a deal-finder post: the owner still sees it with 'Hidden by Travana' and can still edit or remove it; staff do not see it", async ({ page }) => {
    const agency = await seedDealsAgency();
    const platform = await seedPlatformAdmin();
    const df = await seedDealFinder({ firstName: "Hidden", lastName: unique("Owner") });
    await signIn(page, df.email);
    const title = `E2E Hide Me ${unique("h")}`;
    const id = await apiDeal(page, title);

    await signIn(page, platform.email);
    await page.goto("/platform-admin/community-posts");
    await page.getByTestId("input-admin-community-search").fill(title);
    await expect(page.getByTestId(`row-admin-community-${id}`)).toBeVisible();
    // The Super Admin list names the creator.
    await expect(page.getByTestId(`text-admin-community-creator-${id}`)).toContainText(df.name);
    await page.getByTestId(`button-admin-community-toggle-${id}`).click();
    await expect(page.getByTestId(`status-admin-community-${id}`)).toHaveText("Hidden");

    // The owner still sees it, marked, on screen and in Mine.
    await signIn(page, df.email);
    await page.goto("/community-posts");
    await page.getByTestId("input-search-community-posts").fill(title);
    await expect(page.getByTestId(`card-community-post-${id}`)).toBeVisible();
    await expect(page.getByTestId(`badge-hidden-${id}`)).toHaveText("Hidden by Travana");
    await expect(page.getByTestId(`button-edit-deal-${id}`)).toBeVisible();
    await expect(page.getByTestId(`button-remove-deal-${id}`)).toBeVisible();
    const mine = await feedFor(page, "owner=mine");
    expect(mine.find((p) => p.id === id)?.status).toBe("hidden");

    // Another deal finder does not see it; staff do not either.
    const other = await seedDealFinder();
    await signIn(page, other.email);
    expect((await feedFor(page, "owner=all")).map((p) => p.id)).not.toContain(id);
    await signIn(page, agency.agentEmail);
    const staffFeed = await page.request.get(`/api/v2/community-posts?search=${encodeURIComponent(title)}&pageSize=100`);
    expect(((await staffFeed.json()) as { data: { items: unknown[] } }).data.items).toHaveLength(0);

    // Removing a hidden deal: it stays hidden for staff, leaves the owner's Mine, and can no longer be opened or changed.
    await signIn(page, df.email);
    const del = await page.request.delete(`${POSTS}/${id}`);
    expect(del.status(), await del.text()).toBe(200);
    expect(((await del.json()) as { data: { status: string } }).data.status).toBe("hidden");
    expect((await feedFor(page, "owner=mine")).map((p) => p.id)).not.toContain(id);
    expect((await page.request.get(`${POSTS}/${id}`)).status()).toBe(404);
    expect((await page.request.put(`${POSTS}/${id}`, { data: { deal: { title: "Back" }, images: [], formValues: {} } })).status()).toBe(404);
    // A Super Admin unhide of a removed post is refused (409), so it cannot come back.
    await signIn(page, platform.email);
    const unhide = await page.request.patch(`/api/v2/platform-admin/community-posts/${id}`, { data: { status: "active" } });
    expect(unhide.status(), await unhide.text()).toBe(409);
    expect((await dealRow(id)).status).toBe("hidden");
  });
});

test.describe("deal finder: safety", () => {
  test("nothing was sent outside the test server by the app during these flows", async () => {
    // The server's preload refuses and logs any connection to a real host (e-mail, SMS, WhatsApp, OnlySocials, OpenAI, S3); the browser guard fails a test that tried one.
    expect(readOutboundAttempts(OUTBOUND_LOG)).toEqual([]);
  });
});
