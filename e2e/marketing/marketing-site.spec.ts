import type { Page } from "@playwright/test";
import { expect, loginViaUi, test } from "../helpers/fixtures";
import { TEST_PASSWORD, seedAgency } from "../helpers/seed";
import { expectFitsViewport } from "../helpers/ui";

/**
 * The public marketing pages (Home, Platform, Pricing) and the sign-in page at /login. Signed-out visitors only,
 * except the last sign-in test, which needs a seeded agency.
 */

const PLATFORM_TABS: Array<{ id: string; label: string }> = [
  { id: "dash", label: "Dashboard" },
  { id: "quote", label: "Quotes" },
  { id: "inbox", label: "Travana Inbox" },
  { id: "social", label: "Social Posts" },
  { id: "app", label: "Client app" },
];

async function expectOnlyPanel(page: Page, id: string): Promise<void> {
  for (const tab of PLATFORM_TABS) {
    await expect(page.getByTestId(`platform-panel-${tab.id}`)).toHaveCount(tab.id === id ? 1 : 0);
    await expect(page.getByTestId(`platform-tab-${tab.id}`)).toHaveAttribute("aria-selected", tab.id === id ? "true" : "false");
  }
}

test.describe("marketing site", () => {
  test("signed-out / shows the Home hero", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("marketing-home-hero")).toContainText("Work smarter.");
    await expect(page.getByTestId("marketing-home-hero")).toContainText("Profit more.");
    await expect(page.getByTestId("input-email")).toHaveCount(0);
  });

  test("the header reaches Platform and Pricing without a page load", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => {
      (window as unknown as { __marketingNavMarker: boolean }).__marketingNavMarker = true;
    });

    await page.getByTestId("marketing-nav-platform").click();
    await expect(page).toHaveURL(/\/platform$/);
    await expect(page.getByTestId("marketing-platform-hero")).toContainText("Your whole agency in one place.");
    await expect(page.getByTestId("marketing-nav-platform")).toHaveAttribute("aria-current", "page");

    await page.getByTestId("marketing-nav-pricing").click();
    await expect(page).toHaveURL(/\/pricing$/);
    await expect(page.getByTestId("marketing-pricing-hero")).toContainText("One flat monthly price.");
    await expect(page.getByTestId("marketing-nav-pricing")).toHaveAttribute("aria-current", "page");

    const stillSamePage = await page.evaluate(() => (window as unknown as { __marketingNavMarker?: boolean }).__marketingNavMarker === true);
    expect(stillSamePage, "navigating between the marketing pages must not reload the page").toBe(true);
  });

  test("/platform and /pricing open directly", async ({ page }) => {
    await page.goto("/platform");
    await expect(page.getByTestId("marketing-platform-hero")).toBeVisible();
    await page.goto("/pricing");
    await expect(page.getByTestId("marketing-pricing-hero")).toBeVisible();
  });

  test("Our story from another page scrolls to the story section on Home", async ({ page }) => {
    await page.goto("/pricing");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Our story" }).click();
    await expect(page).toHaveURL(/\/#story$/);
    await expect(page.getByRole("heading", { name: "We've sat in your chair." })).toBeInViewport();
  });

  test("Platform tabs switch the panel, one at a time, starting on the Dashboard", async ({ page }) => {
    await page.goto("/platform");
    await expectOnlyPanel(page, "dash");
    await expect(page.getByText("Today's profit")).toBeVisible();

    for (const tab of PLATFORM_TABS) {
      await page.getByTestId(`platform-tab-${tab.id}`).click();
      await expectOnlyPanel(page, tab.id);
    }
    await expect(page.getByText("The Customer Hub: your agency, in your client's pocket.")).toBeVisible();

    await page.getByTestId("platform-tab-quote").click();
    await expect(page.getByText("Send quote to client")).toBeVisible();
    await expect(page.getByText("The Customer Hub: your agency, in your client's pocket.")).toHaveCount(0);
  });

  test("Pricing shows the three plans and the FAQ opens and closes, one at a time", async ({ page }) => {
    await page.goto("/pricing");
    await expect(page.getByTestId("pricing-plan-single")).toContainText("£69");
    await expect(page.getByTestId("pricing-plan-agency")).toContainText("£169");
    await expect(page.getByTestId("pricing-plan-agency")).toContainText("MOST POPULAR");
    await expect(page.getByTestId("pricing-plan-platinum")).toContainText("£199");

    // The first question starts open.
    await expect(page.getByTestId("pricing-faq-0")).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("pricing-faq-answer-0")).toBeVisible();
    await expect(page.getByTestId("pricing-faq-answer-1")).toHaveCount(0);

    // Opening another closes the first.
    await page.getByTestId("pricing-faq-1").click();
    await expect(page.getByTestId("pricing-faq-answer-1")).toBeVisible();
    await expect(page.getByTestId("pricing-faq-answer-0")).toHaveCount(0);
    await expect(page.getByTestId("pricing-faq-0")).toHaveAttribute("aria-expanded", "false");

    // Clicking the open one closes it, leaving none open.
    await page.getByTestId("pricing-faq-1").click();
    await expect(page.getByTestId("pricing-faq-answer-1")).toHaveCount(0);
    await expect(page.getByTestId("pricing-faq-0")).toHaveAttribute("aria-expanded", "false");
  });

  test("Log in reaches the sign-in form", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("marketing-nav-login").click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId("input-email")).toBeVisible();
    await expect(page.getByTestId("input-password")).toBeVisible();
    await expect(page.getByTestId("button-login")).toBeVisible();
    await expect(page.getByTestId("link-forgot-password")).toBeVisible();
    await expect(page.getByTestId("link-start-agency")).toHaveAttribute("href", "/signup");
  });

  test("a real sign-in from /login lands in the CRM, and /login then redirects home", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedAgency();
    await loginViaUi(page, agency.adminEmail);
    await expect(page.getByTestId("button-login")).toBeHidden();
    await expect(page).not.toHaveURL(/\/login$/);
    expect((await page.request.get("/api/auth/user")).status()).toBe(200);

    await page.goto("/login");
    await expect(page.getByTestId("input-email")).toHaveCount(0);
    await expect(page).not.toHaveURL(/\/login$/);
  });

  test("a wrong password shows the error on the sign-in page", async ({ page }) => {
    const agency = await seedAgency();
    await loginViaUi(page, agency.adminEmail, "not-the-password");
    await expect(page.getByTestId("text-login-error")).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("a signed-out deep link shows the sign-in form, and signing in returns to that page", async ({ page }) => {
    const agency = await seedAgency();
    await page.goto("/clients");
    await expect(page.getByTestId("input-email")).toBeVisible();
    await expect(page.getByTestId("marketing-home-hero")).toHaveCount(0);

    await page.getByTestId("input-email").fill(agency.adminEmail);
    await page.getByTestId("input-password").fill(TEST_PASSWORD);
    await page.getByTestId("button-login").click();
    await expect(page.getByTestId("input-email")).toHaveCount(0);
    await expect(page).toHaveURL(/\/clients$/);
  });

  test("the plan buttons go to the agency sign-up page", async ({ page }) => {
    await page.goto("/pricing");
    await page.getByTestId("pricing-plan-agency").getByRole("link", { name: "Start with Agency" }).click();
    await expect(page).toHaveURL(/\/signup$/);
  });
});

test.describe("marketing site at 360px", () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test("Home has no horizontal overflow", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("marketing-home-hero")).toBeVisible();
    await expectFitsViewport(page, 360, "marketing Home");
  });

  test("Platform has no horizontal overflow on any tab", async ({ page }) => {
    await page.goto("/platform");
    await expect(page.getByTestId("marketing-platform-hero")).toBeVisible();
    for (const tab of PLATFORM_TABS) {
      await page.getByTestId(`platform-tab-${tab.id}`).click();
      await expect(page.getByTestId(`platform-panel-${tab.id}`)).toBeVisible();
      await expectFitsViewport(page, 360, `marketing Platform, ${tab.label} tab`);
    }
  });

  test("Pricing has no horizontal overflow (the compare table scrolls inside its own box)", async ({ page }) => {
    await page.goto("/pricing");
    await expect(page.getByTestId("marketing-pricing-hero")).toBeVisible();
    await expectFitsViewport(page, 360, "marketing Pricing");
  });

  test("the sign-in page has no horizontal overflow", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByTestId("input-email")).toBeVisible();
    await expectFitsViewport(page, 360, "sign-in page");
  });
});
