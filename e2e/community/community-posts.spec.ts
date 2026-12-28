/**
 * Community Posts: a platform-wide feed of deals pushed by the scraper (signed ingest API), which staff copy into their
 * own shop's Social Posts as normal social (free) quotes. Super Admin can hide and unhide.
 *
 * Real server and database. Nothing reaches the outside:
 *  - every post is sent with images: [] (the server would download photos);
 *  - there is no OpenAI key in the test server, so the post text is the fixed wording (the add still succeeds);
 *  - OnlySocials (accounts, channel, media) is answered with page.route() on the Social Posts page, as in e2e/social/general-post.spec.ts;
 *  - the last test of the file checks the shared outbound log is empty.
 * The feed is shared by every spec, so each test finds its own posts by a unique title search.
 */
import "../helpers/test-db-env";
import type { APIRequestContext, Page, Route } from "@playwright/test";
import { signIn } from "../helpers/deals";
import {
  apiAdd,
  communityFixture,
  createCommunityPost,
  feedSearch,
  freeQuoteCard,
  ingestBatch,
  ingestDelete,
  freshTimestamp,
  ingestPut,
  sign,
  travelDateIn,
  INGEST_BASE,
  type IngestBody,
} from "../helpers/community";
import { OUTBOUND_LOG } from "../helpers/env";
import { expect, expectToast, test } from "../helpers/fixtures";
import { readOutboundAttempts } from "../helpers/outbound-report";
import { REF, getReferenceIds, makeSecondBranch, queryRows, seedAgency, seedDealsAgency, seedHomeworker, seedMember, seedPlatformAdmin, unique } from "../helpers/seed";

const json = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });

/**
 * The one toast after Add. The test server's fake AI sometimes falls back to fixed wording (generationFailed), which shows
 * "Added, but the text needs a check" instead of "Added to Social Posts": both mean the deal was added.
 */
const ADDED_TOAST = /^Added( to Social Posts|, but the text needs a check)$/;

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

async function searchFeed(page: Page, text: string): Promise<void> {
  await page.goto("/community-posts");
  await page.getByTestId("input-search-community-posts").fill(text);
}

/** The copy is a social (free) quote: its card row carries the source warning. */
async function quoteDetail(page: Page, quoteId: string | null) {
  expect(quoteId).not.toBeNull();
  return freeQuoteCard(page.request, quoteId ?? "");
}

/** The menu's item ids once it has any (the side menu fills in just after it appears). */
const menuIds = async (page: Page): Promise<string[]> => {
  const read = () => page.locator('[data-testid="app-sidenav"] [data-testid^="nav-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid") ?? ""));
  await expect.poll(async () => (await read()).length, { timeout: 30_000 }).toBeGreaterThan(0);
  return read();
};

async function openApp(page: Page, email: string, path = "/", adminMenu = false): Promise<void> {
  await signIn(page, email);
  await page.addInitScript((admin) => {
    window.sessionStorage.setItem("sidebar-collapsed", "false");
    if (admin) window.localStorage.setItem("travana.menu-mode", "admin");
  }, adminMenu);
  await page.goto(path);
  await expect(page.getByTestId("app-sidenav")).toBeVisible({ timeout: 90_000 });
}

test.describe("community posts: ingest API", () => {
  test("a bad signature, a missing header, a wrong secret, an edited body and a stale timestamp are refused with 401; a good one is created (201) and a re-send updates (200)", async ({ request }) => {
    const fx = communityFixture();
    const url = `${INGEST_BASE}/${fx.externalId}`;
    const now = Math.floor(Date.now() / 1000);
    const raw = JSON.stringify(fx.body);

    const bad = [
      { name: "bad signature", res: await ingestPut(request, fx.externalId, fx.body, { signature: `sha256=${"0".repeat(64)}` }) },
      { name: "missing signature", res: await ingestPut(request, fx.externalId, fx.body, { omit: "signature" }) },
      { name: "missing timestamp", res: await ingestPut(request, fx.externalId, fx.body, { omit: "timestamp" }) },
      { name: "wrong secret", res: await ingestPut(request, fx.externalId, fx.body, { secret: "not-the-secret" }) },
      { name: "stale timestamp", res: await ingestPut(request, fx.externalId, fx.body, { timestamp: now - 3600 }) },
      { name: "future timestamp", res: await ingestPut(request, fx.externalId, fx.body, { timestamp: now + 3600 }) },
      // Signed for one body, a different body sent.
      {
        name: "edited body",
        res: await request.put(url, {
          data: JSON.stringify({ ...fx.body, title: "Edited in transit" }),
          headers: { "Content-Type": "application/json", "X-Travana-Timestamp": String(now), "X-Travana-Signature": sign("PUT", url, raw, now) },
        }),
      },
      // Signed for the same bytes but as another method, or for another post's path.
      { name: "PUT signed as POST", res: await ingestPut(request, fx.externalId, fx.body, { signMethod: "POST" }) },
      { name: "signature made for another externalId", res: await ingestPut(request, fx.externalId, fx.body, { signUrl: `${INGEST_BASE}/${fx.externalId}-other` }) },
      { name: "signature made for the batch path", res: await ingestPut(request, fx.externalId, fx.body, { signUrl: `${INGEST_BASE}/batch` }) },
      { name: "withdraw with a bad signature", res: await ingestDelete(request, fx.externalId, { signature: "sha256=abc" }) },
      { name: "batch with a bad signature", res: await ingestBatch(request, [{ externalId: fx.externalId, ...fx.body }], { signature: "sha256=abc" }) },
    ];
    for (const { name, res } of bad) expect(res.status(), name).toBe(401);
    // A refused call stores nothing.
    expect(await queryRows(`select id from community_posts where external_id = $1`, [fx.externalId])).toHaveLength(0);

    const created = await ingestPut(request, fx.externalId, fx.body);
    expect(created.status(), await created.text()).toBe(201);
    const first = (await created.json()) as { id: string; externalId: string; status: string };
    expect(first.externalId).toBe(fx.externalId);
    expect(first.status).toBe("active");

    const again = await ingestPut(request, fx.externalId, { ...fx.body, price: 449 });
    expect(again.status(), await again.text()).toBe(200);
    expect(((await again.json()) as { id: string }).id).toBe(first.id);
    const rows = await queryRows<{ price: string }>(`select price from community_posts where external_id = $1`, [fx.externalId]);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].price)).toBe(449);
  });

  test("an exact replay of a signed request is 401; a signature cannot be moved to another post, and a DELETE cannot be signed as a PUT", async ({ request }) => {
    const a = communityFixture();
    const b = communityFixture();
    const urlA = `${INGEST_BASE}/${a.externalId}`;
    const raw = JSON.stringify(a.body);
    const ts = freshTimestamp();
    const headers = { "Content-Type": "application/json", "X-Travana-Timestamp": String(ts), "X-Travana-Signature": sign("PUT", urlA, raw, ts) };

    const first = await request.put(urlA, { data: raw, headers });
    expect(first.status(), await first.text()).toBe(201);
    // The very same request again (same bytes, same headers) is refused, and changes nothing.
    const replay = await request.put(urlA, { data: raw, headers });
    expect(replay.status()).toBe(401);
    // The same body with a fresh timestamp is a normal re-send.
    expect((await ingestPut(request, a.externalId, a.body)).status()).toBe(200);

    // Withdraw: a replay of a captured DELETE does not withdraw a post that was brought back.
    const dts = freshTimestamp();
    const delHeaders = { "X-Travana-Timestamp": String(dts), "X-Travana-Signature": sign("DELETE", urlA, "", dts) };
    expect((await request.delete(urlA, { headers: delHeaders })).status()).toBe(204);
    expect((await request.delete(urlA, { headers: delHeaders })).status()).toBe(401);

    // A signature made for post A is no good on post B (path in the signature).
    const ts2 = freshTimestamp();
    const rawB = JSON.stringify(b.body);
    const moved = await request.put(`${INGEST_BASE}/${b.externalId}`, {
      data: rawB,
      headers: { "Content-Type": "application/json", "X-Travana-Timestamp": String(ts2), "X-Travana-Signature": sign("PUT", urlA, rawB, ts2) },
    });
    expect(moved.status()).toBe(401);
    expect(await queryRows(`select id from community_posts where external_id = $1`, [b.externalId])).toHaveLength(0);

    // A DELETE signed as a PUT (a captured PUT signature for the same path cannot withdraw the post).
    const fresh = communityFixture();
    await createCommunityPost(request, fresh);
    const urlF = `${INGEST_BASE}/${fresh.externalId}`;
    const asPut = await request.delete(urlF, { headers: { "X-Travana-Timestamp": String(freshTimestamp()), "X-Travana-Signature": "" } });
    expect(asPut.status()).toBe(401);
    const ts3 = freshTimestamp();
    const wrong = await request.delete(urlF, { headers: { "X-Travana-Timestamp": String(ts3), "X-Travana-Signature": sign("PUT", urlF, "", ts3) } });
    expect(wrong.status()).toBe(401);
    const [row] = await queryRows<{ status: string }>(`select status from community_posts where external_id = $1`, [fresh.externalId]);
    expect(row.status).toBe("active");
  });

  test("a withdrawn post stays withdrawn for a PUT not newer than the withdrawal, and comes back for a newer or undated PUT", async ({ request }) => {
    const fx = communityFixture();
    const id = await createCommunityPost(request, fx);
    const statusOf = async () => (await queryRows<{ status: string }>(`select status from community_posts where id = $1`, [id]))[0].status;

    expect((await ingestDelete(request, fx.externalId)).status()).toBe(204);
    expect(await statusOf()).toBe("withdrawn");

    // A late retry of an old delivery (source time before the withdrawal) is ignored.
    const old = await ingestPut(request, fx.externalId, { ...fx.body, price: 111, sourceUpdatedAt: new Date(Date.now() - 3_600_000).toISOString() });
    expect(old.status(), await old.text()).toBe(200);
    expect(((await old.json()) as { status: string }).status).toBe("withdrawn");
    expect(await statusOf()).toBe("withdrawn");
    const [unchanged] = await queryRows<{ price: string }>(`select price from community_posts where id = $1`, [id]);
    expect(Number(unchanged.price)).toBe(499);

    // A newer delivery revives it with the new content.
    const newer = await ingestPut(request, fx.externalId, { ...fx.body, price: 555, sourceUpdatedAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect(newer.status(), await newer.text()).toBe(200);
    expect(await statusOf()).toBe("active");
    const [revived] = await queryRows<{ price: string }>(`select price from community_posts where id = $1`, [id]);
    expect(Number(revived.price)).toBe(555);

    // An undated delivery also revives a withdrawn post.
    expect((await ingestDelete(request, fx.externalId)).status()).toBe(204);
    expect(await statusOf()).toBe("withdrawn");
    const undated = await ingestPut(request, fx.externalId, fx.body);
    expect(undated.status(), await undated.text()).toBe(200);
    expect(await statusOf()).toBe("active");
  });

  test("a body that fails validation is a 400 even when signed; a signed withdraw is 204 and a signed batch answers per item", async ({ request }) => {
    const fx = communityFixture();
    // No title.
    const noTitle = await ingestPut(request, fx.externalId, { ...fx.body, title: "" });
    expect(noTitle.status()).toBe(400);
    // A travel date that is not a date.
    const badDate = await ingestPut(request, fx.externalId, { ...fx.body, travelDate: "2027-13-45" });
    expect(badDate.status()).toBe(400);

    const ok = communityFixture();
    const batch = await ingestBatch(request, [
      { externalId: ok.externalId, ...ok.body },
      { externalId: `${ok.externalId}-bad`, ...ok.body, title: "" },
    ]);
    expect(batch.status(), await batch.text()).toBe(200);
    const { results } = (await batch.json()) as { results: unknown[] };
    expect(results).toHaveLength(2);
    expect(await queryRows(`select id from community_posts where external_id = $1`, [ok.externalId])).toHaveLength(1);
    expect(await queryRows(`select id from community_posts where external_id = $1`, [`${ok.externalId}-bad`])).toHaveLength(0);

    const del = await ingestDelete(request, ok.externalId);
    expect(del.status()).toBe(204);
    const [row] = await queryRows<{ status: string }>(`select status from community_posts where external_id = $1`, [ok.externalId]);
    expect(row.status).toBe("withdrawn");
  });
});

