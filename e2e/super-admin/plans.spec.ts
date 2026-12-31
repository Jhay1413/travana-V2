import "../helpers/test-db-env";
import type { Page } from "@playwright/test";
import { signIn } from "../helpers/deals";
import { expect, expectToast, test } from "../helpers/fixtures";
import { queryRows, seedAgency, seedPlatformAdmin, unique } from "../helpers/seed";

/**
 * The plan catalogue (Super Admin, /platform-admin/plans): create, edit a price, archive, and what agencies
 * see in GET /plans (only active + public plans). Plan codes come from the plans table, not a fixed list.
 * Each test makes its own plan codes, so reruns against the same database do not clash.
 */

interface PublicPlanRow {
  code: string;
  stripeProductId?: unknown;
}

async function openPlans(page: Page): Promise<void> {
  await page.goto("/platform-admin/plans");
  await expect(page.getByTestId("page-admin-plans")).toBeVisible();
}

async function fillNewPlan(page: Page, opts: { code: string; name: string; monthly: string; tagline?: string; isPublic?: boolean }): Promise<void> {
  await page.getByTestId("button-plan-new").click();
  const dialog = page.getByTestId("dialog-plan-form");
  await expect(dialog).toBeVisible();
  await page.getByTestId("input-plan-name").fill(opts.name);
  await page.getByTestId("input-plan-code").fill(opts.code);
  if (opts.tagline) await page.getByTestId("input-plan-tagline").fill(opts.tagline);
  await page.getByTestId("input-plan-monthly").fill(opts.monthly);
  if (opts.isPublic === false) await page.getByTestId("checkbox-plan-public").uncheck();
  await page.getByTestId("button-plan-save").click();
  await expect(dialog).toBeHidden();
}

async function agencyPlanCodes(page: Page): Promise<string[]> {
  const res = await page.request.get("/api/v2/plans");
  expect(res.status(), await res.text()).toBe(200);
  const body = (await res.json()) as { data: PublicPlanRow[] };
  for (const p of body.data) expect(p).not.toHaveProperty("stripeProductId");
  return body.data.map((p) => p.code);
}

