/**
 * Business profile and branding (/agency/profile).
 *
 * WRITTEN, NOT RUN. Run with `npx playwright test e2e/settings/business-profile.spec.ts`.
 *
 *  - completeness ring, "Still to add", tab dots; save, then reload
 *  - image slots; the 5 MB and file type refusals
 *  - colour contrast wording, Discard, the leave guard, social handles
 *  - shops added and removed from this page
 *  - owners only; only this agency's own images; the old organisation endpoint takes no profile or branding
 *
 * Uploads: the practice server has no cloud storage (no AWS settings, so the upload endpoint cannot store a file), so,
 * as in helpers/bookings-tab.ts, the upload and the image read are answered in the browser. The save that follows is
 * real. The server's own refusals happen before storage is touched and are asked of the real endpoint. Converting an
 * SVG to PNG needs storage to observe end to end: agency-profile.service.test.ts covers it.
 */
import type { Page } from "@playwright/test";
import { dataOf, signIn } from "../helpers/deals";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { seedAgency, seedMember, setOrgPlan } from "../helpers/seed";

const PROFILE = "/api/v2/agency-profile";
const BRANCHES = "/api/v2/branches";
const TOO_LARGE = "That file is over 5 MB. Try a smaller one.";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

interface ProfileRow {
  name: string;
  logoUrl: string | null;
  settings: {
    profile: Record<string, string | null>;
    social: Record<string, string | null>;
  };
}

const brandingUrl = (orgId: string, slot: string) => `/api/v2/files/img?key=${encodeURIComponent(`org-branding/${orgId}/${slot}/e2e.png`)}`;

async function openProfile(page: Page, email: string): Promise<void> {
  await signIn(page, email);
  await page.goto("/agency/profile");
  await expect(page.getByTestId("profile-completeness")).toBeVisible({ timeout: 90_000 });
}

const tab = (page: Page, id: "brand" | "details" | "contact" | "places" | "legal") => page.getByTestId(`profile-tab-${id}`).click();

async function save(page: Page): Promise<void> {
  await page.getByTestId("button-save-profile").click();
  await expect(page.getByTestId("profile-status")).toHaveText("Saved.");
}

/** Stands in for storage: the upload of one slot and every read of a stored image. */
async function stubStorage(page: Page, orgId: string, slot: string): Promise<string> {
  const url = brandingUrl(orgId, slot);
  await page.route(
    (u) => u.pathname === `${PROFILE}/images/${slot}`,
    (route) => route.fulfill({ status: 201, json: { success: true, data: { url, width: 600, height: 600, warnings: [] } } }),
  );
  await page.route(
    (u) => u.pathname === "/api/v2/files/img",
    (route) => route.fulfill({ status: 200, contentType: "image/png", body: PNG }),
  );
  return url;
}