test.describe("community posts: staff feed", () => {
  test("an agent adds two deals at once: each card shows its own Adding… loader, the other card's Add stays clickable, and both end as Added", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const token = `E2E Twin ${Date.now().toString(36)}`;
    const a = communityFixture({ title: `${token} A` });
    const b = communityFixture({ title: `${token} B` });
    const idA = await createCommunityPost(request, a);
    const idB = await createCommunityPost(request, b);
    // Hold each add for a moment (on this test server only) so both are in flight together.
    await page.route("**/api/v2/community-posts/*/add-to-social", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await signIn(page, agency.agentEmail);
    await searchFeed(page, token);
    const addA = page.getByTestId(`button-add-to-social-${idA}`);
    const addB = page.getByTestId(`button-add-to-social-${idB}`);
    await expect(addA).toBeEnabled();
    await expect(addB).toBeEnabled();

    await addA.click();
    await expect(addA).toHaveText("Adding…");
    await expect(addA).toBeDisabled();
    // The other deal is not blocked by the first add.
    await expect(addB).toBeEnabled();
    await addB.click();
    await expect(addB).toHaveText("Adding…");

    await expect(page.getByTestId(`link-open-added-${idA}`)).toContainText("Added ✓", { timeout: 30_000 });
    await expect(page.getByTestId(`link-open-added-${idB}`)).toContainText("Added ✓", { timeout: 30_000 });
    await expect(page).toHaveURL(/\/community-posts/);
    for (const id of [idA, idB]) {
      expect(await queryRows(`select id from travel_deal where community_post_id = $1 and org_id = $2`, [id, agency.orgId])).toHaveLength(1);
    }
  });

  test("an agent adds a deal: they stay on Community Posts with a toast and the card reads Added, the copy is a free social quote with no client and a generated post, and the card then reads Added · Open", { tag: "@smoke" }, async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const fx = communityFixture();
    const id = await createCommunityPost(request, fx);
    await fakeOnlySocials(page);
    await signIn(page, agency.agentEmail);

    await searchFeed(page, fx.title);
    await expect(page.getByTestId(`card-community-post-${id}`)).toBeVisible();
    await expect(page.getByTestId(`text-title-${id}`)).toHaveText(fx.title);
    await expect(page.getByTestId(`badge-price-${id}`)).toHaveText("£499");
    await expect(page.getByTestId(`button-add-to-social-${id}`)).toHaveText("Add to Social Posts");
    await expect(page.getByTestId(`link-open-added-${id}`)).toHaveCount(0);

    // The new ids come from the add answer.
    const addAnswer = page.waitForResponse((r) => r.url().includes(`/community-posts/${id}/add-to-social`) && r.request().method() === "POST");
    await page.getByTestId(`button-add-to-social-${id}`).click();
    const answered = ((await (await addAnswer).json()) as { data: { postId: string; quoteId: string | null; alreadyAdded: boolean } }).data;
    const { postId } = answered;
    const quoteId = answered.quoteId ?? "";
    expect(postId).not.toBe("");
    expect(quoteId).not.toBe("");
    expect(answered.alreadyAdded).toBe(false);
    // The user stays on Community Posts: a toast says it was added and the card turns to Added.
    await expect(page).toHaveURL(/\/community-posts/);
    await expectToast(page, ADDED_TOAST);
    await expect(page.getByTestId("dialog-social-post-preview")).toHaveCount(0);
    const addedLink = page.getByTestId(`link-open-added-${id}`);
    await expect(addedLink).toContainText("Added ✓");
    await expect(page.getByTestId(`button-add-to-social-${id}`)).toHaveCount(0);
    expect(await addedLink.getAttribute("href")).toBe(`/social-posts?scheduleQuote=${quoteId}`);

    // The copy: a social (free) quote with no client, in the agent's shop, and its generated post stamped with the community post.
    const [row] = await queryRows<{ quote_id: string | null; org_id: string; branch_id: string; post: string; community_post_id: string; created_by: string }>(
      `select quote_id, org_id, branch_id, post, community_post_id, created_by from travel_deal where id = $1`,
      [postId],
    );
    expect(row.quote_id).toBe(quoteId);
    expect(row.org_id).toBe(agency.orgId);
    expect(row.branch_id).toBe(agency.branchId);
    expect(row.community_post_id).toBe(id);
    expect(row.created_by).toBe(agency.agentId);
    expect(row.post.trim().length).toBeGreaterThan(0);
    const [q] = await queryRows<{ isFreeQuote: boolean; client_id: string | null; transaction_status: string; travel_date: string; adult: number; quote_ref: string | null; main_tour_operator_id: string | null; sales_price: string; holiday_type: string }>(
      `select q."isFreeQuote", t.client_id, t.status as transaction_status, q.travel_date, q.adult, q.quote_ref, q.main_tour_operator_id, q.sales_price, pt.name as holiday_type
         from quote_table q join transaction t on t.id = q.transaction_id join package_type_table pt on pt.id = q.holiday_type_id where q.id = $1`,
      [quoteId],
    );
    expect(q.isFreeQuote).toBe(true);
    expect(q.client_id).toBeNull(); // a social quote has no client
    expect(q.travel_date).toBe(fx.body.travelDate);
    expect(q.holiday_type).toBe("Package Holiday");
    expect(q.adult).toBe(2);
    expect(Number(q.sales_price)).toBe(998); // £499 per person x 2 adults
    expect(q.quote_ref).toBe(fx.body.dealUrl);
    expect(q.main_tour_operator_id).not.toBeNull(); // the agency's linked operator, resolved by name
    expect((await quoteDetail(page, quoteId)).communitySourceWarning).toBeNull();

    // On the board it is a normal quote card (not a General post card), with no source warning.
    await page.goto("/social-posts");
    await expect(page.getByTestId(`card-social-post-${quoteId}`)).toBeVisible();
    await expect(page.getByTestId(`badge-general-post-${postId}`)).toHaveCount(0);
    await expect(page.getByTestId(`warning-community-source-${quoteId}`)).toHaveCount(0);

    // Back on the feed the card reads Added · Open and the link goes to the quote's editor.
    await searchFeed(page, fx.title);
    const added = page.getByTestId(`link-open-added-${id}`);
    await expect(added).toContainText("Added ✓");
    await expect(page.getByTestId(`button-add-to-social-${id}`)).toHaveCount(0);
    expect((await feedSearch(page.request, fx.title))[0].addedQuoteId).toBe(quoteId);

    // Adding again through the API answers with the same post and creates no second copy.
    const repeat = await apiAdd(page.request, id);
    expect(repeat.alreadyAdded).toBe(true);
    expect(repeat.postId).toBe(postId);
    expect(await queryRows(`select id from travel_deal where community_post_id = $1 and org_id = $2`, [id, agency.orgId])).toHaveLength(1);

    // Following Added ✓ goes to the quote's editor on Social Posts; the deep link is used once and taken off the address.
    await searchFeed(page, fx.title);
    await page.getByTestId(`link-open-added-${id}`).click();
    await expect(page).toHaveURL(/\/social-posts/);
    await expect(page.getByTestId("dialog-social-post-preview")).toBeVisible({ timeout: 30_000 });
    // A normal quote's editor: not the General post one.
    await expect(page.getByTestId("badge-general-post")).toHaveCount(0);
    await expect(page).toHaveURL(/\/social-posts$/);
    expect(new URL(page.url()).searchParams.has("scheduleQuote")).toBe(false);
    await expect(page.getByTestId("editor-post-content")).not.toHaveText("");
  });

  test("View details opens a popup with the deal's hotel, board, nights, price and flights as names; empty sections are absent; no commission; Add from the popup keeps the agent on the page", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const fx = communityFixture();
    const id = await createCommunityPost(request, fx);
    const ref = await getReferenceIds();
    // A Deal finder's post carries its quote form: catalogue ids the popup must show as names, and a commission it must never show.
    const form = {
      packageType: ref.packageType, tourOperatorId: ref.operator, accommodationId: ref.accommodation, boardBasisId: ref.boardBasis2, roomType: "",
      nights: 7, passengersAdults: 2, passengersChildren: 1, passengersInfants: 0, transferType: "Private", flightMeals: "Yes", commission: 321, discount: 77,
      outboundDepartAirportId: ref.airport, outboundArriveAirportId: ref.airport2, outboundDepartDate: fx.body.travelDate, outboundDepartTime: "06:30", outboundArriveTime: "10:05", outboundFlightNumber: "LS123",
      inboundDepartAirportId: ref.airport2, inboundArriveAirportId: ref.airport, inboundDepartTime: "11:15", inboundArriveTime: "14:50",
    };
    // Two photos on this server only (a missing file is fine: the strip's size is what is checked).
    const photos = [{ url: "/e2e-photo-missing-1.png" }, { url: "/e2e-photo-missing-2.png" }];
    await queryRows(`update community_posts set form_values = $1::jsonb, images = $2::jsonb where id = $3`, [JSON.stringify(form), JSON.stringify(photos), id]);
    await signIn(page, agency.agentEmail);

    await searchFeed(page, fx.title);
    await expect(page.getByTestId(`card-community-post-${id}`)).toBeVisible();
    await expect(page.getByTestId("dialog-community-post-details")).toHaveCount(0);
    await page.getByTestId(`button-view-details-${id}`).click();
    const dialog = page.getByTestId("dialog-community-post-details");
    await expect(dialog).toBeVisible();
    // The photo strip keeps its full height (it used to be squashed to a sliver by the scrolling body).
    const strip = dialog.getByTestId("strip-details-photos");
    await expect(strip.getByRole("button")).toHaveCount(2);
    expect((await strip.getByRole("button").first().boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(80);
    await expect(dialog.getByTestId("text-details-hotel")).toHaveText(REF.accommodation);
    await expect(dialog.getByTestId("text-details-destination")).toHaveText(`${REF.resort}, Majorca`);
    await expect(dialog.getByTestId("text-details-country")).toHaveText("Spain");
    // The form's board (Half Board) wins over the card's plain text (All Inclusive): ids are resolved on the server.
    await expect(dialog.getByTestId("text-details-board")).toHaveText("Half Board");
    await expect(dialog.getByTestId("text-details-nights")).toHaveText("7");
    await expect(dialog.getByTestId("text-details-operator")).toHaveText(REF.operator);
    await expect(dialog.getByTestId("text-details-travellers")).toHaveText("2 adults, 1 child");
    await expect(dialog.getByTestId("text-details-price")).toHaveText("£499");
    const flights = dialog.getByTestId("section-details-flights");
    await expect(flights).toBeVisible();
    await expect(flights).toContainText(REF.airport.code);
    await expect(flights).toContainText(REF.airport2.name);
    await expect(flights).toContainText("LS123");
    await expect(flights).toContainText("06:30");
    // Sections this deal has no data for are not drawn, and nothing agency-private is shown.
    await expect(dialog.getByTestId("section-details-cruise")).toHaveCount(0);
    await expect(dialog.getByTestId("section-details-lodge")).toHaveCount(0);
    await expect(dialog).not.toContainText(/commission/i);
    await expect(dialog).not.toContainText("321");
    expect(await dialog.getByTestId("link-details-source").getAttribute("href")).toBe(fx.body.dealUrl);

    // Add from the popup: the agent stays on the page, the popup stays open and its button flips to Added.
    await expect(dialog.getByTestId(`button-details-add-${id}`)).toHaveText("Add to Social Posts");
    await dialog.getByTestId(`button-details-add-${id}`).click();
    await expectToast(page, ADDED_TOAST);
    await expect(page).toHaveURL(/\/community-posts/);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId(`link-details-open-added-${id}`)).toContainText("Added ✓");
    await expect(dialog.getByTestId(`button-details-add-${id}`)).toHaveCount(0);
    expect(await queryRows(`select id from travel_deal where community_post_id = $1 and org_id = $2`, [id, agency.orgId])).toHaveLength(1);
    // Close with the X (Escape would first close the "Added" toast, which is the top layer while it shows).
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId(`link-open-added-${id}`)).toContainText("Added ✓");
  });

  test("View details of a scraped deal (no saved form) shows only its plain columns: hotel, board, nights, flying from, price; no flights, cruise or lodge section; the title also opens it", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const fx = communityFixture();
    const id = await createCommunityPost(request, fx);
    await signIn(page, agency.agentEmail);
    await searchFeed(page, fx.title);
    await page.getByTestId(`text-title-${id}`).getByRole("button").click();
    const dialog = page.getByTestId("dialog-community-post-details");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("text-details-hotel")).toHaveText("Hotel Playa Azul");
    await expect(dialog.getByTestId("text-details-board")).toHaveText("All Inclusive");
    await expect(dialog.getByTestId("text-details-nights")).toHaveText("7");
    await expect(dialog.getByTestId("text-details-flying-from")).toHaveText("NCL");
    await expect(dialog.getByTestId("text-details-price")).toHaveText("£499");
    await expect(dialog.getByTestId("section-details-flights")).toHaveCount(0);
    await expect(dialog.getByTestId("section-details-cruise")).toHaveCount(0);
    await expect(dialog.getByTestId("section-details-lodge")).toHaveCount(0);
    await expect(dialog.getByTestId("text-details-travellers")).toHaveCount(0);
    await expect(dialog.getByTestId("link-details-source")).toBeVisible();
  });

  test("the first API add reports a new post and a repeat reports alreadyAdded with the same id", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const id = await createCommunityPost(request, communityFixture());
    await signIn(page, agency.agentEmail);
    const first = await apiAdd(page.request, id);
    expect(first.alreadyAdded).toBe(false);
    expect(typeof first.generationFailed).toBe("boolean");
    expect(first.quoteId).not.toBeNull();
    expect(Array.isArray(first.warnings)).toBe(true);
    const second = await apiAdd(page.request, id);
    expect(second.alreadyAdded).toBe(true);
    expect(second.postId).toBe(first.postId);
    expect(second.quoteId).toBe(first.quoteId);
    expect(second.generationFailed).toBe(false);
  });

  test("once per shop: another shop of the same agency adds its own copy and does not see the first shop's as Added; a second agency does not either", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const shop2 = await makeSecondBranch(agency.orgId);
    const agent2 = await seedMember({ orgId: agency.orgId, branchId: shop2.id, orgRole: "agent", firstName: "Bea", lastName: "Other" });
    const other = await seedDealsAgency();
    const fx = communityFixture();
    const id = await createCommunityPost(request, fx);

    // Shop 1 adds.
    await signIn(page, agency.agentEmail);
    const first = await apiAdd(page.request, id);
    expect((await feedSearch(page.request, fx.title))[0].addedPostId).toBe(first.postId);

    // Shop 2, same agency: sees the deal as not added, on the screen too, and gets its own copy.
    await signIn(page, agent2.email);
    expect((await feedSearch(page.request, fx.title))[0].addedPostId).toBeNull();
    await searchFeed(page, fx.title);
    await expect(page.getByTestId(`button-add-to-social-${id}`)).toBeVisible();
    await expect(page.getByTestId(`link-open-added-${id}`)).toHaveCount(0);
    const second = await apiAdd(page.request, id);
    expect(second.alreadyAdded).toBe(false);
    expect(second.postId).not.toBe(first.postId);
    expect((await feedSearch(page.request, fx.title))[0].addedPostId).toBe(second.postId);
    // Shop 2 cannot open shop 1's copy.
    expect(second.quoteId).not.toBe(first.quoteId);
    const peek = await page.request.get(`/api/v2/quotes/free/${first.quoteId}`);
    expect(peek.status()).toBe(404);

    // Shop 1 still sees only its own.
    await signIn(page, agency.agentEmail);
    expect((await feedSearch(page.request, fx.title))[0].addedPostId).toBe(first.postId);

    // A second agency sees it as not added and gets a third copy.
    await signIn(page, other.agentEmail);
    expect((await feedSearch(page.request, fx.title))[0].addedPostId).toBeNull();
    const third = await apiAdd(page.request, id);
    expect(third.alreadyAdded).toBe(false);
    expect(new Set([first.postId, second.postId, third.postId]).size).toBe(3);
    const copies = await queryRows<{ n: string }>(`select count(*)::text as n from travel_deal where community_post_id = $1`, [id]);
    expect(copies[0].n).toBe("3");
  });

  test("removing the copied draft puts the card back to Add; each shop is its own, even for an agency owner", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const shop2 = await makeSecondBranch(agency.orgId);
    const agent2 = await seedMember({ orgId: agency.orgId, branchId: shop2.id, orgRole: "agent", firstName: "Cal", lastName: "Other" });
    const fx = communityFixture();
    const id = await createCommunityPost(request, fx);
    await fakeOnlySocials(page);

    // Shop 2 adds first. The owner (shop 1) still sees it as not added and adds their own: Added is per shop for every role.
    await signIn(page, agent2.email);
    const shop2Copy = await apiAdd(page.request, id);
    await signIn(page, agency.adminEmail);
    expect((await feedSearch(page.request, fx.title))[0].addedPostId).toBeNull();
    await searchFeed(page, fx.title);
    await page.getByTestId(`button-add-to-social-${id}`).click();
    await expect(page.getByTestId(`link-open-added-${id}`)).toContainText("Added ✓");
    await expect(page).toHaveURL(/\/community-posts/);
    const copies = await queryRows<{ id: string; branch_id: string; quote_id: string }>(`select id, branch_id, quote_id from travel_deal where community_post_id = $1 and org_id = $2`, [id, agency.orgId]);
    expect(copies).toHaveLength(2);
    const own = copies.find((c) => c.branch_id === agency.branchId);
    expect(own).toBeDefined();
    const ownId = own?.id ?? "";
    const ownQuoteId = own?.quote_id ?? "";
    expect(ownId).not.toBe(shop2Copy.postId);
    expect(ownQuoteId).not.toBe(shop2Copy.quoteId);

    // Delete the owner's quote (a normal quote delete). The shop's slot is freed.
    const del = await page.request.delete(`/api/v2/quotes/${ownQuoteId}`);
    expect(del.status(), await del.text()).toBeLessThan(300);
    await page.goto("/social-posts");
    await expect(page.getByTestId(`card-social-post-${ownQuoteId}`)).toHaveCount(0);

    // The feed offers Add again, not "Added · Open"; the other shop is untouched.
    await searchFeed(page, fx.title);
    await expect(page.getByTestId(`button-add-to-social-${id}`)).toBeVisible();
    await expect(page.getByTestId(`link-open-added-${id}`)).toHaveCount(0);
    await signIn(page, agent2.email);
    expect((await feedSearch(page.request, fx.title))[0].addedPostId).toBe(shop2Copy.postId);
    // And the owner can add it again as a new quote.
    await signIn(page, agency.adminEmail);
    const again = await apiAdd(page.request, id);
    expect(again.alreadyAdded).toBe(false);
    expect(again.postId).not.toBe(ownId);
    expect(again.quoteId).not.toBe(ownQuoteId);
    expect(again.quoteId).not.toBeNull();
    // Exactly one live copy per shop again: the old deal row no longer holds the slot.
    const live = await queryRows<{ branch_id: string }>(`select branch_id from travel_deal where community_post_id = $1 and org_id = $2`, [id, agency.orgId]);
    expect(live).toHaveLength(2);
  });

  test("a changed source shows the warning on the copy (card and editor); a withdrawn source shows the withdrawn warning and leaves the feed", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const fx = communityFixture();
    const id = await createCommunityPost(request, fx);
    await fakeOnlySocials(page);
    await signIn(page, agency.agentEmail);
    const { quoteId } = await apiAdd(page.request, id);
    expect((await quoteDetail(page, quoteId)).communitySourceWarning).toBeNull();

    // Sending the same content again is not a change.
    expect((await ingestPut(request, fx.externalId, fx.body)).status()).toBe(200);
    expect((await quoteDetail(page, quoteId)).communitySourceWarning).toBeNull();

    // A real change (the price dropped) after the copy was made.
    await page.waitForTimeout(1100);
    const changed = await ingestPut(request, fx.externalId, { ...fx.body, price: 399, sourceUpdatedAt: new Date().toISOString() });
    expect(changed.status(), await changed.text()).toBe(200);
    expect((await quoteDetail(page, quoteId)).communitySourceWarning).toBe("changed");
    // The warning is on the quote's card.
    await page.goto("/social-posts");
    await expect(page.getByTestId(`warning-community-source-${quoteId}`)).toHaveText("Source deal changed since you added it");

    // Withdrawn: the warning changes, the deal leaves the feed, and the copy stays.
    expect((await ingestDelete(request, fx.externalId)).status()).toBe(204);
    expect((await quoteDetail(page, quoteId)).communitySourceWarning).toBe("withdrawn");
    expect(await feedSearch(page.request, fx.title)).toHaveLength(0);
    await page.goto("/social-posts");
    await expect(page.getByTestId(`warning-community-source-${quoteId}`)).toHaveText("Source deal withdrawn");
    await searchFeed(page, fx.title);
    await expect(page.getByTestId(`card-community-post-${id}`)).toHaveCount(0);
    // A withdrawn deal cannot be added by another shop either.
    const shop2 = await makeSecondBranch(agency.orgId);
    const agent2 = await seedMember({ orgId: agency.orgId, branchId: shop2.id, orgRole: "agent" });
    await signIn(page, agent2.email);
    const refused = await page.request.post(`/api/v2/community-posts/${id}/add-to-social`);
    expect(refused.status()).toBe(404);
  });

  test("a deal whose travel date has passed is not in the feed; today and an undated deal are", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const past = communityFixture({ travelDate: travelDateIn(-1) });
    const today = communityFixture({ travelDate: travelDateIn(0) });
    const undated = communityFixture({ travelDate: undefined });
    const pastId = await createCommunityPost(request, past);
    const todayId = await createCommunityPost(request, today);
    const undatedId = await createCommunityPost(request, undated);
    await signIn(page, agency.agentEmail);

    expect(await feedSearch(page.request, past.title)).toHaveLength(0);
    expect((await feedSearch(page.request, today.title)).map((p) => p.id)).toEqual([todayId]);
    expect((await feedSearch(page.request, undated.title)).map((p) => p.id)).toEqual([undatedId]);
    // Not reachable by id or addable either.
    expect((await page.request.get(`/api/v2/community-posts/${pastId}`)).status()).toBe(404);
    expect((await page.request.post(`/api/v2/community-posts/${pastId}/add-to-social`)).status()).toBe(404);

    await searchFeed(page, past.title);
    await expect(page.getByTestId("empty-community-posts")).toBeVisible();
    await expect(page.getByTestId(`card-community-post-${pastId}`)).toHaveCount(0);
    await searchFeed(page, today.title);
    await expect(page.getByTestId(`card-community-post-${todayId}`)).toBeVisible();
  });

  test("an undated deal cannot be added: the button is disabled with 'No travel date' and the API answers 422; a deal priced in another currency is 422 too; nothing is created", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const undated = communityFixture({ travelDate: undefined });
    const euro = communityFixture({ currency: "EUR" });
    const undatedId = await createCommunityPost(request, undated);
    const euroId = await createCommunityPost(request, euro);
    await signIn(page, agency.agentEmail);

    await searchFeed(page, undated.title);
    const button = page.getByTestId(`button-add-to-social-${undatedId}`);
    await expect(button).toBeDisabled();
    await expect(button).toHaveText("No travel date");

    const noDate = await page.request.post(`/api/v2/community-posts/${undatedId}/add-to-social`);
    expect(noDate.status(), await noDate.text()).toBe(422);
    const wrongCurrency = await page.request.post(`/api/v2/community-posts/${euroId}/add-to-social`);
    expect(wrongCurrency.status(), await wrongCurrency.text()).toBe(422);
    expect(await queryRows(`select id from travel_deal where community_post_id = any($1)`, [[undatedId, euroId]])).toHaveLength(0);
    expect(await queryRows(`select q.id from quote_table q join transaction t on t.id = q.transaction_id where t.org_id = $1 and q."isFreeQuote" = true`, [agency.orgId])).toHaveLength(0);
  });

  test("a tour operator the agency has not linked: an agent gets the operator blank plus a warning, a shop manager gets it linked automatically", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const fx = communityFixture({ tourOperator: REF.unlinkedOperator });
    const id = await createCommunityPost(request, fx);
    const [operator] = await queryRows<{ id: string }>(`select id from tour_operator_table where name = $1`, [REF.unlinkedOperator]);
    const links = () => queryRows(`select 1 from org_tour_operator where org_id = $1 and tour_operator_id = $2`, [agency.orgId, operator.id]);
    const quoteOperator = async (quoteId: string | null) =>
      (await queryRows<{ main_tour_operator_id: string | null }>(`select main_tour_operator_id from quote_table where id = $1`, [quoteId]))[0].main_tour_operator_id;

    // Agent: no 400, a blank operator, a warning, and the agency's operators are untouched.
    await signIn(page, agency.agentEmail);
    const agentAdd = await apiAdd(page.request, id);
    expect(agentAdd.alreadyAdded).toBe(false);
    expect(agentAdd.warnings.join(" ")).toMatch(/tour operator/i);
    expect(await quoteOperator(agentAdd.quoteId)).toBeNull();
    expect(await links()).toHaveLength(0);

    // A shop manager in another shop (its own slot) may write operators: the operator is linked and used.
    const shop2 = await makeSecondBranch(agency.orgId);
    const manager = await seedMember({ orgId: agency.orgId, branchId: shop2.id, orgRole: "branch_manager" });
    await signIn(page, manager.email);
    const adminAdd = await apiAdd(page.request, id);
    expect(adminAdd.alreadyAdded).toBe(false);
    expect(adminAdd.quoteId).not.toBe(agentAdd.quoteId);
    expect(await links()).toHaveLength(1);
    expect(await quoteOperator(adminAdd.quoteId)).toBe(operator.id);
  });

  test("a copy made from a community deal never appears on the public website deals list", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const fx = communityFixture();
    const id = await createCommunityPost(request, fx);
    await signIn(page, agency.agentEmail);
    const { quoteId } = await apiAdd(page.request, id);
    expect(quoteId).not.toBeNull();
    // The public endpoints need no sign-in.
    const byId = await request.get(`/api/public/website/deals/${quoteId}`);
    expect(byId.status(), await byId.text()).toBe(404);
    const list = await request.get("/api/public/website/deals?limit=50");
    expect(list.status(), await list.text()).toBe(200);
    expect(await list.text()).not.toContain(quoteId ?? "no-quote");
    const latest = await request.get("/api/public/website/deals/latest?limit=20");
    expect(await latest.text()).not.toContain(quoteId ?? "no-quote");
  });
});

