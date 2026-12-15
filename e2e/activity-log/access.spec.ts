import { apiCreateClient, signIn, uniqueSurname } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { AL_API, fetchActivity, waitForActivity } from "../helpers/activity-log";
import { seedAgency, seedDealsAgency, seedMember, seedPlatformAdmin } from "../helpers/seed";

/**
 * Who may read the audit log. Agency owners see only their own agency (whatever they ask for); branch managers and agents are
 * refused by the API and by the page; the Super Admin sees every agency and can filter to one.
 */
test.describe("audit log: access", () => {
  test("an agency owner sees only their own agency, even when asking for another one", { tag: "@smoke" }, async ({ page }) => {
    const a = await seedDealsAgency();
    const b = await seedDealsAgency();
    const surnameA = uniqueSurname();
    const surnameB = uniqueSurname();
    await signIn(page, a.adminEmail);
    await apiCreateClient(page.request, { surename: surnameA });
    await signIn(page, b.adminEmail);
    await apiCreateClient(page.request, { surename: surnameB });

    await waitForActivity(page, { q: surnameB }, () => true, "agency B's own row");
    const asB = await fetchActivity(page);
    expect(asB.items.every((i) => i.orgId === b.orgId)).toBe(true);
    expect(asB.items.some((i) => i.entityLabel?.includes(surnameA))).toBe(false);
    // Asking for the other agency's id changes nothing.
    const sneaky = await fetchActivity(page, { orgId: a.orgId });
    expect(sneaky.items.every((i) => i.orgId === b.orgId)).toBe(true);
    expect((await fetchActivity(page, { orgId: a.orgId, q: surnameA })).total).toBe(0);

    await signIn(page, a.adminEmail);
    await waitForActivity(page, { q: surnameA }, () => true, "agency A's own row");
    expect((await fetchActivity(page, { q: surnameB })).total).toBe(0);
  });

  test("a branch manager and an agent get 403 from the API and nothing from the page", async ({ page }) => {
    const agency = await seedAgency();
    const manager = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "branch_manager" });
    const agent = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent" });
    for (const email of [manager.email, agent.email]) {
      await signIn(page, email);
      expect((await page.request.get(AL_API)).status(), email).toBe(403);
      expect((await page.request.get(`${AL_API}/options`)).status(), email).toBe(403);
      await page.goto("/agency/audit");
      await expect(page.getByText("403 — Access denied")).toBeVisible({ timeout: 45_000 });
      expect(new URL(page.url()).pathname).toBe("/agency/audit");
      await expect(page.getByTestId("panel-activity")).toHaveCount(0);
      await expect(page.getByTestId("table-activity")).toHaveCount(0);
    }
  });

  test("a signed-out visitor gets 401", async ({ page }) => {
    expect((await page.request.get(AL_API)).status()).toBe(401);
  });

  test("the Super Admin sees every agency and can filter to one", async ({ page }) => {
    const a = await seedDealsAgency();
    const b = await seedDealsAgency();
    const surnameA = uniqueSurname();
    const surnameB = uniqueSurname();
    await signIn(page, a.adminEmail);
    await apiCreateClient(page.request, { surename: surnameA });
    await signIn(page, b.adminEmail);
    await apiCreateClient(page.request, { surename: surnameB });

    const admin = await seedPlatformAdmin();
    await signIn(page, admin.email);
    const rowA = await waitForActivity(page, { q: surnameA }, () => true, "agency A's row");
    const rowB = await waitForActivity(page, { q: surnameB }, () => true, "agency B's row");
    expect(rowA).toMatchObject({ orgId: a.orgId, orgName: a.orgName });
    expect(rowB).toMatchObject({ orgId: b.orgId, orgName: b.orgName });

    const onlyB = await fetchActivity(page, { orgId: b.orgId });
    expect(onlyB.items.length).toBeGreaterThan(0);
    expect(onlyB.items.every((i) => i.orgId === b.orgId)).toBe(true);
    expect((await fetchActivity(page, { orgId: b.orgId, q: surnameA })).total).toBe(0);
  });

  test("the Super Admin's page has an Agency activity tab with an agency filter, and keeps the Platform actions tab", async ({ page }) => {
    const a = await seedDealsAgency();
    const surname = uniqueSurname();
    await signIn(page, a.adminEmail);
    await apiCreateClient(page.request, { surename: surname });
    const admin = await seedPlatformAdmin();
    await signIn(page, admin.email);
    await waitForActivity(page, { q: surname }, () => true, "the client row");

    await page.goto("/platform-admin/audit-log");
    await expect(page.getByTestId("tab-audit-agency")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("tab-audit-agency")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("select-activity-agency")).toBeVisible();
    await page.getByTestId("select-activity-agency").selectOption({ label: a.orgName });
    await page.getByTestId("input-activity-search").fill(surname);
    const row = page.getByTestId("row-activity-client.create");
    await expect(row).toHaveCount(1, { timeout: 15_000 });
    await expect(row).toContainText(a.orgName);
    await expect(row).toContainText(surname);

    await page.getByTestId("tab-audit-platform").click();
    await expect(page.getByText("Admin audit log")).toBeVisible();
    await expect(page.getByTestId("input-search-audit")).toBeVisible();
  });

  test("a Super Admin inside an agency (impersonating) is held to that agency, and their actions are marked", async ({ page }) => {
    const a = await seedDealsAgency();
    const b = await seedDealsAgency();
    const admin = await seedPlatformAdmin();
    await signIn(page, admin.email);
    const start = await page.request.post(`/api/v2/platform-admin/organizations/${a.orgId}/impersonate`);
    expect(start.status(), await start.text()).toBeLessThan(300);

    const surname = uniqueSurname();
    await apiCreateClient(page.request, { surename: surname });
    const mine = await waitForActivity(page, { q: surname }, () => true, "the impersonated client row");
    expect(mine).toMatchObject({ orgId: a.orgId, impersonated: true, actorUserId: admin.id });
    // Inside agency A the log is A's, whatever agency is asked for.
    expect((await fetchActivity(page, { orgId: b.orgId })).items.every((i) => i.orgId === a.orgId)).toBe(true);
    const opened = await waitForActivity(page, { action: "auth.impersonate_start" }, () => true, "the Super Admin opened-the-agency row");
    expect(opened).toMatchObject({ orgId: a.orgId, impersonated: true });
  });
});
