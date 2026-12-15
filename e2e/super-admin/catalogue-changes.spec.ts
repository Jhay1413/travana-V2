import "../helpers/test-db-env";
import { apiCreateClient, signIn } from "../helpers/deals";
import { expect, expectLoginOk, expectToast, test } from "../helpers/fixtures";
import { queryRows, seedAgency, seedDealsAgency, seedPlatformAdmin, unique } from "../helpers/seed";
import { chooseOption } from "../helpers/ui";

/**
 * The shared catalogue (Data Management) is the Super Admin's. Staff keep quick-adding from the forms; every add,
 * edit and delete is recorded with the person and agency, and the Super Admin reads it under Catalogue changes.
 */

test.describe("catalogue changes", () => {
  test("an agent's quick-add shows up as Added, the Super Admin's edit as Edited with the difference, and the owner is locked out", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedDealsAgency();
    const platform = await seedPlatformAdmin();
    const parkName = `E2E Park ${unique("p")}`;
    const renamed = `${parkName} Renamed`;

    // 1. An agent adds a park from the quote form.
    await signIn(page, agency.agentEmail);
    const client = await apiCreateClient(page.request);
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
    await modal.getByTestId("button-save-park").click();
    await expectToast(page, "Park added");

    const [row] = await queryRows<{ id: string; created_by: string | null; created_org_id: string | null; created_at: Date | null }>(
      `select id, created_by, created_org_id, created_at from park_table where name = $1`, [parkName]);
    expect(row.created_by).not.toBeNull();
    expect(row.created_org_id).toBe(agency.orgId);
    expect(row.created_at).not.toBeNull();
    const [agent] = await queryRows<{ name: string }>(`select name from "user" where id = $1`, [row.created_by]);
    const [org] = await queryRows<{ name: string }>(`select name from organization where id = $1`, [agency.orgId]);

    // 2. The Super Admin finds it in Catalogue changes.
    await signIn(page, platform.email);
    await page.goto("/platform-admin/catalogue-changes");
    await expect(page.getByTestId("text-catalogue-subtitle")).toHaveText("Hotels, resorts and other shared entries added or edited by any agency.");
    await page.getByTestId("input-catalogue-search").fill(parkName);
    const added = page.locator('[data-testid^="row-catalogue-"]').filter({ hasText: parkName });
    await expect(added).toHaveCount(1, { timeout: 90_000 });
    await expect(added).toContainText("Added");
    await expect(added).toContainText(agent.name);
    await expect(added).toContainText(org.name);

    // "Added this week" quick view keeps it.
    await page.getByTestId("button-catalogue-added-week").click();
    await expect(added).toHaveCount(1);
    await page.getByTestId("chip-catalogue-action-update").click();
    await expect(page.getByTestId("state-catalogue-empty")).toBeVisible();
    await page.getByTestId("chip-catalogue-action-all").click();

    // 3. The Super Admin edits it; the change shows the difference.
    const edit = await page.request.patch(`/api/v2/settings/parks/${row.id}`, { data: { name: renamed } });
    expect(edit.status(), await edit.text()).toBe(200);
    await page.goto("/platform-admin/catalogue-changes");
    await page.getByTestId("input-catalogue-search").fill(renamed);
    const edited = page.locator('[data-testid^="row-catalogue-"]').filter({ hasText: renamed });
    await expect(edited).toHaveCount(1, { timeout: 90_000 });
    await expect(edited).toContainText("Edited");
    await expect(edited).toContainText(`Name from "${parkName}" to "${renamed}"`);
    await expect(edited).toContainText("Pat Platform");

    // "Open" lands on the Data Management page for that entry, with Added / Last edited filled in.
    await edited.getByRole("link", { name: "Open" }).click();
    await expect(page).toHaveURL(new RegExp(`/settings/parks\\?q=`));
    await expect(page.getByTestId(`cell-added-${row.id}`)).toContainText(agent.name, { timeout: 90_000 });
    await expect(page.getByTestId(`cell-edited-${row.id}`)).toContainText("Pat Platform");

    // 4. The agency owner cannot change it (403), cannot read the log, and cannot open the pages.
    await signIn(page, agency.adminEmail);
    expect((await page.request.patch(`/api/v2/settings/parks/${row.id}`, { data: { name: "mine" } })).status()).toBe(403);
    expect((await page.request.delete(`/api/v2/settings/parks/${row.id}`)).status()).toBe(403);
    expect((await page.request.get("/api/v2/settings/changes")).status()).toBe(403);
    await page.goto("/platform-admin/catalogue-changes");
    await expect(page.getByText("403 — Access denied")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("table-catalogue-changes")).toHaveCount(0);
    expect(await queryRows(`select 1 from park_table where id = $1 and name = $2`, [row.id, renamed])).toHaveLength(1);

    // 5. A delete by the Super Admin is recorded too.
    await signIn(page, platform.email);
    expect((await page.request.delete(`/api/v2/settings/parks/${row.id}`)).status()).toBe(204);
    const log = await page.request.get(`/api/v2/settings/changes?tableKey=parks&action=delete&search=${encodeURIComponent(renamed)}`);
    const body = (await log.json()) as { data: { total: number; rows: Array<{ action: string; entityLabel: string }> } };
    expect(body.data.total).toBe(1);
    expect(body.data.rows[0]).toMatchObject({ action: "delete", entityLabel: renamed });
  });

  test("an agency owner is refused on the change log API and the other agencies' quick-adds are all recorded", async ({ request }) => {
    const a = await seedAgency();
    const b = await seedAgency();
    const platform = await seedPlatformAdmin();
    const name = `E2E Resort ${unique("r")}`;

    await expectLoginOk(request, a.adminEmail);
    // An owner quick-adds like any staff member; that is recorded against their agency.
    const created = await request.post("/api/v2/settings/resorts", { data: { name } });
    expect(created.status(), await created.text()).toBe(201);
    expect((await request.get("/api/v2/settings/changes")).status()).toBe(403);

    await expectLoginOk(request, platform.email);
    const byAgency = await request.get(`/api/v2/settings/changes?orgId=${a.orgId}&search=${encodeURIComponent(name)}`);
    expect(((await byAgency.json()) as { data: { total: number } }).data.total).toBe(1);
    const other = await request.get(`/api/v2/settings/changes?orgId=${b.orgId}&search=${encodeURIComponent(name)}`);
    expect(((await other.json()) as { data: { total: number } }).data.total).toBe(0);
    expect((await request.get("/api/v2/settings/changes?pageSize=101")).status()).toBe(400);
  });
});
