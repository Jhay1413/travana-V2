import "../helpers/test-db-env";
import type { Locator, Page } from "@playwright/test";
import { apiCreateClient, signIn } from "../helpers/deals";
import { expect, expectToast, test } from "../helpers/fixtures";
import { connectFakeWhatsapp, disconnectAll } from "../helpers/messaging";
import { queryRows, seedAgency, seedDealsAgency, seedMember, seedPlatformAdmin, unique } from "../helpers/seed";
import { chooseOption } from "../helpers/ui";

/**
 * Supplier Scrapers, the AI Assistant (bot settings + knowledge base) and Data Management moved to the Super Admin.
 * Agency owners lose the menu entries and the pages; the Super Admin edits an agency's AI Assistant from the agency's page
 * under All Agencies. The Integrations "Real-time messages" card stays with the owner, and everyday quick-adds from the
 * forms stay with staff.
 */

// The suite must end with no messaging settings in the database.
test.afterAll(async () => {
  await disconnectAll();
});

const sidenav =(page: Page, href: string): Locator => page.locator(`[data-testid="app-sidenav"] a[href="${href}"]`);

/** Opens a page with the admin menu chosen and the sidebar open (admin-eligible users start on the agent menu). */
async function openAdminMenu(page: Page, email: string, path: string): Promise<void> {
  await signIn(page, email);
  await page.addInitScript(() => {
    window.localStorage.setItem("travana.menu-mode", "admin");
    window.sessionStorage.setItem("sidebar-collapsed", "false");
  });
  await page.goto(path);
}