/** The cards on screen, as post ids, in page order. */
const cardIds = (page: Page) =>
  page.locator('[data-testid^="card-community-post-"]').evaluateAll((els) => els.map((e) => (e.getAttribute("data-testid") ?? "").replace("card-community-post-", "")));

interface Board {
  token: string;
  a: string;
  b: string;
  c: string;
  d: string;
  e: string;
  titles: Record<"a" | "b" | "c" | "d" | "e", string>;
}

/**
 * Five posts whose titles all carry one unique token, so a search for the token shows only these (the feed is shared by every spec):
 *   A Spain / Majorca, All Inclusive, £250 pp, from NCL, Families, hook "Price drop", a caption, departs in 30 days
 *   B Greece / Crete, Half Board, £900 total (= £450 pp), from MAN, Couples, departs in 90 days
 *   C Barbados, All Inclusive, £1,500 pp, no airport, Adults only, departs in 20 days
 *   D USA / Orlando, Room Only, £800 pp, from NCL, no "who", departs in 45 days
 *   E Spain but a Cruise holiday type (the type tile follows the holiday type, not the country), Bed and Breakfast, £600 pp, departs in 60 days
 * They are created oldest to newest in the order A, B, C, D, E.
 */
async function seedBoard(request: APIRequestContext): Promise<Board> {
  const token = unique("bd").replace(/[^a-z0-9]/gi, "");
  const titles = { a: `${token} Sunny Majorca Week`, b: `${token} Crete Escape`, c: `${token} Barbados Beach`, d: `${token} Orlando Parks`, e: `${token} Med Cruise` };
  const mk = (title: string, over: Partial<IngestBody>) => communityFixture({ title, ...over });
  const fixtures = {
    a: mk(titles.a, { country: "Spain", destination: "Majorca", boardBasis: "All Inclusive", price: 250, priceBasis: "pp", departureAirport: "NCL", whoFor: "Families", hook: "Price drop", caption: "Sunny family week by the sea", travelDate: travelDateIn(30) }),
    b: mk(titles.b, { country: "Greece", destination: "Crete", boardBasis: "Half Board", price: 900, priceBasis: "total", departureAirport: "MAN", whoFor: "Couples", travelDate: travelDateIn(90) }),
    c: mk(titles.c, { country: "Barbados", destination: "Barbados", boardBasis: "All Inclusive", price: 1500, priceBasis: "pp", departureAirport: undefined, whoFor: "Adults only", travelDate: travelDateIn(20) }),
    d: mk(titles.d, { country: "United States", destination: "Orlando", boardBasis: "Room Only", price: 800, priceBasis: "pp", departureAirport: "NCL", travelDate: travelDateIn(45) }),
    e: mk(titles.e, { country: "Spain", destination: "Palma", boardBasis: "Bed and Breakfast", price: 600, priceBasis: "pp", holidayType: "Cruise Package", travelDate: travelDateIn(60) }),
  };
  const ids = {
    a: await createCommunityPost(request, fixtures.a),
    b: await createCommunityPost(request, fixtures.b),
    c: await createCommunityPost(request, fixtures.c),
    d: await createCommunityPost(request, fixtures.d),
    e: await createCommunityPost(request, fixtures.e),
  };
  return { token, ...ids, titles };
}

