/**
 * Who may open the Daily Brief: the agency owner only, scoped to their own agency.
 *
 * Covered: the owner gets the page and the data; a shop manager, agent, homeworker, social media manager, referral agent and a
 * member with no shop get 403 from the API (read and tick) and the "access denied" page; a Super Admin with no agency in
 * context is told to open an agency; a Super Admin inside an agency (impersonating) sees that agency as its owner does and no
 * other; another agency's shop is never reachable.
 */
import { signIn } from "../helpers/deals";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { fetchBrief } from "../helpers/daily-brief";
import { queryRows, seedDealsAgency, seedPlatformAdmin, TEST_PASSWORD } from "../helpers/seed";
import { workWorld } from "../helpers/work";

test.describe("who may open the Daily Brief", () => {
  test("the owner gets the page and the data", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    const brief = await fetchBrief(page);
    expect(brief.scope).toBe("agency");
    expect(brief.scopes.map((s) => s.key)).toContain(`branch:${w.agency.branchId}`);
    await page.goto("/agency/daily-brief");
    await expect(page.getByTestId("daily-brief-page")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("brief-hero")).toBeVisible();
  });

  test("a shop manager, agent, homeworker, social media manager, referral agent and a member with no shop are refused", async ({ page }) => {
    const w = await workWorld(page);
    const people = [
      ["shop manager", w.manager1.email],
      ["agent", w.agent.email],
      ["homeworker", w.homeworker.email],
      ["social media manager", w.smm.email],
      ["referral agent", w.referral.email],
      ["member with no shop", w.noShop.email],
    ] as const;
    for (const [who, email] of people) {
      await signIn(page, email);
      const read = await page.request.get("/api/v2/daily-brief?day=today&scope=agency");
      expect(read.status(), `${who} read: ${await read.text()}`).toBe(403);
      const tick = await page.request.put("/api/v2/daily-brief/meeting/target", { data: { date: "2026-01-01", ticked: true } });
      expect(tick.status(), `${who} tick: ${await tick.text()}`).toBe(403);
      await page.goto("/agency/daily-brief");
      await expect(page.getByTestId("forbidden-go-home"), who).toBeVisible({ timeout: 90_000 });
      await expect(page.getByTestId("daily-brief-page"), who).toHaveCount(0);
    }
    // Nothing was ticked by a refused request.
    const [{ count }] = await queryRows<{ count: string }>(`select count(*)::text as count from daily_brief_meeting_ticks where org_id = $1`, [w.agency.orgId]);
    expect(count).toBe("0");
  });

  test("a Super Admin with no agency is told to open one, and gets no figures", async ({ page }) => {
    const admin = await seedPlatformAdmin();
    await expectLoginOk(page.request, admin.email, TEST_PASSWORD);
    const res = await page.request.get("/api/v2/daily-brief?day=today&scope=agency");
    expect(res.status(), await res.text()).toBe(403);
    expect(await res.text()).toContain("Select an organisation first");
    await page.goto("/agency/daily-brief");
    await expect(page.getByTestId("brief-no-org")).toContainText("Open an agency from All Agencies");
    await expect(page.getByTestId("brief-kpis")).toHaveCount(0);
  });

  test("a Super Admin inside an agency sees that agency as its owner does, and never the other one", async ({ page }) => {
    const a = await seedDealsAgency();
    const b = await seedDealsAgency();
    const [shopA] = await queryRows<{ name: string }>(`select name from branches where id = $1`, [a.branchId]);
    const [shopB] = await queryRows<{ name: string }>(`select name from branches where id = $1`, [b.branchId]);
    const admin = await seedPlatformAdmin();
    await signIn(page, admin.email);
    const start = await page.request.post(`/api/v2/platform-admin/organizations/${a.orgId}/impersonate`);
    expect(start.status(), await start.text()).toBeLessThan(300);

    const brief = await fetchBrief(page);
    expect(brief.scopes.map((s) => s.label)).toContain(shopA.name);
    expect(brief.scopes.map((s) => s.label)).not.toContain(shopB.name);
    const other = await page.request.get(`/api/v2/daily-brief?day=today&scope=branch:${b.branchId}`);
    expect(other.status(), await other.text()).toBe(404);
    await page.goto("/agency/daily-brief");
    await expect(page.getByTestId("daily-brief-page")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId(`brief-scope-branch:${a.branchId}`)).toBeVisible();
    await expect(page.getByTestId(`brief-scope-branch:${b.branchId}`)).toHaveCount(0);
  });

  test("another agency's owner never sees this agency's shops", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.foreign.admin.email);
    const brief = await fetchBrief(page);
    expect(brief.scopes.map((s) => s.key)).not.toContain(`branch:${w.agency.branchId}`);
    expect(brief.scopes.map((s) => s.key)).toContain(`branch:${w.foreign.branchId}`);
    const mine = await page.request.get(`/api/v2/daily-brief?day=today&scope=branch:${w.agency.branchId}`);
    expect(mine.status(), await mine.text()).toBe(404);
  });
});
