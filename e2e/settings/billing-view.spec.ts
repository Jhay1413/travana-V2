import "../helpers/test-db-env";
import { randomUUID } from "node:crypto";
import { signIn } from "../helpers/deals";
import { seedStripeAgencyWithInvoice } from "../helpers/billing";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { queryRows, seedAgency, seedMember } from "../helpers/seed";

/**
 * The agency Billing page, read-only: what the owner sees (real plan, usage, invoices), who is kept out, and that one
 * agency can never reach another agency's invoice. Stripe is the loopback fake; an invoice reaches the local mirror
 * through a signed webhook, the way it does in production.
 */

const OVERVIEW = "/api/v2/billing/overview";

test.describe("billing page (read-only)", () => {
  test("a manual-mode owner sees the real plan, the three usage rows and the managed-by-Travana message", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedAgency({ plan: "starter", seatLimit: 10 });
    const [plan] = await queryRows<{ name: string }>(`select name from plans where code = 'starter'`);
    await signIn(page, agency.adminEmail);

    await page.goto("/agency/billing");
    await expect(page.getByTestId("page-agency-billing")).toBeVisible();
    await expect(page.getByTestId("text-billing-plan-name")).toHaveText(`Travana ${plan!.name}`);
    await expect(page.getByTestId("banner-billing-managed")).toContainText("managed by Travana");
    await expect(page.getByTestId("text-billing-managed")).toBeVisible();

    // Real seat numbers: the owner is the only member of a 10-seat plan.
    await expect(page.getByTestId("fact-billing-users")).toContainText("1 of 10");
    await expect(page.getByTestId("text-billing-usage-users")).toHaveText("1 of 10");
    // Exactly the three metered rows, in order.
    await expect(page.locator("[data-testid^='row-billing-usage-']")).toHaveCount(3);
    await expect(page.getByTestId("row-billing-usage-whatsapp")).toContainText("WhatsApp messages");
    await expect(page.getByTestId("row-billing-usage-sms")).toContainText("Texts");
    await expect(page.getByTestId("link-billing-full-usage")).toHaveAttribute("href", "/agency/usage");

    // No invoices yet, no credit, no payment method.
    await expect(page.getByTestId("text-billing-invoices-empty")).toBeVisible();
    await expect(page.getByTestId("text-billing-credit")).toHaveText("No credit on your account.");
    await expect(page.getByTestId("text-billing-no-method")).toBeVisible();
    // Manual agencies have no pause / cancel and no cycle switch.
    await expect(page.getByTestId("panel-billing-pause-cancel")).toHaveCount(0);
    await expect(page.getByTestId("button-billing-cycle-year")).toHaveCount(0);

    // Stripe actions are switched off for a Travana-managed agency, with the reason as the tooltip.
    const update = page.getByTestId("button-billing-update-card");
    await expect(update).toBeDisabled();
    await expect(update).toHaveAttribute("title", /managed by Travana/);
    await expect(page.getByTestId("button-billing-direct-debit")).toBeDisabled();
    // Billing details are the one thing a managed agency may still edit.
    await expect(page.getByTestId("button-billing-save-details")).toBeEnabled();
    await expect(page.getByTestId("input-billing-company")).toBeEditable();

    // The plan chooser opens read-only and lists the plans, with the current one marked.
    await page.getByTestId("button-billing-change-plan").click();
    await expect(page.getByTestId("card-billing-plans")).toBeVisible();
    await expect(page.getByTestId("plan-option-starter")).toContainText("Your plan");
    await expect(page.getByTestId("button-billing-plan-starter")).toBeDisabled();

    // The data comes from the overview API, not a mock.
    const overview = await page.request.get(OVERVIEW);
    expect(overview.status(), await overview.text()).toBe(200);
    const body = (await overview.json()) as { data: { billingMode: string; configured: boolean; plan: { code: string }; seats: { used: number; limit: number } } };
    expect(body.data).toMatchObject({ billingMode: "manual", configured: true, plan: { code: "starter" }, seats: { used: 1, limit: 10 } });
  });

  test("agents and branch managers get no Billing entry, a locked page and a 403 from the API", async ({ page, request }) => {
    const agency = await seedAgency();
    const agent = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent" });
    const manager = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "branch_manager" });

    for (const member of [agent, manager]) {
      await signIn(page, member.email);
      await page.goto("/");
      await expect(page.getByTestId("nav-billing")).toHaveCount(0);

      await page.goto("/agency/billing");
      // Non-owners never get the Billing page (the agency area may show nothing rather than the owner-only notice).
      await expect(page.getByRole("navigation")).toBeVisible();
      await expect(page.getByTestId("page-agency-billing")).toHaveCount(0);

      for (const path of [OVERVIEW, "/api/v2/billing/usage", "/api/v2/billing/plans", "/api/v2/billing/invoices", "/api/v2/billing/invoices/upcoming"]) {
        const res = await page.request.get(path);
        expect(res.status(), `${member.email} ${path}`).toBe(403);
      }
    }

    // The owner is let in on the same data.
    await expectLoginOk(request, agency.adminEmail);
    expect((await request.get(OVERVIEW)).status()).toBe(200);
  });

  test("a Stripe-mode owner sees a mirrored invoice, opens it, and the PDF link goes to the fake Stripe file", async ({ page }) => {
    const agency = await seedStripeAgencyWithInvoice();
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/billing");
    await expect(page.getByTestId("page-agency-billing")).toBeVisible();

    // Stripe-mode agencies are not "managed by Travana" and show their payment method and billing details.
    await expect(page.getByTestId("banner-billing-managed")).toHaveCount(0);
    await expect(page.getByTestId("text-billing-method-label")).toHaveText("Visa ending 4242");
    await expect(page.getByTestId("input-billing-company")).toHaveValue(`${agency.orgName} Ltd`);
    await expect(page.getByTestId("input-billing-address-1")).toHaveValue("1 High Street");
    await expect(page.getByTestId("input-billing-city")).toHaveValue("Leeds");
    await expect(page.getByTestId("input-billing-postcode")).toHaveValue("LS1 1AA");
    await expect(page.getByTestId("select-billing-country")).toHaveValue("GB");
    await expect(page.getByTestId("input-billing-email")).toHaveValue("accounts@e2e.test");
    await expect(page.getByTestId("panel-billing-pause-cancel")).toBeVisible();

    // The paid invoice is in the table and counts towards "spent this year".
    const row = page.getByTestId(`row-billing-invoice-${agency.invoiceId}`);
    await expect(row).toContainText(agency.invoiceNumber);
    await expect(row).toContainText("£120.00");
    await expect(row).toContainText("Paid");
    await expect(page.getByTestId("fact-billing-spent")).toContainText("£120.00");
    await expect(page.getByTestId("fact-billing-spent")).toContainText("1 invoice, all paid");
    await expect(page.getByTestId("chart-billing-invoices")).toBeVisible();

    // The row's Download link is our own endpoint.
    const pdfPath = `/api/v2/billing/invoices/${agency.invoiceId}/pdf`;
    await expect(page.getByTestId(`link-billing-invoice-download-${agency.invoiceId}`)).toHaveAttribute("href", pdfPath);

    // View opens the invoice with its lines, VAT and a PAID stamp.
    await page.getByTestId(`button-billing-invoice-view-${agency.invoiceId}`).click();
    const modal = page.getByTestId("modal-billing-invoice");
    await expect(modal).toBeVisible();
    await expect(page.getByTestId("text-billing-invoice-number")).toHaveText(agency.invoiceNumber);
    await expect(modal).toContainText("Travana Starter plan");
    await expect(modal).toContainText("VAT at 20%");
    await expect(modal).toContainText("£20.00");
    await expect(page.getByTestId("text-billing-invoice-total")).toContainText("£120.00");
    await expect(page.getByTestId("stamp-billing-invoice")).toHaveText("PAID");
    await expect(modal).toContainText(`${agency.orgName} Ltd`);
    await expect(page.getByTestId("button-billing-invoice-email")).toBeEnabled();
    await expect(page.getByTestId("link-billing-invoice-pdf")).toHaveAttribute("href", pdfPath);

    // The PDF endpoint redirects to the (fake) Stripe file; it is never proxied.
    const pdf = await page.request.get(pdfPath, { maxRedirects: 0 });
    expect(pdf.status()).toBe(302);
    expect(pdf.headers()["location"]).toBe(agency.pdfUrl);
    expect(agency.pdfUrl).toContain(agency.stripeInvoiceId);

    await page.getByTestId("button-billing-invoice-close").click();
    await expect(modal).toBeHidden();

    // "Download all" lists the year's PDFs through our own endpoint.
    const year = new Date().getFullYear();
    const archive = await page.request.get(`/api/v2/billing/invoices/archive?year=${year}`);
    expect(archive.status()).toBe(200);
    expect(((await archive.json()) as { data: { invoices: { id: string; pdfPath: string }[] } }).data.invoices).toEqual([{ id: agency.invoiceId, number: agency.invoiceNumber, pdfPath }]);
  });

  test("another agency cannot read, open or download an invoice it does not own (404), and bad ids are refused", async ({ page }) => {
    const owner = await seedStripeAgencyWithInvoice();
    const other = await seedAgency();
    await signIn(page, other.adminEmail);

    for (const suffix of ["", "/pdf"]) {
      const res = await page.request.get(`/api/v2/billing/invoices/${owner.invoiceId}${suffix}`, { maxRedirects: 0 });
      expect(res.status(), `other agency ${suffix || "detail"}`).toBe(404);
    }
    // A random (valid) id is the same 404; a malformed or Stripe id never reaches a query.
    expect((await page.request.get(`/api/v2/billing/invoices/${randomUUID()}`)).status()).toBe(404);
    expect((await page.request.get(`/api/v2/billing/invoices/${owner.stripeInvoiceId}`)).status()).toBe(400);
    expect((await page.request.get(`/api/v2/billing/invoices/${owner.stripeInvoiceId}/pdf`)).status()).toBe(400);

    // The other agency's own list and archive stay empty, and it has nothing to preview.
    const year = new Date().getFullYear();
    const list = (await (await page.request.get(`/api/v2/billing/invoices?year=${year}`)).json()) as { data: { invoices: unknown[] } };
    expect(list.data.invoices).toEqual([]);
    const archive = (await (await page.request.get(`/api/v2/billing/invoices/archive?year=${year}`)).json()) as { data: { invoices: unknown[] } };
    expect(archive.data.invoices).toEqual([]);
    const upcoming = (await (await page.request.get("/api/v2/billing/invoices/upcoming")).json()) as { data: unknown };
    expect(upcoming.data).toBeNull();

    // The real owner still gets it.
    await signIn(page, owner.adminEmail);
    expect((await page.request.get(`/api/v2/billing/invoices/${owner.invoiceId}`)).status()).toBe(200);
  });
});