test.describe("community posts: the board", () => {
  test("hero, When tabs, type tiles and card content come from the real posts; an agency card has Add to Social Posts and no Edit", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const b = await seedBoard(request);
    await signIn(page, agency.agentEmail);
    await page.goto(`/community-posts?q=${b.token}`);

    // Hero: the sentence is "N holiday posts · M new today" and the tabs carry counts (all five were received today).
    await expect(page.getByTestId("text-community-title")).toHaveText("Community posts");
    await expect(page.getByTestId("text-community-counts")).toContainText(/holiday posts? · \d+ new today/);
    await expect(page.getByTestId("text-result-count")).toHaveText("5 posts");
    for (const [tab, count] of [["today", "5"], ["yesterday", "0"], ["week", "5"], ["all", "5"]] as const) {
      await expect(page.getByTestId(`tab-when-${tab}`), tab).toContainText(count);
    }
    await expect(page.getByTestId("tab-when-all")).toHaveAttribute("aria-selected", "true");

    // Type tiles: counts follow the country, and a Cruise holiday type beats the country.
    await expect(page.getByTestId("tile-region-all")).toContainText("5 posts");
    await expect(page.getByTestId("tile-region-med")).toContainText("2 posts"); // A (Spain) and B (Greece); E is a cruise
    await expect(page.getByTestId("tile-region-car")).toContainText("1 post");
    await expect(page.getByTestId("tile-region-usa")).toContainText("1 post");
    await expect(page.getByTestId("tile-region-uae")).toContainText("0 posts");
    await expect(page.getByTestId("tile-region-cruise")).toContainText("1 post");

    // Card A: type badge, New badge, destination, price per person, Travana deals as poster, hook + title, caption and fact chips.
    const a = page.getByTestId(`card-community-post-${b.a}`);
    await expect(a).toContainText("Majorca");
    await expect(page.getByTestId(`badge-type-${b.a}`)).toHaveText("Mediterranean");
    await expect(page.getByTestId(`badge-new-${b.a}`)).toBeVisible();
    await expect(page.getByTestId(`badge-price-${b.a}`)).toHaveText("£250");
    await expect(a).toContainText("per person");
    await expect(page.getByTestId(`text-poster-${b.a}`)).toHaveText("Travana deals");
    await expect(page.getByTestId(`text-title-${b.a}`)).toHaveText(`Price drop: ${b.titles.a}`);
    await expect(a).toContainText("Sunny family week by the sea");
    for (const fact of ["7 nights", "All Inclusive", "From NCL", "Families"]) await expect(a, fact).toContainText(fact);
    await expect(a).toContainText(/\d{1,2} [A-Z][a-z]{2} \d{4}/); // the travel date chip
    // A "total" price is halved (two adults); no airport reads "No flights"; a Cruise holiday type is the Cruises type.
    await expect(page.getByTestId(`badge-price-${b.b}`)).toHaveText("£450");
    await expect(page.getByTestId(`card-community-post-${b.c}`)).toContainText("No flights");
    await expect(page.getByTestId(`badge-type-${b.c}`)).toHaveText("Caribbean");
    await expect(page.getByTestId(`badge-type-${b.d}`)).toHaveText("USA");
    await expect(page.getByTestId(`badge-type-${b.e}`)).toHaveText("Cruises");
    // The title has no hook prefix when there is no hook.
    await expect(page.getByTestId(`text-title-${b.b}`)).toHaveText(b.titles.b);

    // An agency: Add to Social Posts, never Edit or Remove.
    await expect(page.getByTestId(`button-add-to-social-${b.a}`)).toHaveText("Add to Social Posts");
    await expect(page.locator('[data-testid^="button-edit-deal-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="button-remove-deal-"]')).toHaveCount(0);
  });

  test("a post received yesterday moves between the When tabs", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const b = await seedBoard(request);
    await queryRows(`update community_posts set created_at = created_at - interval '1 day' where id = $1`, [b.b]);
    await signIn(page, agency.agentEmail);
    await page.goto(`/community-posts?q=${b.token}`);
    await expect(page.getByTestId("tab-when-today")).toContainText("4");
    await expect(page.getByTestId("tab-when-yesterday")).toContainText("1");
    await expect(page.getByTestId("tab-when-all")).toContainText("5");

    await page.getByTestId("tab-when-yesterday").click();
    await expect(page.getByTestId("text-result-count")).toHaveText("1 post");
    expect(await cardIds(page)).toEqual([b.b]);
    await expect(page.getByTestId("pill-when-yesterday")).toBeVisible();
    await expect(page.getByTestId(`badge-new-${b.b}`)).toHaveCount(0); // not received today

    await page.getByTestId("tab-when-today").click();
    await expect(page.getByTestId("text-result-count")).toHaveText("4 posts");
    expect(await cardIds(page)).not.toContain(b.b);
    // The pill removes the date filter.
    await page.getByTestId("pill-when-today").click();
    await expect(page.getByTestId("text-result-count")).toHaveText("5 posts");
  });

  test("a type tile filters, a facet checkbox shows counts that follow the other filters, and pills remove filters", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const b = await seedBoard(request);
    await signIn(page, agency.agentEmail);
    await page.goto(`/community-posts?q=${b.token}`);
    await expect(page.getByTestId("text-result-count")).toHaveText("5 posts");

    // Tile: Mediterranean shows A and B only, with its pill.
    await page.getByTestId("tile-region-med").click();
    await expect(page.getByTestId("text-result-count")).toHaveText("2 posts");
    expect((await cardIds(page)).sort()).toEqual([b.a, b.b].sort());
    await expect(page.getByTestId("pill-regions-med")).toBeVisible();
    // The destination list now offers only this type's places.
    await expect(page.getByTestId("filter-dest-Majorca")).toBeVisible();
    await expect(page.getByTestId("filter-dest-Crete")).toBeVisible();
    await expect(page.getByTestId("filter-dest-Orlando")).toHaveCount(0);
    // All types clears the tile.
    await page.getByTestId("tile-region-all").click();
    await expect(page.getByTestId("text-result-count")).toHaveText("5 posts");

    // Board facet: All Inclusive has A and C. Who counts follow it (Families 1, Couples 0 and disabled).
    await expect(page.getByTestId("filter-board-All Inclusive")).toContainText("2");
    await page.getByTestId("filter-board-All Inclusive").click();
    await expect(page.getByTestId("text-result-count")).toHaveText("2 posts");
    expect((await cardIds(page)).sort()).toEqual([b.a, b.c].sort());
    await expect(page.getByTestId("pill-board-All Inclusive")).toBeVisible();
    await expect(page.getByTestId("filter-who-Families")).toContainText("1");
    await expect(page.getByTestId("filter-who-Couples")).toBeDisabled();
    // Add a second filter, Price per person "£1,000 and over": only C.
    await page.getByTestId("filter-price-1000").click();
    await expect(page.getByTestId("text-result-count")).toHaveText("1 post");
    expect(await cardIds(page)).toEqual([b.c]);
    // Flying from "No flights" is its own value.
    await page.getByTestId("pill-price-1000").click();
    await page.getByTestId("pill-board-All Inclusive").click();
    await page.getByTestId("filter-from-No flights").click();
    await expect(page.getByTestId("pill-from-No flights")).toBeVisible();
    await expect.poll(() => cardIds(page)).toEqual([b.c]);
    // Clear all removes every filter, the search too (so the whole feed shows); search the token again.
    await page.getByTestId("button-clear-filters").click();
    await expect(page.getByTestId("pill-from-No flights")).toHaveCount(0);
    await expect(page.getByTestId(`pill-q-${b.token}`)).toHaveCount(0);
    await page.getByTestId("input-search-community-posts").fill(b.token);
    await expect(page.getByTestId("text-result-count")).toHaveText("5 posts");

    // Destination search narrows the list of places.
    await page.getByTestId("input-destination-search").fill("Cre");
    await expect(page.getByTestId("filter-dest-Crete")).toBeVisible();
    await expect(page.getByTestId("filter-dest-Majorca")).toHaveCount(0);
    await page.getByTestId("filter-dest-Crete").click();
    await expect.poll(() => cardIds(page)).toEqual([b.b]);
    // Who it's for: Couples is B.
    await page.getByTestId("pill-dests-Crete").click();
    await expect(page.getByTestId("pill-dests-Crete")).toHaveCount(0);
    await page.getByTestId("filter-who-Couples").click();
    await expect(page.getByTestId("pill-who-Couples")).toBeVisible();
    await expect.poll(() => cardIds(page)).toEqual([b.b]);
  });

  test("search narrows by word, Sort by reorders (newest first, lowest price, departing soonest), and the empty state clears", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const b = await seedBoard(request);
    await signIn(page, agency.agentEmail);
    await page.goto(`/community-posts?q=${b.token}`);
    await expect(page.getByTestId("text-result-count")).toHaveText("5 posts");

    // Newest first (E was made last), then Lowest price (A 250, B 450, E 600, D 800, C 1500), then Departing soonest (C 20 d, A 30, D 45, E 60, B 90).
    expect(await cardIds(page)).toEqual([b.e, b.d, b.c, b.b, b.a]);
    await page.getByTestId("select-community-sort").selectOption("price");
    await expect.poll(() => cardIds(page)).toEqual([b.a, b.b, b.e, b.d, b.c]);
    await page.getByTestId("select-community-sort").selectOption("soon");
    await expect.poll(() => cardIds(page)).toEqual([b.c, b.a, b.d, b.e, b.b]);

    // Search: the search box is the "q" filter (it shows as a pill).
    await page.getByTestId("input-search-community-posts").fill(`${b.token} Crete`);
    await expect(page.getByTestId("text-result-count")).toHaveText("1 post");
    expect(await cardIds(page)).toEqual([b.b]);
    await expect(page.getByTestId(`pill-q-${b.token} Crete`)).toBeVisible();
    // Search also finds by caption.
    await page.getByTestId("input-search-community-posts").fill("family week by the sea");
    await expect.poll(() => cardIds(page)).toContain(b.a);

    // Empty state: a search nothing matches, then Clear all filters brings the feed back.
    await page.getByTestId("input-search-community-posts").fill(`${b.token} zzzz-no-match`);
    await expect(page.getByTestId("empty-community-posts")).toBeVisible();
    await expect(page.getByTestId("empty-community-posts")).toContainText("No posts match all of these filters");
    await expect(page.locator('[data-testid^="card-community-post-"]')).toHaveCount(0);
    await page.getByTestId("button-clear-all-filters").click();
    await expect(page.getByTestId("empty-community-posts")).toHaveCount(0);
    await expect(page.getByTestId("input-search-community-posts")).toHaveValue("");
  });

  test("more than 24 posts: the first page shows 24 with 'Showing 24 of N' and 'Show N more' loads the rest", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const token = unique("many").replace(/[^a-z0-9]/gi, "");
    const items = Array.from({ length: 26 }, (_, i) => {
      const fx = communityFixture({ title: `${token} Bulk ${String(i + 1).padStart(2, "0")}` });
      return { externalId: fx.externalId, ...fx.body };
    });
    const batch = await ingestBatch(request, items);
    expect(batch.status(), await batch.text()).toBe(200);
    await signIn(page, agency.agentEmail);
    await page.goto(`/community-posts?q=${token}`);

    await expect(page.getByTestId("text-result-count")).toHaveText("26 posts");
    await expect(page.locator('[data-testid^="card-community-post-"]')).toHaveCount(24);
    await expect(page.getByTestId("text-shown-count")).toHaveText("Showing 24 of 26");
    await expect(page.getByTestId("button-show-more")).toHaveText("Show 2 more");
    await page.getByTestId("button-show-more").click();
    await expect(page.locator('[data-testid^="card-community-post-"]')).toHaveCount(26);
    await expect(page.getByTestId("button-show-more")).toHaveCount(0);
  });

  test("a destination with a comma in it can be ticked and finds its deal; the comma is escaped in the address and survives a reload", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const token = unique("cm").replace(/[^a-z0-9]/gi, "");
    const comma = communityFixture({ title: `${token} Comma Place`, country: "Spain", destination: "Majorca, Alcudia" });
    const plain = communityFixture({ title: `${token} Plain Place`, country: "Spain", destination: "Tenerife" });
    const commaId = await createCommunityPost(request, comma);
    const plainId = await createCommunityPost(request, plain);
    await signIn(page, agency.agentEmail);
    await page.goto(`/community-posts?q=${token}`);
    await expect(page.getByTestId("text-result-count")).toHaveText("2 posts");

    await page.getByTestId("filter-dest-Majorca, Alcudia").click();
    await expect(page.getByTestId("pill-dests-Majorca, Alcudia")).toBeVisible();
    await expect(page.getByTestId("text-result-count")).toHaveText("1 post");
    expect(await cardIds(page)).toEqual([commaId]);
    // The comma is escaped, so one value stays one value in the address.
    await expect.poll(() => new URL(page.url()).searchParams.get("dests")).toBe("Majorca\\, Alcudia");

    await page.reload();
    await expect(page.getByTestId("text-result-count")).toHaveText("1 post");
    expect(await cardIds(page)).toEqual([commaId]);
    await expect(page.getByTestId("pill-dests-Majorca, Alcudia")).toBeVisible();
    // The API takes the same escaped list.
    const api = await page.request.get(`/api/v2/community-posts?q=${token}&dests=${encodeURIComponent("Majorca\\, Alcudia")}`);
    expect(api.status(), await api.text()).toBe(200);
    expect(((await api.json()) as { data: { items: { id: string }[] } }).data.items.map((i) => i.id)).toEqual([commaId]);
    expect(plainId).not.toBe(commaId);
  });

  test("island groups and cities in the country field land on the right type tile (Madeira in Mediterranean, Dubai in UAE)", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const token = unique("rg").replace(/[^a-z0-9]/gi, "");
    const madeira = await createCommunityPost(request, communityFixture({ title: `${token} Madeira Break`, country: "Madeira", destination: "Funchal" }));
    const dubai = await createCommunityPost(request, communityFixture({ title: `${token} Dubai Break`, country: "Dubai", destination: "Dubai" }));
    await signIn(page, agency.agentEmail);
    await page.goto(`/community-posts?q=${token}`);
    await expect(page.getByTestId(`badge-type-${madeira}`)).toHaveText("Mediterranean");
    await expect(page.getByTestId(`badge-type-${dubai}`)).toHaveText("UAE");
  });

  test("the filters are in the address, so a reload keeps them", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const b = await seedBoard(request);
    await signIn(page, agency.agentEmail);
    await page.goto(`/community-posts?q=${b.token}`);
    await page.getByTestId("tile-region-car").click();
    await page.getByTestId("select-community-sort").selectOption("price");
    await expect(page.getByTestId("text-result-count")).toHaveText("1 post");
    await expect.poll(() => new URL(page.url()).search).toMatch(/regions=car/);
    expect(new URL(page.url()).searchParams.get("sort")).toBe("price");
    await page.reload();
    await expect(page.getByTestId("text-result-count")).toHaveText("1 post");
    await expect(page.getByTestId("tile-region-car")).toHaveAttribute("aria-pressed", "true");
    expect(await cardIds(page)).toEqual([b.c]);
  });
});