test.describe("super admin plans", () => {
  test("creates a plan with the yearly price prefilled at 10x, then edits the monthly price", { tag: "@smoke" }, async ({ page }) => {
    const platform = await seedPlatformAdmin();
    const code = unique("pl");

    await signIn(page, platform.email);
    await openPlans(page);
    await page.getByTestId("button-plan-new").click();
    await page.getByTestId("input-plan-monthly").fill("20");
    await expect(page.getByTestId("input-plan-yearly")).toHaveValue("200.00");
    await page.getByTestId("button-plan-save").click();
    // Name and code are required: the dialog stays open with a message.
    await expect(page.getByTestId("text-plan-error")).toBeVisible();
    await page.getByTestId("input-plan-name").fill("E2E Team");
    await page.getByTestId("input-plan-code").fill("Bad Code");
    await page.getByTestId("button-plan-save").click();
    await expect(page.getByTestId("text-plan-error")).toContainText("Code must be");
    await page.getByTestId("input-plan-code").fill(code);
    await page.getByTestId("input-plan-seats").fill("7");
    await page.getByTestId("input-plan-whatsapp").fill("1500");
    await page.getByTestId("input-plan-sms").fill("300");
    await page.getByTestId("button-plan-save").click();
    await expect(page.getByTestId("dialog-plan-form")).toBeHidden();

    await expect(page.getByTestId(`row-plan-${code}`)).toContainText("E2E Team");
    await expect(page.getByTestId(`cell-plan-monthly-${code}`)).toHaveText("£20.00");
    await expect(page.getByTestId(`cell-plan-yearly-${code}`)).toHaveText("£200.00");
    await expect(page.getByTestId(`cell-plan-status-${code}`)).toHaveText("Public");

    const [created] = await queryRows<{ price_cents: number; price_cents_yearly: number; seat_limit: number; allowances: { whatsappMonthly: number; smsMonthly: number } }>(
      `select price_cents, price_cents_yearly, seat_limit, allowances from plans where code = $1`, [code]);
    expect(created).toMatchObject({ price_cents: 2000, price_cents_yearly: 20000, seat_limit: 7, allowances: { whatsappMonthly: 1500, smsMonthly: 300 } });

    // Edit: the code is locked, the monthly price changes, and the edited yearly price is kept as it was.
    await page.getByTestId(`button-plan-edit-${code}`).click();
    await expect(page.getByTestId("input-plan-code")).toBeDisabled();
    await page.getByTestId("input-plan-monthly").fill("25");
    await expect(page.getByTestId("input-plan-yearly")).toHaveValue("200.00");
    await page.getByTestId("input-plan-yearly").fill("240");
    await page.getByTestId("button-plan-save").click();
    await expect(page.getByTestId("dialog-plan-form")).toBeHidden();
    await expect(page.getByTestId(`cell-plan-monthly-${code}`)).toHaveText("£25.00");
    await expect(page.getByTestId(`cell-plan-yearly-${code}`)).toHaveText("£240.00");

    const [edited] = await queryRows<{ price_cents: number; price_cents_yearly: number; updated_at: Date | null }>(
      `select price_cents, price_cents_yearly, updated_at from plans where code = $1`, [code]);
    expect(edited).toMatchObject({ price_cents: 2500, price_cents_yearly: 24000 });
    expect(edited.updated_at).not.toBeNull();

    // Both changes are in the admin audit log.
    const audit = await queryRows<{ action: string }>(
      `select action from admin_audit_log where action in ('plan.create','plan.update') and metadata->>'code' = $1 order by created_at`, [code]);
    expect(audit.map((a) => a.action)).toEqual(["plan.create", "plan.update"]);
  });

  test("sets social and scrape allowances and prices per extra, then removes a cleared one", async ({ page }) => {
    const platform = await seedPlatformAdmin();
    const code = unique("pl");
    const readPlan = async () => {
      const [plan] = await queryRows<{ allowances: Record<string, number>; extra_prices: Record<string, number> }>(
        `select allowances, extra_prices from plans where code = $1`, [code]);
      return plan;
    };

    await signIn(page, platform.email);
    await openPlans(page);
    await page.getByTestId("button-plan-new").click();
    await page.getByTestId("input-plan-name").fill("E2E Usage");
    await page.getByTestId("input-plan-code").fill(code);
    await page.getByTestId("input-plan-monthly").fill("20");
    await page.getByTestId("input-plan-whatsapp").fill("1000");
    await page.getByTestId("input-plan-social").fill("60");
    await page.getByTestId("input-plan-scrape").fill("200");
    await page.getByTestId("input-plan-isell-daily").fill("800");
    await page.getByTestId("input-plan-price-whatsapp").fill("4");
    await page.getByTestId("input-plan-price-sms").fill("5");
    await page.getByTestId("input-plan-price-social").fill("20");
    await page.getByTestId("input-plan-price-scrape").fill("4.5");
    await page.getByTestId("button-plan-save").click();
    await expect(page.getByTestId("text-plan-error")).toContainText("whole number");
    await page.getByTestId("input-plan-price-scrape").fill("10");
    await page.getByTestId("button-plan-save").click();
    await expect(page.getByTestId("dialog-plan-form")).toBeHidden();

    // toEqual: blank boxes (texts) are not stored at all, not even as null.
    let plan = await readPlan();
    expect(plan.allowances).toEqual({ whatsappMonthly: 1000, socialMonthly: 60, scrapeMonthly: 200, isellDaily: 800 });
    expect(plan.extra_prices).toEqual({ whatsappPence: 4, smsPence: 5, socialPence: 20, scrapePence: 10 });

    await page.getByTestId(`button-plan-edit-${code}`).click();
    await expect(page.getByTestId("input-plan-social")).toHaveValue("60");
    await expect(page.getByTestId("input-plan-price-scrape")).toHaveValue("10");
    await page.getByTestId("input-plan-social").fill("");
    await page.getByTestId("input-plan-price-sms").fill("");
    await page.getByTestId("input-plan-scrape").fill("250");
    await page.getByTestId("input-plan-isell-daily").fill("");
    await page.getByTestId("button-plan-save").click();
    await expect(page.getByTestId("dialog-plan-form")).toBeHidden();

    plan = await readPlan();
    expect(plan.allowances).toEqual({ whatsappMonthly: 1000, scrapeMonthly: 250 });
    expect(plan.extra_prices).toEqual({ whatsappPence: 4, socialPence: 20, scrapePence: 10 });

    await page.getByTestId(`button-plan-edit-${code}`).click();
    await expect(page.getByTestId("input-plan-social")).toHaveValue("");
    await expect(page.getByTestId("input-plan-price-sms")).toHaveValue("");
  });

  test("archiving hides a plan from agencies; a private plan is hidden too; neither can be assigned", async ({ page }) => {
    const platform = await seedPlatformAdmin();
    const agency = await seedAgency();
    const openCode = unique("pl");
    const privateCode = unique("pl");

    await signIn(page, platform.email);
    await openPlans(page);
    await fillNewPlan(page, { code: openCode, name: "E2E Open", monthly: "30", tagline: "Shown to agencies" });
    await fillNewPlan(page, { code: privateCode, name: "E2E Private", monthly: "40", isPublic: false });
    await expect(page.getByTestId(`cell-plan-status-${privateCode}`)).toHaveText("Private");

    // An agency sees the public plan, not the private one.
    await signIn(page, agency.adminEmail);
    let codes = await agencyPlanCodes(page);
    expect(codes).toContain(openCode);
    expect(codes).not.toContain(privateCode);
    expect(codes).toContain("starter");

    // Archive the public plan.
    await signIn(page, platform.email);
    await openPlans(page);
    await page.getByTestId(`button-plan-archive-${openCode}`).click();
    await expect(page.getByTestId("dialog-plan-archive")).toContainText("E2E Open");
    await page.getByTestId("button-plan-archive-confirm").click();
    await expectToast(page, "Plan archived");
    await expect(page.getByTestId(`cell-plan-status-${openCode}`)).toHaveText("Archived");
    await expect(page.getByTestId(`button-plan-archive-${openCode}`)).toHaveCount(0);
    // The Super Admin still sees it, and the archive is audited.
    await expect(page.getByTestId(`row-plan-${openCode}`)).toBeVisible();
    const [archived] = await queryRows<{ is_active: boolean }>(`select is_active from plans where code = $1`, [openCode]);
    expect(archived.is_active).toBe(false);
    const audit = await queryRows<{ action: string }>(`select action from admin_audit_log where action = 'plan.archive' and metadata->>'code' = $1`, [openCode]);
    expect(audit).toHaveLength(1);

    await signIn(page, agency.adminEmail);
    codes = await agencyPlanCodes(page);
    expect(codes).not.toContain(openCode);
    expect(codes).not.toContain(privateCode);

    // Assigning an archived or unknown plan to the agency is refused; a live plan works.
    await signIn(page, platform.email);
    const url = `/api/v2/platform-admin/organizations/${agency.orgId}/plan`;
    expect((await page.request.patch(url, { data: { plan: openCode } })).status()).toBe(422);
    expect((await page.request.patch(url, { data: { plan: unique("zz") } })).status()).toBe(400);
    expect((await page.request.patch(url, { data: { plan: privateCode } })).status()).toBe(200);
    const [org] = await queryRows<{ plan: string }>(`select plan from organization where id = $1`, [agency.orgId]);
    expect(org.plan).toBe(privateCode);

    // The agency keeps seeing the plan it is on, even though it is private.
    await signIn(page, agency.adminEmail);
    expect(await agencyPlanCodes(page)).toContain(privateCode);
  });

  test("an agency owner cannot read or change the catalogue", async ({ page }) => {
    const agency = await seedAgency();
    await signIn(page, agency.adminEmail);

    expect((await page.request.get("/api/v2/platform-admin/plans")).status()).toBe(403);
    expect((await page.request.post("/api/v2/platform-admin/plans", { data: { code: unique("pl"), name: "Nope", priceCents: 100 } })).status()).toBe(403);
    expect((await page.request.post("/api/v2/platform-admin/plans/starter/archive")).status()).toBe(403);

    await page.goto("/platform-admin/plans");
    await expect(page.getByTestId("page-admin-plans")).toHaveCount(0);
  });
});