test.describe("agency owner", () => {
  test("the menu no longer shows Supplier Scrapers, the AI Assistant group or Data Management", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedAgency();
    await openAdminMenu(page, agency.adminEmail, "/agency/overview");
    await expect(page.getByTestId("nav-section-settings")).toBeVisible({ timeout: 90_000 });
    await page.getByTestId("nav-section-settings").click();
    await page.getByTestId("nav-section-general").click();

    await expect(sidenav(page, "/agency/audit")).toBeVisible(); // the Audit Log stays with the owner
    await expect(page.getByTestId("nav-supplier-scrapers")).toHaveCount(0);
    await expect(page.getByTestId("nav-section-ai-assistant")).toHaveCount(0);
    await expect(page.getByTestId("nav-section-data-management")).toHaveCount(0);
    for (const href of ["/agency/supplier-scrapers", "/settings/bot", "/settings/knowledge-base", "/settings/countries", "/settings/tags"]) {
      await expect(sidenav(page, href), href).toHaveCount(0);
    }
  });

  test("typing the old addresses does not open the pages", async ({ page }) => {
    const agency = await seedAgency();
    await signIn(page, agency.adminEmail);

    // Supplier Scrapers and the two AI Assistant pages send the owner home.
    for (const path of ["/agency/supplier-scrapers", "/settings/bot", "/settings/knowledge-base"]) {
      await page.goto(path);
      await expect.poll(() => new URL(page.url()).pathname, { message: path, timeout: 30_000 }).not.toBe(path);
      await expect(page.getByTestId("button-add-supplier-scraper")).toHaveCount(0);
      await expect(page.getByTestId("switch-auto-reply")).toHaveCount(0);
    }

    // Data Management pages say "Access denied".
    for (const path of ["/settings/countries", "/settings/tags", "/admin/lookup/countries"]) {
      await page.goto(path);
      await expect(page.getByText("403 — Access denied"), path).toBeVisible({ timeout: 90_000 });
      expect(new URL(page.url()).pathname).toBe(path);
    }
  });

  test("the AI Assistant endpoints are refused for the owner; the Real-time messages card still works", async ({ page }) => {
    const agency = await seedDealsAgency();
    await connectFakeWhatsapp(agency.orgId, { webhookSecret: "e2e-webhook-secret" });
    await queryRows(`insert into org_bot_config (org_id, persona, greeting) values ($1, 'A private persona', 'A private greeting') on conflict (org_id) do nothing`, [agency.orgId]);
    await signIn(page, agency.adminEmail);

    // What the card reads: the live state, but never the persona or the rules.
    const status = await page.request.get("/api/v2/bot-config");
    expect(status.status(), await status.text()).toBe(200);
    const body = (await status.json()) as { data: { config: unknown; autoReply: { webhookConnected: boolean; provisioned: boolean } } };
    expect(body.data.config).toBeNull();
    expect(body.data.autoReply).toMatchObject({ provisioned: true, webhookConnected: true });
    expect(await status.text()).not.toContain("A private persona");

    // Everything else is the Super Admin's.
    expect((await page.request.put("/api/v2/bot-config", { data: { greeting: "mine" } })).status()).toBe(403);
    expect((await page.request.post("/api/v2/bot-config/enable", { data: {} })).status()).toBe(403);
    expect((await page.request.post("/api/v2/bot-config/disable")).status()).toBe(403);
    expect((await page.request.put("/api/v2/bot-config/mode", { data: { mode: "send" } })).status()).toBe(403);
    expect((await page.request.get("/api/v2/knowledge-base")).status()).toBe(403);
    expect((await page.request.post("/api/v2/knowledge-base", { data: { title: "x", content: "y" } })).status()).toBe(403);
    expect((await page.request.get(`/api/v2/platform-admin/organizations/${agency.orgId}/bot-config`)).status()).toBe(403);
    expect((await page.request.get(`/api/v2/platform-admin/organizations/${agency.orgId}/knowledge-base`)).status()).toBe(403);
    expect((await queryRows<{ greeting: string }>(`select greeting from org_bot_config where org_id = $1`, [agency.orgId]))[0]?.greeting).toBe("A private greeting");

    // The Integrations card shows the connection state.
    await page.goto("/agency/integrations");
    const card = page.getByTestId("integrations-realtime");
    await expect(card).toBeVisible({ timeout: 90_000 });
    await expect(card).toContainText("Connected — messages arrive instantly.");
    await expect(page.getByTestId("switch-realtime-messaging")).toBeChecked();
  });

  test("an agent can still add a new park from the quote form, but cannot open the Data Management page", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
    const parkName = `E2E Park ${unique("p")}`;

    await page.goto(`/clients/${client.id}`);
    await page.getByTestId("client-index-create").click();
    await page.getByTestId("client-index-create-quote").click();
    const drawer = page.getByTestId("quote-create-drawer");
    await expect(drawer).toBeVisible();
    await chooseOption(page, drawer.getByLabel("Holiday Type"), "Hot Tub Break");
    await drawer.getByRole("combobox").filter({ hasText: "Select park" }).click();
    const listbox = page.getByRole("listbox").last();
    await listbox.getByRole("textbox").fill(parkName);
    await listbox.getByTestId("button-searchable-add-new").click();
    const modal = page.getByRole("dialog").filter({ hasText: "Add Park" });
    await expect(modal.getByTestId("input-park-name")).toHaveValue(parkName);
    await modal.getByTestId("button-save-park").click();
    await expectToast(page, "Park added");
    await expect(drawer.getByRole("combobox").filter({ hasText: parkName })).toBeVisible();
    expect(await queryRows(`select name from park_table where name = $1`, [parkName])).toHaveLength(1);

    // The page that edits the catalogue is not theirs.
    await page.goto("/settings/parks");
    await expect(page.getByText("403 — Access denied")).toBeVisible({ timeout: 90_000 });
  });
});