test.describe("community posts: Super Admin", () => {
  test("hide removes the deal from every agency's feed and unhide brings it back; withdrawn rows have no button", async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const platform = await seedPlatformAdmin();
    const fx = communityFixture();
    const id = await createCommunityPost(request, fx);
    const gone = communityFixture();
    const goneId = await createCommunityPost(request, gone);
    expect((await ingestDelete(request, gone.externalId)).status()).toBe(204);

    await signIn(page, platform.email);
    await page.goto("/platform-admin/community-posts");
    await expect(page.getByTestId("page-admin-community-posts")).toBeVisible({ timeout: 90_000 });
    await page.getByTestId("input-admin-community-search").fill(fx.title);
    const row = page.getByTestId(`row-admin-community-${id}`);
    await expect(row).toBeVisible();
    await expect(page.getByTestId(`status-admin-community-${id}`)).toHaveText("Active");
    await expect(page.getByTestId(`text-admin-community-added-${id}`)).toHaveText("0");

    // The withdrawn one: listed, no button.
    await page.getByTestId("input-admin-community-search").fill(gone.title);
    await expect(page.getByTestId(`status-admin-community-${goneId}`)).toHaveText("Withdrawn");
    await expect(page.getByTestId(`button-admin-community-toggle-${goneId}`)).toHaveCount(0);
    await page.getByTestId("input-admin-community-search").fill(fx.title);

    // Agency has the deal added before it is hidden.
    await signIn(page, agency.agentEmail);
    expect((await feedSearch(page.request, fx.title)).map((p) => p.id)).toEqual([id]);
    const { quoteId } = await apiAdd(page.request, id);

    // Hide.
    await signIn(page, platform.email);
    await page.goto("/platform-admin/community-posts");
    await page.getByTestId("input-admin-community-search").fill(fx.title);
    await expect(page.getByTestId(`button-admin-community-toggle-${id}`)).toHaveText("Hide");
    await expect(page.getByTestId(`text-admin-community-added-${id}`)).toHaveText("1");
    await page.getByTestId(`button-admin-community-toggle-${id}`).click();
    await expect(page.getByTestId(`status-admin-community-${id}`)).toHaveText("Hidden");
    await expect(page.getByTestId(`button-admin-community-toggle-${id}`)).toHaveText("Unhide");

    await signIn(page, agency.agentEmail);
    expect(await feedSearch(page.request, fx.title)).toHaveLength(0);
    expect((await page.request.post(`/api/v2/community-posts/${id}/add-to-social`)).status()).toBe(404);
    // The existing copy is flagged: its source is no longer available.
    expect((await quoteDetail(page, quoteId)).communitySourceWarning).toBe("withdrawn");

    // Unhide.
    await signIn(page, platform.email);
    await page.goto("/platform-admin/community-posts");
    await page.getByTestId("input-admin-community-search").fill(fx.title);
    await page.getByTestId(`button-admin-community-toggle-${id}`).click();
    await expect(page.getByTestId(`status-admin-community-${id}`)).toHaveText("Active");

    await signIn(page, agency.agentEmail);
    expect((await feedSearch(page.request, fx.title)).map((p) => p.id)).toEqual([id]);
    expect((await quoteDetail(page, quoteId)).communitySourceWarning).toBeNull();
  });

  test("staff cannot use the Super Admin endpoints, and the admin page is closed to an agency owner", async ({ page, request }) => {
    const agency = await seedAgency();
    const id = await createCommunityPost(request, communityFixture());
    await signIn(page, agency.adminEmail);
    expect((await page.request.get("/api/v2/platform-admin/community-posts")).status()).toBe(403);
    const patch = await page.request.patch(`/api/v2/platform-admin/community-posts/${id}`, { data: { status: "hidden" } });
    expect(patch.status()).toBe(403);
    const [row] = await queryRows<{ status: string }>(`select status from community_posts where id = $1`, [id]);
    expect(row.status).toBe("active");
    await page.goto("/platform-admin/community-posts");
    await expect(page.getByTestId("page-admin-community-posts")).toHaveCount(0);
  });
});

