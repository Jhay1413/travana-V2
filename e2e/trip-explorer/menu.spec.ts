import type { Page } from "@playwright/test";
import { signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { sharedWorld } from "../helpers/shared-world";
import { seedTripWorld, type TripWorld } from "../helpers/trip-explorer";

/**
 * The side menu. The owner's admin menu has six everyday pages on top (Home, Pipeline, Trip Explorer, Clients, Departures, Messages)
 * and then ONE "Settings" group holding every other admin page. Agents, homeworkers and shop managers have Trip Explorer where
 * Opportunities used to be.
 */

/** The links and section buttons of the open side menu, in the order they are on screen. */
async function menuTestIds(page: Page): Promise<string[]> {
  return page.locator('[data-testid="app-sidenav"] [data-testid^="nav-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid") ?? ""));
}

async function hrefOf(page: Page, testId: string): Promise<string | null> {
  return page.locator(`[data-testid="app-sidenav"] [data-testid="${testId}"]`).first().getAttribute("href");
}

/** Opens the page with the admin menu chosen and the sidebar open (an owner starts on the agent menu with the icon rail). */
async function openAdminMenu(page: Page, email: string): Promise<void> {
  await signIn(page, email);
  await page.addInitScript(() => {
    window.localStorage.setItem("travana.menu-mode", "admin");
    window.sessionStorage.setItem("sidebar-collapsed", "false");
  });
  await page.goto("/agency/overview");
  await expect(page.getByTestId("nav-section-settings")).toBeVisible({ timeout: 90_000 });
}

test.describe("Trip Explorer in the side menu", () => {
  const shared = sharedWorld(
    (page) => seedTripWorld(page, []),
    async (page, w: TripWorld) => {
      await signIn(page, w.agency.adminEmail);
    },
  );

  test("the admin menu: six pages on top, then one Settings group with every other admin page", { tag: "@smoke" }, async ({ page }) => {
    const w = await shared.use(page);
    await openAdminMenu(page, w.agency.adminEmail);

    // Closed: the seven pages and the Settings button, nothing else.
    expect(await menuTestIds(page)).toEqual(["nav-home", "nav-pipeline", "nav-trip-explorer", "nav-clients", "nav-departures", "nav-messages", "nav-integrations", "nav-section-settings"]);
    const hrefs: Array<[string, string]> = [
      ["nav-home", "/agency/overview"],
      ["nav-pipeline", "/pipeline"],
      ["nav-trip-explorer", "/trip-explorer"],
      ["nav-clients", "/clients"],
      ["nav-departures", "/agency/departures"],
      ["nav-messages", "/agency/messages"],
      ["nav-integrations", "/agency/integrations"],
    ];
    for (const [id, href] of hrefs) expect(await hrefOf(page, id), id).toBe(href);
    await expect(page.getByTestId("nav-opportunities")).toHaveCount(0);
    await expect(page.getByTestId("nav-admin-dashboard")).toHaveCount(0);

    // Settings opens onto its groups, with Tools as a loose item at the end.
    await page.getByTestId("nav-section-settings").click();
    await expect.poll(async () => (await menuTestIds(page)).slice(6)).toEqual([
      "nav-section-settings",
      "nav-section-organisation",
      "nav-section-sales",
      "nav-section-account-info",
      "nav-section-general",
      "nav-section-ai-assistant",
      "nav-section-data-management",
      "nav-tools",
    ]);
    expect(await hrefOf(page, "nav-tools")).toBe("/tools");
  });

  test("every Settings group holds its own pages, and Data Management nests two levels deep", async ({ page }) => {
    const w = await shared.use(page);
    await openAdminMenu(page, w.agency.adminEmail);
    await page.getByTestId("nav-section-settings").click();

    const groups: Array<[string, string[]]> = [
      ["organisation", ["/agency/profile", "/agency/team", "/agency/branches", "/agency/homeworkers", "/hr"]],
      ["sales", ["/agency/targets", "/agency/tour-operators", "/agency/forwards", "/agency/leaderboard"]],
      ["account-info", ["/agency/billing", "/agency/usage"]],
      ["general", ["/agency/templates", "/agency/texts", "/agency/supplier-scrapers", "/settings/client-duplicates", "/agency/audit"]],
      ["ai-assistant", ["/settings/bot", "/settings/knowledge-base"]],
    ];
    for (const [id, paths] of groups) {
      await page.getByTestId(`nav-section-${id}`).click();
      for (const path of paths) await expect(page.locator(`[data-testid="app-sidenav"] a[href="${path}"]`), `${id}: ${path}`).toBeVisible();
    }
    // The Messages and Departures pages moved out of their old groups to the top: they are not repeated in Settings.
    await expect(page.locator('[data-testid="app-sidenav"] a[href="/agency/messages"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="app-sidenav"] a[href="/agency/departures"]')).toHaveCount(1);

    // Settings > Data Management > Destinations > Countries.
    await page.getByTestId("nav-section-data-management").click();
    await page.getByTestId("nav-section-catalog-destinations").click();
    await expect(page.locator('[data-testid="app-sidenav"] a[href="/settings/countries"]')).toBeVisible();
    await expect(page.locator('[data-testid="app-sidenav"] a[href="/settings/airports"]')).toBeVisible();
  });

  test("Trip Explorer in the admin menu opens the page and shows as the current item", async ({ page }) => {
    const w = await shared.use(page);
    await openAdminMenu(page, w.agency.adminEmail);
    await page.getByTestId("nav-trip-explorer").click();
    await expect(page).toHaveURL(/\/trip-explorer$/);
    await expect(page.getByTestId("page-trip-explorer")).toBeVisible({ timeout: 90_000 });
  });

  test("a deep link into a Settings page opens its group in the menu", async ({ page }) => {
    const w = await shared.use(page);
    await signIn(page, w.agency.adminEmail);
    await page.addInitScript(() => {
      window.localStorage.setItem("travana.menu-mode", "admin");
      window.sessionStorage.setItem("sidebar-collapsed", "false");
    });
    await page.goto("/agency/forwards");
    await expect(page.getByTestId("forwards-page")).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('[data-testid="app-sidenav"] a[href="/agency/forwards"]')).toBeVisible();
    await expect(page.locator('[data-testid="app-sidenav"] a[href="/agency/targets"]')).toBeVisible();
  });

  const AGENT_MENUS = [
    { who: "agent", email: (w: TripWorld) => w.people.ann.email },
    { who: "homeworker", email: (w: TripWorld) => w.people.hana.email },
    { who: "shop manager", email: (w: TripWorld) => w.managerEmail },
  ] as const;

  for (const m of AGENT_MENUS) {
    test(`the ${m.who}'s menu has Trip Explorer and no Opportunities`, async ({ page }) => {
      const w = await shared.use(page);
      await signIn(page, m.email(w));
      await page.addInitScript(() => window.sessionStorage.setItem("sidebar-collapsed", "false"));
      await page.goto("/trip-explorer");
      await expect(page.getByTestId("page-trip-explorer")).toBeVisible({ timeout: 90_000 });
      await expect(page.locator('[data-testid="app-sidenav"] a[href="/trip-explorer"]')).toHaveCount(1);
      await expect(page.getByTestId("nav-trip-explorer")).toHaveText("Trip Explorer");
      await expect(page.locator('[data-testid="app-sidenav"] a[href="/opportunities"]')).toHaveCount(0);
      await expect(page.getByTestId("nav-opportunities")).toHaveCount(0);
    });
  }

  test("the owner on the agent menu also has Trip Explorer where Opportunities was", async ({ page }) => {
    const w = await shared.use(page);
    await signIn(page, w.agency.adminEmail);
    await page.addInitScript(() => {
      window.localStorage.setItem("travana.menu-mode", "agent");
      window.sessionStorage.setItem("sidebar-collapsed", "false");
    });
    await page.goto("/agency/overview");
    await expect(page.getByTestId("nav-trip-explorer")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("nav-opportunities")).toHaveCount(0);
  });
});