test.describe("Super Admin", () => {
  test("the menu has the new entries in order, then Data Management; the pages open", { tag: "@smoke" }, async ({ page }) => {
    const admin = await seedPlatformAdmin();
    await openAdminMenu(page, admin.email, "/platform-admin");
    await expect(page.getByTestId("nav-supplier-scrapers")).toBeVisible({ timeout: 90_000 });
    const ids = await page.locator('[data-testid="app-sidenav"] [data-testid^="nav-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid") ?? ""));
    expect(ids.slice(0, 12)).toEqual([
      "nav-dashboard",
      "nav-all-agencies",
      "nav-all-users",
      "nav-ai-+-usage",
      "nav-duplicate-clients",
      "nav-audit-log",
      "nav-supplier-scrapers",
      "nav-travel-data",
      "nav-catalogue-changes",
      "nav-community-posts",
      "nav-plans",
      "nav-section-data-management",
    ]);
    await expect(sidenav(page, "/platform-admin/supplier-scrapers")).toBeVisible();
    await expect(sidenav(page, "/platform-admin/catalogue-changes")).toBeVisible();

    await page.getByTestId("nav-supplier-scrapers").click();
    await expect(page).toHaveURL(/\/platform-admin\/supplier-scrapers$/);
    await expect(page.getByTestId("button-add-supplier-scraper")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("button-apply-field-picks")).toBeVisible();

    // Data Management is theirs: the group opens and a catalogue page loads.
    await page.getByTestId("nav-section-data-management").click();
    await page.getByTestId("nav-section-catalog-destinations").click();
    await expect(sidenav(page, "/settings/countries")).toBeVisible();
    await page.goto("/settings/countries");
    await expect(page.getByText("Country Name").first()).toBeVisible({ timeout: 90_000 });
    await expect(page.getByText("403 — Access denied")).toHaveCount(0);
  });

  test("an agency's AI Assistant tab: edit the greeting and add a knowledge entry, for that agency only", async ({ page }) => {
    const a = await seedAgency();
    const b = await seedAgency();
    const admin = await seedPlatformAdmin();
    await signIn(page, admin.email);
    const greeting = `Hello from the Super Admin ${unique("g")}`;
    const title = `Cancellation policy ${unique("k")}`;

    await page.goto(`/platform-admin/organizations/${a.orgId}`);
    await page.getByTestId("tab-org-ai-assistant").click();
    await page.locator("#bot-greeting").fill(greeting);
    await page.getByTestId("button-bot-save").click();
    await expectToast(page, "Bot settings saved");

    await page.getByTestId("button-kb-add-entry").click();
    await page.locator("#kb-title").fill(title);
    await page.locator("#kb-content").fill("Free cancellation up to 14 days before departure.");
    await page.getByTestId("button-kb-save").click();
    await expectToast(page, "Entry created");
    await expect(page.getByTestId("text-kb-entry-title").filter({ hasText: title })).toBeVisible();

    // Stored against agency A only.
    expect((await queryRows<{ greeting: string }>(`select greeting from org_bot_config where org_id = $1`, [a.orgId]))[0]?.greeting).toBe(greeting);
    expect(await queryRows(`select 1 from org_bot_config where org_id = $1`, [b.orgId])).toHaveLength(0);
    expect(await queryRows(`select 1 from org_knowledge_base where org_id = $1 and title = $2`, [a.orgId, title])).toHaveLength(1);
    expect(await queryRows(`select 1 from org_knowledge_base where org_id = $1`, [b.orgId])).toHaveLength(0);

    // Agency B's tab shows neither.
    await page.goto(`/platform-admin/organizations/${b.orgId}`);
    await page.getByTestId("tab-org-ai-assistant").click();
    await expect(page.locator("#bot-greeting")).toHaveValue("");
    await expect(page.getByTestId("text-kb-entry-title")).toHaveCount(0);

    // The edit survives a reload on agency A.
    await page.goto(`/platform-admin/organizations/${a.orgId}`);
    await page.getByTestId("tab-org-ai-assistant").click();
    await expect(page.locator("#bot-greeting")).toHaveValue(greeting);
    await expect(page.getByTestId("text-kb-entry-title").filter({ hasText: title })).toBeVisible();
  });

  test("the org-scoped endpoints answer 404 for an unknown agency and 403 for an agent", async ({ page }) => {
    const admin = await seedPlatformAdmin();
    await signIn(page, admin.email);
    const unknown = "00000000-0000-4000-8000-000000000000";
    expect((await page.request.get(`/api/v2/platform-admin/organizations/${unknown}/bot-config`)).status()).toBe(404);
    expect((await page.request.get(`/api/v2/platform-admin/organizations/${unknown}/knowledge-base`)).status()).toBe(404);
    expect((await page.request.put(`/api/v2/platform-admin/organizations/${unknown}/bot-config`, { data: { greeting: "x" } })).status()).toBe(404);

    const agency = await seedAgency();
    const agent = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent" });
    await signIn(page, agent.email);
    expect((await page.request.get(`/api/v2/platform-admin/organizations/${agency.orgId}/bot-config`)).status()).toBe(403);
    expect((await page.request.post(`/api/v2/platform-admin/organizations/${agency.orgId}/knowledge-base`, { data: { title: "x", content: "y" } })).status()).toBe(403);
  });
});