test.describe("community posts: menus and access", () => {
  test("agents, social media managers, shop managers and agency owners get Community Posts in their menu (Social Posts too); a homeworker gets neither and is refused by the API", async ({ page }) => {
    const agency = await seedDealsAgency();
    const smm = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "social_media_manager" });
    const manager = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "branch_manager" });
    const homeworker = await seedHomeworker(agency.orgId);

    // Agent menu.
    await openApp(page, agency.agentEmail, "/agent-overview");
    let ids = await menuIds(page);
    expect(ids).toContain("nav-social-posts");
    expect(ids).toContain("nav-community-posts");
    expect(await page.getByTestId("nav-community-posts").first().getAttribute("href")).toBe("/community-posts");
    await page.getByTestId("nav-community-posts").first().click();
    await expect(page.getByTestId("text-community-title")).toBeVisible();
    await expect(page).toHaveURL(/\/community-posts/);

    // Social media manager.
    await openApp(page, smm.email, "/social-posts");
    ids = await menuIds(page);
    expect(ids).toContain("nav-social-posts");
    expect(ids).toContain("nav-community-posts");

    // Shop manager.
    await openApp(page, manager.email, "/branch-overview");
    ids = await menuIds(page);
    expect(ids).toContain("nav-social-posts");
    expect(ids).toContain("nav-community-posts");

    // Agency owner: both menus.
    await openApp(page, agency.adminEmail, "/agency/overview", true);
    ids = await menuIds(page);
    expect(ids).toContain("nav-social-posts");
    expect(ids).toContain("nav-community-posts");
    expect(await page.getByTestId("nav-community-posts").first().getAttribute("href")).toBe("/community-posts");

    // Homeworker: no item, no page, 403 from the API.
    await openApp(page, homeworker.email, "/");
    ids = await menuIds(page);
    expect(ids).not.toContain("nav-community-posts");
    expect(ids).not.toContain("nav-social-posts");
    expect((await page.request.get("/api/v2/community-posts")).status()).toBe(403);
    expect((await page.request.post("/api/v2/community-posts/00000000-0000-4000-8000-000000000000/add-to-social")).status()).toBe(403);
    await page.goto("/community-posts");
    await expect(page.getByTestId("app-sidenav")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("text-community-title")).toHaveCount(0);
  });

  test("the Super Admin menu has Community Posts pointing at the admin page; nobody signed in gets 401 from the staff API", async ({ page, request }) => {
    const platform = await seedPlatformAdmin();
    expect((await request.get("/api/v2/community-posts")).status()).toBe(401);
    await openApp(page, platform.email, "/platform-admin", true);
    expect(await menuIds(page)).toContain("nav-community-posts");
    expect(await page.getByTestId("nav-community-posts").first().getAttribute("href")).toBe("/platform-admin/community-posts");
  });
});

test.describe("community posts: safety", () => {
  test("nothing was sent outside the test server by the app during these flows", async () => {
    // The server's preload refuses and logs any connection to a real host (e-mail, SMS, WhatsApp, OnlySocials, OpenAI); the browser guard fails a test that tried one.
    expect(readOutboundAttempts(OUTBOUND_LOG)).toEqual([]);
  });
});
