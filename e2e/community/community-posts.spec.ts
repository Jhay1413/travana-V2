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
import type { Page, Route } from "@playwright/test";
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
} from "../helpers/community";
import { OUTBOUND_LOG } from "../helpers/env";
import { expect, test } from "../helpers/fixtures";
import { readOutboundAttempts } from "../helpers/outbound-report";
import { REF, makeSecondBranch, queryRows, seedAgency, seedDealsAgency, seedHomeworker, seedMember, seedPlatformAdmin } from "../helpers/seed";

const json = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });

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

const menuIds = (page: Page) => page.locator('[data-testid="app-sidenav"] [data-testid^="nav-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid") ?? ""));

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
  test("an agent adds a deal: they land on Social Posts with the quote's editor open, the copy is a free social quote with no client and a generated post, and the card then reads Added · Open", { tag: "@smoke" }, async ({ page, request }) => {
    const agency = await seedDealsAgency();
    const fx = communityFixture();
    const id = await createCommunityPost(request, fx);
    await fakeOnlySocials(page);
    await signIn(page, agency.agentEmail);

    await searchFeed(page, fx.title);
    await expect(page.getByTestId(`card-community-post-${id}`)).toBeVisible();
    await expect(page.getByTestId(`text-title-${id}`)).toHaveText(fx.title);
    await expect(page.getByTestId(`badge-price-${id}`)).toContainText("499");
    await expect(page.getByTestId(`button-add-to-social-${id}`)).toHaveText("Add to social posts");
    await expect(page.getByTestId(`link-open-added-${id}`)).toHaveCount(0);

    // The new ids come from the add answer (the page strips ?scheduleQuote= from the address at once).
    const addAnswer = page.waitForResponse((r) => r.url().includes(`/community-posts/${id}/add-to-social`) && r.request().method() === "POST");
    await page.getByTestId(`button-add-to-social-${id}`).click();
    const answered = ((await (await addAnswer).json()) as { data: { postId: string; quoteId: string | null; alreadyAdded: boolean } }).data;
    const { postId } = answered;
    const quoteId = answered.quoteId ?? "";
    expect(postId).not.toBe("");
    expect(quoteId).not.toBe("");
    expect(answered.alreadyAdded).toBe(false);
    await expect(page).toHaveURL(/\/social-posts/);
    await expect(page.getByTestId("dialog-social-post-preview")).toBeVisible({ timeout: 30_000 });
    // A normal quote's editor: not the General post one.
    await expect(page.getByTestId("badge-general-post")).toHaveCount(0);
    // The deep link is used once: ?scheduleQuote= is taken off the address as soon as the page has it.
    await expect(page).toHaveURL(/\/social-posts$/);
    expect(new URL(page.url()).searchParams.has("scheduleQuote")).toBe(false);
    await expect(page.getByTestId("editor-post-content")).not.toHaveText("");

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
    await page.keyboard.press("Escape");
    await page.goto("/social-posts");
    await expect(page.getByTestId(`card-social-post-${quoteId}`)).toBeVisible();
    await expect(page.getByTestId(`badge-general-post-${postId}`)).toHaveCount(0);
    await expect(page.getByTestId(`warning-community-source-${quoteId}`)).toHaveCount(0);

    // Back on the feed the card reads Added · Open and the link goes to the quote's editor.
    await searchFeed(page, fx.title);
    const added = page.getByTestId(`link-open-added-${id}`);
    await expect(added).toContainText("Added · Open");
    await expect(page.getByTestId(`button-add-to-social-${id}`)).toHaveCount(0);
    expect(await added.getAttribute("href")).toBe(`/social-posts?scheduleQuote=${quoteId}`);
    expect((await feedSearch(page.request, fx.title))[0].addedQuoteId).toBe(quoteId);

    // Adding again through the API answers with the same post and creates no second copy.
    const repeat = await apiAdd(page.request, id);
    expect(repeat.alreadyAdded).toBe(true);
    expect(repeat.postId).toBe(postId);
    expect(await queryRows(`select id from travel_deal where community_post_id = $1 and org_id = $2`, [id, agency.orgId])).toHaveLength(1);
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
    await expect(page.getByTestId("dialog-social-post-preview")).toBeVisible({ timeout: 30_000 });
    const copies = await queryRows<{ id: string; branch_id: string; quote_id: string }>(`select id, branch_id, quote_id from travel_deal where community_post_id = $1 and org_id = $2`, [id, agency.orgId]);
    expect(copies).toHaveLength(2);
    const own = copies.find((c) => c.branch_id === agency.branchId);
    expect(own).toBeDefined();
    const ownId = own?.id ?? "";
    const ownQuoteId = own?.quote_id ?? "";
    expect(ownId).not.toBe(shop2Copy.postId);
    expect(ownQuoteId).not.toBe(shop2Copy.quoteId);

    // Delete the owner's quote (a normal quote delete). The shop's slot is freed.
    await page.keyboard.press("Escape");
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