test.describe("business profile and branding", () => {
  test("filling the missing details raises the ring, clears the tab dots and survives a reload", { tag: "@smoke" }, async ({ page }) => {
    test.slow();
    const agency = await seedAgency();
    await openProfile(page, agency.adminEmail);

    const ring = page.getByTestId("profile-completeness");
    await expect(ring).toContainText("Profile 0% complete");
    await expect(ring).toContainText("Still to add: main logo, square icon, company number and 9 more");
    for (const id of ["brand", "details", "contact", "legal"]) await expect(page.getByTestId(`profile-tab-dot-${id}`)).toBeVisible();

    await tab(page, "details");
    await page.getByTestId("input-profile-companyNumber").fill("01234567");
    await page.getByTestId("input-profile-vatNumber").fill("GB 123 4567 89");
    await page.getByTestId("input-profile-abta").fill("P1234");
    await page.getByTestId("input-profile-atol").fill("5678");
    await page.getByTestId("input-profile-about").fill("Family travel agents since 2012.");
    await tab(page, "contact");
    await page.getByTestId("input-profile-whatsappNumber").fill("07700 900456");
    await page.getByTestId("input-profile-emergencyPhone").fill("0191 000 1111");
    await page.getByTestId("input-social-instagram").fill("@sunnytrips");
    await tab(page, "legal");
    await page.getByTestId("input-legal-termsUrl").fill("https://example.com/terms");
    await page.getByTestId("input-legal-privacyUrl").fill("https://example.com/privacy");
    await save(page);

    await expect(ring).toContainText("Profile 83% complete");
    await expect(ring).toContainText("Still to add: main logo, square icon");
    await expect(page.getByTestId("profile-tab-dot-brand")).toBeVisible();
    for (const id of ["details", "contact", "legal"]) await expect(page.getByTestId(`profile-tab-dot-${id}`)).toHaveCount(0);

    await page.reload();
    await expect(ring).toContainText("Profile 83% complete", { timeout: 90_000 });
    await tab(page, "details");
    await expect(page.getByTestId("input-profile-companyNumber")).toHaveValue("01234567");
    await tab(page, "contact");
    await expect(page.getByTestId("input-social-instagram")).toHaveValue("https://www.instagram.com/sunnytrips");

    const saved = await dataOf<ProfileRow>(await page.request.get(PROFILE));
    expect(saved.settings.social.instagram).toBe("https://www.instagram.com/sunnytrips");
    expect(saved.settings.profile.whatsappNumber).toBe("07700 900456");
  });

  test("an uploaded logo shows in its slot and the preview, and is kept by Save", async ({ page }) => {
    test.slow();
    const agency = await seedAgency();
    const url = await stubStorage(page, agency.orgId, "logo");
    await openProfile(page, agency.adminEmail);

    const slot = page.getByTestId("image-slot-logo");
    await slot.locator('input[type="file"]').setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByTestId("profile-status")).toHaveText("Main logo added.");
    await expect(slot.getByRole("img", { name: "Main logo" })).toHaveAttribute("src", url);
    await expect(page.getByTestId("preview-root").locator(`img[src="${url}"]`).first()).toBeVisible();
    await save(page);

    await page.reload();
    await expect(slot.getByRole("img", { name: "Main logo" })).toHaveAttribute("src", url, { timeout: 90_000 });
    expect((await dataOf<ProfileRow>(await page.request.get(PROFILE))).logoUrl).toBe(url);
  });

  test("a file over 5 MB or of the wrong type is refused", async ({ page }) => {
    test.slow();
    const agency = await seedAgency();
    await openProfile(page, agency.adminEmail);
    const big = Buffer.alloc(5 * 1024 * 1024 + 2);

    await page.getByTestId("image-slot-logo").locator('input[type="file"]').setInputFiles({ name: "big.png", mimeType: "image/png", buffer: big });
    await expect(page.getByTestId("profile-status")).toHaveText(TOO_LARGE);

    const tooBig = await page.request.post(`${PROFILE}/images/logo`, { multipart: { file: { name: "big.png", mimeType: "image/png", buffer: big } } });
    expect(tooBig.status()).toBe(413);
    expect((await tooBig.json()).message).toBe(TOO_LARGE);

    const wrong = await page.request.post(`${PROFILE}/images/logo`, { multipart: { file: { name: "logo.png", mimeType: "image/png", buffer: Buffer.from("not an image") } } });
    expect(wrong.status()).toBe(400);
    expect((await wrong.json()).message).toBe("Use a PNG, JPG, WebP or SVG image.");
  });

  test("a pale text colour is flagged, Discard puts it back, and leaving with changes asks first", async ({ page }) => {
    test.slow();
    const agency = await seedAgency();
    await signIn(page, agency.adminEmail);
    await page.addInitScript(() => {
      window.localStorage.setItem("travana.menu-mode", "admin");
      window.sessionStorage.setItem("sidebar-collapsed", "false");
    });
    await page.goto("/agency/profile");
    const text = page.getByTestId("input-colour-text");
    await expect(text).toBeVisible({ timeout: 90_000 });

    const before = await text.inputValue();
    await text.fill("#EEEEEE");
    await expect(page.getByTestId("text-contrast-text")).toHaveText("Hard to read: pick a darker or lighter shade");
    await page.getByTestId("button-discard-profile").click();
    await expect(text).toHaveValue(before);
    await expect(page.getByTestId("profile-status")).toHaveText("Changes discarded.");

    await text.fill("#112233");
    const home = page.locator('[data-testid="app-sidenav"] [data-testid="nav-home"]').first();
    await home.click();
    const dialog = page.getByTestId("profile-leave-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(page).toHaveURL(/\/agency\/profile$/);
    await expect(text).toHaveValue("#112233");

    await home.click();
    await dialog.getByRole("button", { name: "Discard changes" }).click();
    await expect(page).toHaveURL(/\/agency\/overview$/);
  });

  test("a shop added here with its hours appears on Branches; another shop can be removed, the default cannot", async ({ page }) => {
    test.slow();
    const agency = await seedAgency();
    await setOrgPlan(agency.orgId, "growth", 50);
    await openProfile(page, agency.adminEmail);
    await tab(page, "places");
    await expect(page.getByTestId(`button-remove-shop-${agency.branchId}`)).toBeDisabled();

    await page.getByTestId("button-add-shop").click();
    const card = page.getByTestId("shop-card-new-1");
    await card.getByTestId("input-shop-name-new-1").fill("Harbour shop");
    await card.getByTestId("input-shop-phone-new-1").fill("0191 222 3333");
    await card.getByTestId("input-shop-address-new-1").fill("1 Quay Side");
    await card.getByTestId("switch-day-Sat").click();
    await card.getByTestId("input-open-Sat").fill("09:00");
    await card.getByTestId("input-close-Sat").fill("13:00");
    await save(page);

    type Branch = { id: string; name: string; branchType: string; openingHours: { day: string; open: boolean; openTime: string; closeTime: string }[] };
    const shops = await dataOf<Branch[]>(await page.request.get(BRANCHES));
    const added = shops.find((s) => s.name === "Harbour shop");
    expect(added?.openingHours.find((h) => h.day === "Sat")).toMatchObject({ open: true, openTime: "09:00", closeTime: "13:00" });

    await page.goto("/agency/branches");
    await expect(page.getByText("Harbour shop").first()).toBeVisible();

    await page.goto("/agency/profile");
    await tab(page, "places");
    await page.getByTestId(`button-remove-shop-${added!.id}`).click();
    await page.getByTestId("button-confirm-remove-shop").click();
    await expect(page.getByTestId(`shop-card-${added!.id}`)).toHaveCount(0);
    const left = await dataOf<Branch[]>(await page.request.get(BRANCHES));
    expect(left.filter((s) => s.branchType === "shop").map((s) => s.id)).toEqual([agency.branchId]);
  });

  test("a branch manager is shown the access denied page and refused by the API", async ({ page }) => {
    const agency = await seedAgency();
    const manager = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "branch_manager" });
    await signIn(page, manager.email);
    await page.goto("/agency/profile");
    await expect(page.getByRole("heading", { name: "403 — Access denied" })).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("profile-page")).toHaveCount(0);

    expect((await page.request.get(PROFILE)).status()).toBe(403);
    expect((await page.request.patch(PROFILE, { data: { name: "Taken over" } })).status()).toBe(403);
  });

  test("another agency's image is refused, and the old organisation endpoint cannot change the theme", async ({ request }) => {
    const agency = await seedAgency();
    const other = await seedAgency();
    await expectLoginOk(request, agency.adminEmail);

    const foreign = await request.patch(PROFILE, { data: { logoUrl: brandingUrl(other.orgId, "logo") } });
    expect(foreign.status()).toBe(400);
    expect((await foreign.json()).message).toContain("upload the image here rather than linking to it");

    const old = await request.patch("/api/v2/organizations/me", { data: { settings: { branding: { hubThemeEnabled: true } } } });
    expect(old.status()).toBe(400);
    expect((await dataOf<ProfileRow>(await request.get(PROFILE))).logoUrl).toBeNull();
  });
});
