/**
 * The agency's branding on the Customer Hub and the public quote.
 *
 * WRITTEN, NOT RUN. Run with `npx playwright test e2e/portal/branding.spec.ts`.
 *
 *  - with no saved theme the Hub carries no theme variables (Travana's own colours), whatever the legacy brand colour
 *  - once the owner saves colours and a font, the Hub and the public quote carry them; footer links and licences show
 *  - the emergency number and complaints email reach signed-in customers and the public quote, never the slug endpoint
 *  - customer pages never ask Google for a font
 */
import { randomBytes } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { installBrowserGuard } from "../helpers/browser-guard";
import { dataOf } from "../helpers/deals";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { seedPortalCustomer, startSignedIn } from "../helpers/portal";
import { seedPortalQuote, seedPortalQuoteWorld } from "../helpers/portal-quotes";
import { makeSecondBranch, seedMember, unique } from "../helpers/seed";

const EMERGENCY = "0191 000 1111";
const WHATSAPP_LINK = "https://wa.me/447700900456";
const THEME_VARS = ["--portal-navy", "--portal-amber", "--portal-ink", "--portal-font-serif"];

/** Every request the page makes to Google Fonts (the browser guard fails these too). */
function watchGoogleFonts(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (r) => {
    if (/^https?:\/\/fonts\.(googleapis|gstatic)\.com\//.test(r.url())) asked.push(r.url());
  });
  return asked;
}

async function saveTheme(request: APIRequestContext, ownerEmail: string, complaints: string): Promise<void> {
  await expectLoginOk(request, ownerEmail);
  await dataOf(
    await request.patch("/api/v2/agency-profile", {
      data: {
        brandColor: "#005544",
        settings: {
          branding: { buttonColor: "#aa2266", textColor: "#112233", headingFont: "playfair-display" },
          profile: {
            whatsappNumber: "07700 900456",
            emergencyPhone: EMERGENCY,
            complaintsEmail: complaints,
            abta: "P1234",
            atol: "5678",
            iata: "9999",
            registeredName: "Sunny Holdings Ltd",
            companyNumber: "01234567",
          },
          social: { facebook: "https://www.facebook.com/sunnytrips" },
          legal: { termsUrl: "https://example.com/terms", privacyUrl: "https://example.com/privacy", quoteFooter: "Prices can change until booked." },
        },
      },
    }),
  );
}

async function expectThemed(page: Page): Promise<void> {
  const wrapper = page.locator(".portal-theme").first();
  for (const name of THEME_VARS) await expect(wrapper).toHaveAttribute("style", new RegExp(`${name}:`));
  // The chosen font is bundled with the app and really registered.
  await expect.poll(() => page.evaluate(async () => (await document.fonts.load('400 16px "Playfair Display"')).length)).toBeGreaterThan(0);
}

async function expectFooter(page: Page): Promise<void> {
  const footer = page.getByTestId("portal-footer");
  await expect(footer.getByTestId("portal-footer-legal-terms")).toHaveAttribute("href", "https://example.com/terms");
  await expect(footer.getByTestId("portal-footer-legal-privacy")).toHaveAttribute("href", "https://example.com/privacy");
  await expect(footer.getByTestId("portal-footer-social-facebook")).toHaveAttribute("href", "https://www.facebook.com/sunnytrips");
  for (const text of ["ATOL 5678", "ABTA P1234", "IATA 9999", "Sunny Holdings Ltd", "Company number 01234567"]) await expect(footer).toContainText(text);
}

test.describe("agency branding on customer pages", () => {
  test("with no saved theme the Hub keeps today's look", async ({ page }) => {
    const c = await seedPortalCustomer({ brandColor: "#ff0000" });
    const google = watchGoogleFonts(page);
    await startSignedIn(page, c);
    await page.goto("/portal");

    await expect(page.getByTestId("portal-footer")).toBeVisible({ timeout: 90_000 });
    const wrapper = page.locator(".portal-theme").first();
    expect((await wrapper.getAttribute("style")) ?? "").not.toContain("--portal-");
    await expect(wrapper).not.toHaveAttribute("data-portal-main", "");
    await expect(wrapper).not.toHaveAttribute("data-portal-button", "");
    expect(google).toEqual([]);
  });

  test("a saved theme and details show on the Hub and the public quote, urgent contacts only there", async ({ page, request, browser, baseURL }) => {
    test.slow();
    const q = await seedPortalQuoteWorld(page);
    const token = randomBytes(15).toString("hex");
    const quote = await seedPortalQuote(page, q, { title: "Hotel Playa Azul Majorca", token, salesPrice: "2400.00", itinerary: true });
    const shop = await makeSecondBranch(q.world.agency.orgId);
    const owner = await seedMember({ orgId: q.world.agency.orgId, branchId: shop.id, orgRole: "org_admin" });
    const complaints = `complaints-${unique("c")}@e2e.test`;
    await saveTheme(request, owner.email, complaints);

    // Anyone who knows the slug gets the theme, never the urgent contacts.
    const publicBranding = await request.get(`/api/v2/portal/branding/${q.portal.slug}`);
    const body = await publicBranding.text();
    expect(publicBranding.status(), body).toBe(200);
    expect(JSON.parse(body)).toMatchObject({ theme: { main: "#005544", button: "#aa2266", headingFont: "playfair-display" }, whatsappDigits: "447700900456" });
    expect(body).not.toContain(EMERGENCY);
    expect(body).not.toContain(complaints);
    expect(body).not.toMatch(/emergencyPhone|complaintsEmail/);

    const google = watchGoogleFonts(page);
    await startSignedIn(page, q.portal);
    await page.goto("/portal");
    await expectFooter(page);
    await expectThemed(page);
    await expect(page.getByTestId("portal-emergency-phone")).toContainText(EMERGENCY);
    await expect(page.getByTestId("portal-complaints-email")).toContainText(complaints);
    await page.getByTestId("button-portal-menu").click();
    await expect(page.getByTestId("portal-whatsapp-button")).toHaveAttribute("href", WHATSAPP_LINK);

    // The shared link as a visitor: a fresh browser, with no staff or Hub session (which would show the Hub's view).
    const context = await browser.newContext({ baseURL: baseURL!, extraHTTPHeaders: { "X-Forwarded-For": "10.89.0.1" } });
    await installBrowserGuard(context);
    const visitor = await context.newPage();
    const visitorGoogle = watchGoogleFonts(visitor);
    await visitor.goto(`/view-quote/${quote.token}`);
    await expect(visitor.getByTestId("page-public-quote")).toBeVisible({ timeout: 90_000 });
    await expectThemed(visitor);
    await expectFooter(visitor);
    await expect(visitor.getByTestId("quote-footer-text")).toHaveText("Prices can change until booked.");
    await expect(visitor.getByTestId("quote-whatsapp-button")).toHaveAttribute("href", WHATSAPP_LINK);
    await expect(visitor.getByTestId("quote-emergency-phone")).toContainText(EMERGENCY);
    await expect(visitor.getByTestId("quote-complaints-email")).toContainText(complaints);

    expect([...google, ...visitorGoogle]).toEqual([]);
    await context.close();
  });
});
