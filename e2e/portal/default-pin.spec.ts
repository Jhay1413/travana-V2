import { expect, test } from "../helpers/fixtures";
import { PORTAL_PHONE, seedPortalCustomer } from "../helpers/portal";
import { queryRows } from "../helpers/seed";

const LAST_FOUR = PORTAL_PHONE.slice(-4);

async function signIn(page: import("@playwright/test").Page, slug: string, email: string, pin: string): Promise<void> {
  await page.goto(`/portal/login?org=${slug}`);
  await page.getByTestId("input-email").fill(email);
  await page.getByTestId("input-pin").fill(pin);
  await page.getByTestId("button-login").click();
}

test.describe("customer portal: first-time default PIN", () => {
  test("a customer with no PIN signs in with their last 4 phone digits, must choose a new PIN, and the default stops working", { tag: "@smoke" }, async ({ page, browser }) => {
    const c = await seedPortalCustomer();
    await queryRows(`update client_table set portal_pin = null, must_change_pin = false where id = $1 returning id`, [c.clientId]);
    await page.addInitScript(() => localStorage.setItem("portal_setup_wizard_done", "1"));

    await expect(async () => {
      await page.goto(`/portal/login?org=${c.slug}`);
      await expect(page.getByText("last 4 digits of your mobile number")).toBeVisible();
    }).toPass();

    await signIn(page, c.slug, c.email, LAST_FOUR);

    // The forced "choose your PIN" step: the default itself is refused as a new PIN.
    await expect(page.getByTestId("input-new-pin")).toBeVisible();
    await page.getByTestId("input-new-pin").fill(LAST_FOUR);
    await page.getByTestId("input-confirm-pin").fill(LAST_FOUR);
    await page.getByTestId("button-save-pin").click();
    await expect(page.getByTestId("input-new-pin")).toBeVisible();

    await page.getByTestId("input-new-pin").fill("9073");
    await page.getByTestId("input-confirm-pin").fill("9073");
    await page.getByTestId("button-save-pin").click();

    await expect(page.getByTestId("nav-bottom")).toBeVisible();
    await expect(page.getByTestId("input-new-pin")).toHaveCount(0);

    // A fresh browser: the default no longer works, the new PIN does.
    const other = await browser.newPage();
    await signIn(other, c.slug, c.email, LAST_FOUR);
    await expect(other.getByTestId("text-error")).toHaveText("Incorrect email or PIN");
    await other.getByTestId("input-pin").fill("9073");
    await other.getByTestId("button-login").click();
    await expect(other).toHaveURL(/\/portal/);
    await expect(other.getByTestId("input-new-pin")).toHaveCount(0);
    await other.close();
  });

  test("a customer who already has a PIN cannot sign in with their phone digits", async ({ page }) => {
    const c = await seedPortalCustomer();
    await signIn(page, c.slug, c.email, LAST_FOUR);
    await expect(page.getByTestId("text-error")).toHaveText("Incorrect email or PIN");
    await expect(page).toHaveURL(/\/portal\/login/);
  });

  test("until the customer chooses a PIN, the portal API refuses everything except the profile, branding and change-pin", async ({ page }) => {
    const c = await seedPortalCustomer();
    await queryRows(`update client_table set portal_pin = null, must_change_pin = false where id = $1 returning id`, [c.clientId]);
    await page.addInitScript(() => localStorage.setItem("portal_setup_wizard_done", "1"));

    await signIn(page, c.slug, c.email, LAST_FOUR);
    await expect(page.getByTestId("input-new-pin")).toBeVisible();
    const token = await page.evaluate(() => localStorage.getItem("portal_token"));
    expect(token).toBeTruthy();
    const headers = { Authorization: `Bearer ${token}` };

    const blocked: Array<{ method: "get" | "post"; path: string }> = [
      { method: "get", path: "/api/v2/portal/bookings" },
      { method: "get", path: "/api/v2/portal/documents" },
      { method: "post", path: "/api/v2/portal/webauthn/register/options" },
      { method: "get", path: "/api/portal/vip" },
    ];
    for (const { method, path } of blocked) {
      const res = method === "get" ? await page.request.get(path, { headers }) : await page.request.post(path, { headers, data: {} });
      expect(res.status(), `${method} ${path}`).toBe(403);
      expect(((await res.json()) as { code?: string }).code, `${method} ${path}`).toBe("PIN_CHANGE_REQUIRED");
    }

    const profile = await page.request.get("/api/v2/portal/user", { headers });
    expect(profile.status()).toBe(200);
    expect(((await profile.json()) as { mustChangePin?: boolean }).mustChangePin).toBe(true);

    await page.getByTestId("input-new-pin").fill("9073");
    await page.getByTestId("input-confirm-pin").fill("9073");
    await page.getByTestId("button-save-pin").click();
    await expect(page.getByTestId("nav-bottom")).toBeVisible();

    const after = await page.request.get("/api/v2/portal/bookings", { headers });
    expect(after.status()).toBe(200);
  });

  // Login computes "any stored PIN" across every agency for the email (portalRepository.hasStoredPinForEmail), so a PIN at
  // agency A blocks the default PIN at agency B even when the sign-in page passes ?org=B.
  test("the default PIN is refused for a PIN-less record when the same email already has a PIN at another agency", async ({ page }) => {
    const a = await seedPortalCustomer();
    const b = await seedPortalCustomer({ phone: "07700900456" });
    await queryRows(`update client_table set email = $1, portal_pin = null, must_change_pin = false where id = $2 returning id`, [a.email, b.clientId]);

    await signIn(page, b.slug, a.email, "0456");
    await expect(page.getByTestId("text-error")).toHaveText("Incorrect email or PIN");
    await expect(page).toHaveURL(/\/portal\/login/);
  });
});
