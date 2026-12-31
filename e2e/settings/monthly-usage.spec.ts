import "../helpers/test-db-env";
import type { Page } from "@playwright/test";
import { signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { queryRows, seedAgency, seedMember, seedPlatformAdmin, setOrgPlan, unique, type SeededAgency } from "../helpers/seed";

/**
 * The Monthly usage page (/agency/usage, owner only): the four allowance cards, the day-by-day, by-type and by-agent
 * panels, the month switcher, the last six months, the two email switches and who is kept out.
 * Usage is seeded as usage_event rows; each test makes its own plan row with allowances and prices per extra.
 * Last month is the first tracked one (a WhatsApp event on its 1st), so months before it have no breakdowns.
 */

const MONTH_API = "/api/v2/usage/month";

interface Seeded extends SeededAgency {
  agentId: string;
}

async function addEvent(
  agency: SeededAgency,
  e: { userId: string | null; metric: string; type: string; count: number; source?: string; at?: string },
): Promise<void> {
  await queryRows(
    `insert into usage_event (org_id, branch_id, user_id, metric, type, source, count, occurred_at)
     values ($1, $2, $3, $4, $5, $6, $7, coalesce($8::timestamptz, now()))`,
    [agency.orgId, agency.branchId, e.userId, e.metric, e.type, e.source ?? "manual", e.count, e.at ?? null],
  );
}

/** A day in the month before the current London one, at midday. */
function lastMonthDay(day: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
  const [y, m] = today.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 2, day, 12)).toISOString();
}

async function seedUsage(): Promise<Seeded> {
  const agency = await seedAgency();
  const agent = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent", firstName: "Sam", lastName: "Patel" });
  const code = unique("usage").slice(0, 32);
  await queryRows(
    `insert into plans (code, name, price_cents, seat_limit, is_public, allowances, extra_prices)
     values ($1, 'E2E Usage', 4900, 10, false, $2::jsonb, $3::jsonb)`,
    [
      code,
      JSON.stringify({ whatsappMonthly: 10, smsMonthly: 20, socialMonthly: 5, scrapeMonthly: 8 }),
      JSON.stringify({ whatsappPence: 4, smsPence: 3, socialPence: 25, scrapePence: 2 }),
    ],
  );
  await setOrgPlan(agency.orgId, code, 10);
  // The agency's own text figure (a Super Admin override) wins over the plan's.
  await queryRows(`update organization set monthly_sms_credit_limit = 50 where id = $1`, [agency.orgId]);

  // Last month: over the WhatsApp allowance.
  await addEvent(agency, { userId: agency.adminId, metric: "whatsapp", type: "quote_link", count: 14, at: lastMonthDay(1) });
  // This month.
  await addEvent(agency, { userId: agent.id, metric: "whatsapp", type: "inbox_reply", count: 9 });
  await addEvent(agency, { userId: null, metric: "whatsapp", type: "birthday", count: 3, source: "auto" });
  await addEvent(agency, { userId: agency.adminId, metric: "sms", type: "manual", count: 5 });
  await addEvent(agency, { userId: agent.id, metric: "social", type: "facebook", count: 2 });
  await addEvent(agency, { userId: agent.id, metric: "scrape", type: "TUI", count: 3 });
  return { ...agency, agentId: agent.id };
}

async function openUsage(page: Page, email: string): Promise<void> {
  await signIn(page, email);
  await page.goto("/agency/usage");
  await expect(page.getByTestId("usage-card-whatsapp")).toBeVisible();
}

test.describe("monthly usage", () => {
  test("the owner sees four cards with this month's figures, and picking one changes the panels", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedUsage();
    await openUsage(page, agency.adminEmail);

    await expect(page.locator("[data-testid^='usage-card-']")).toHaveCount(4);
    const whatsapp = page.getByTestId("usage-card-whatsapp");
    await expect(whatsapp).toContainText("WhatsApp messages");
    await expect(whatsapp).toContainText("12of 10");
    await expect(whatsapp).toContainText("Over");
    await expect(whatsapp).toContainText("2 over allowance");
    await expect(whatsapp).toContainText("at 4p each");
    await expect(page.getByTestId("usage-card-sms")).toContainText("5of 50");
    await expect(page.getByTestId("usage-card-social")).toContainText("2of 5");
    await expect(page.getByTestId("usage-card-scrape")).toContainText("3of 8");
    await expect(page.getByTestId("usage-banner-over")).toContainText("2 WhatsApp messages over your allowance");
    await expect(page.getByText("AI tokens")).toHaveCount(0);

    await expect(page.getByTestId("usage-daily-chart")).toContainText("WhatsApp messages, day by day");
    await expect(page.getByTestId("usage-type-row")).toHaveCount(2);
    await expect(page.getByTestId("usage-type-row").first()).toContainText("Two-way chats with clients");
    await expect(page.getByTestId("usage-agent-row")).toHaveCount(2);
    await expect(page.getByTestId("usage-agent-row").first()).toContainText("Sam Patel");
    await expect(page.getByTestId("usage-agent-row").nth(1)).toContainText("Automatic");

    await page.getByTestId("usage-card-scrape").click();
    await expect(page.getByTestId("usage-daily-chart")).toContainText("Deal scrapes, day by day");
    await expect(page.getByTestId("usage-type-row")).toHaveCount(1);
    await expect(page.getByTestId("usage-type-row")).toContainText("TUI");
    await expect(page.getByTestId("usage-agent-row")).toHaveCount(1);
    await expect(page.getByTestId("usage-tips")).toContainText("Ways to use less scrapes");

    await expect(page.getByTestId("usage-allowance-row")).toHaveCount(4);
    await expect(page.getByTestId("usage-allowance-row").first()).toContainText("10 a month · then 4p each");
    await expect(page.getByTestId("usage-fit-verdict")).not.toBeEmpty();

    await page.getByTestId("usage-card-social").click();
    await page.getByTestId("button-usage-banner-see").click();
    await expect(page.getByTestId("usage-card-whatsapp")).toHaveAttribute("aria-selected", "true");
  });

  test("an agency with no text figure of its own follows the plan", async ({ page }) => {
    const agency = await seedUsage();
    await queryRows(`update organization set monthly_sms_credit_limit = null where id = $1`, [agency.orgId]);
    await openUsage(page, agency.adminEmail);

    await expect(page.getByTestId("usage-card-sms")).toContainText("5of 20");
    await expect(page.getByTestId("usage-page")).not.toContainText("(your own allowance)");
  });

  test("the month switcher stops at both ends and last month shows red in the history", async ({ page }) => {
    const agency = await seedUsage();
    await openUsage(page, agency.adminEmail);

    const prev = page.getByTestId("usage-month-prev");
    const next = page.getByTestId("usage-month-next");
    await expect(next).toBeDisabled();

    const history = page.getByTestId("usage-history-row");
    await expect(history).toHaveCount(6);
    await expect(history.first().getByTestId("usage-history-whatsapp")).toHaveText("14 / 10");
    await expect(history.first().getByTestId("usage-history-whatsapp")).toHaveAttribute("data-over", "true");
    await expect(history.first().getByTestId("usage-history-whatsapp")).toHaveCSS("color", "rgb(185, 28, 28)");
    await expect(history.nth(1).getByTestId("usage-history-social")).toHaveText("—");

    await prev.click();
    await expect(page.getByTestId("usage-month-sub")).toHaveText("Final figures");
    await expect(page.getByTestId("usage-card-whatsapp")).toContainText("14of 10");
    await expect(page.getByTestId("usage-card-whatsapp")).toContainText("Went over");
    await expect(page.getByTestId("usage-banner-over")).toHaveCount(0);

    await prev.click();
    await expect(page.getByTestId("usage-card-social")).toContainText("—");
    await expect(page.getByTestId("usage-breakdown-note").first()).toContainText("figures start on 1 ");

    for (let i = 0; i < 4; i += 1) await prev.click();
    await expect(prev).toBeDisabled();
    await expect(next).toBeEnabled();
  });

  test("the two email switches are on by default and stay as set after a reload", async ({ page }) => {
    const agency = await seedUsage();
    await openUsage(page, agency.adminEmail);

    const at80 = page.getByTestId("usage-alert-80");
    const over = page.getByTestId("usage-alert-over");
    await expect(at80).toHaveAttribute("aria-checked", "true");
    await expect(over).toHaveAttribute("aria-checked", "true");

    await at80.click();
    await expect(at80).toHaveAttribute("aria-checked", "false");
    await expect(over).toBeEnabled();
    await over.click();
    await expect(over).toHaveAttribute("aria-checked", "false");
    // The switch moves before the save answers, so wait for the saved row before reloading.
    await expect
      .poll(async () => {
        const [row] = await queryRows(`select email_at_80, email_when_over from org_usage_alert_settings where org_id = $1`, [agency.orgId]);
        return row;
      })
      .toEqual({ email_at_80: false, email_when_over: false });

    await page.reload();
    await expect(at80).toHaveAttribute("aria-checked", "false");
    await expect(over).toHaveAttribute("aria-checked", "false");
  });

  test("agents and branch managers don't get the page and get 403 from the API", async ({ page }) => {
    const agency = await seedAgency();
    const agent = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent" });
    const manager = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "branch_manager" });

    // The owner does have the entry, under Settings > Account Info, so its absence below means something.
    // Owners open on the agent menu; switch to the admin menu (as e2e/trip-explorer/menu.spec.ts does) to see Settings.
    await signIn(page, agency.adminEmail);
    await page.addInitScript(() => {
      window.localStorage.setItem("travana.menu-mode", "admin");
      window.sessionStorage.setItem("sidebar-collapsed", "false");
    });
    await page.goto("/agency/overview");
    await expect(page.getByTestId("nav-section-settings")).toBeVisible({ timeout: 90_000 });
    await page.getByTestId("nav-section-settings").click();
    await page.getByTestId("nav-section-account-info").click();
    await expect(page.getByTestId("nav-monthly-usage")).toBeVisible();

    for (const member of [agent, manager]) {
      await signIn(page, member.email);
      await page.goto("/");
      // Wait for their menu, and open Settings where they have it, before saying the entry is not there.
      await expect(page.locator('[data-testid="app-sidenav"] [data-testid^="nav-"]').first()).toBeVisible();
      const settings = page.getByTestId("nav-section-settings");
      if ((await settings.count()) > 0) {
        await settings.click();
        const accountInfo = page.getByTestId("nav-section-account-info");
        if ((await accountInfo.count()) > 0) await accountInfo.click();
      }
      await expect(page.getByTestId("nav-monthly-usage")).toHaveCount(0);

      await page.goto("/agency/usage");
      await expect(page.getByRole("navigation")).toBeVisible();
      await expect(page.getByTestId("usage-page")).toHaveCount(0);

      const res = await page.request.get(MONTH_API);
      expect(res.status(), `${member.email} ${MONTH_API}`).toBe(403);
    }
  });
});

test.describe("monthly usage: unlimited", () => {
  test("a Super Admin makes WhatsApp and texts unlimited: the page says so, nothing goes red and no alert shows", async ({ page }) => {
    const agency = await seedUsage();
    const superAdmin = await seedPlatformAdmin();
    await signIn(page, superAdmin.email);
    await page.goto(`/platform-admin/organizations/${agency.orgId}`);

    await page.getByTestId("tab-usage").click();
    const whatsappSwitch = page.getByTestId("switch-unlimited-whatsapp");
    await expect(whatsappSwitch).toHaveAttribute("aria-checked", "false", { timeout: 90_000 });
    await whatsappSwitch.click();
    await expect(whatsappSwitch).toHaveAttribute("aria-checked", "true");

    await page.getByTestId("tab-credits").click();
    const smsSwitch = page.getByTestId("switch-unlimited-sms");
    await smsSwitch.click();
    await expect(smsSwitch).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("text-monthly-limit")).toHaveText("Unlimited");

    await openUsage(page, agency.adminEmail);
    const whatsapp = page.getByTestId("usage-card-whatsapp");
    await expect(whatsapp).toContainText("12Unlimited");
    await expect(whatsapp).not.toContainText("Over");
    await expect(page.getByTestId("usage-card-sms")).toContainText("5Unlimited");
    await expect(page.getByTestId("usage-banner-over")).toHaveCount(0);
    await expect(page.getByTestId("usage-allowance-row").first()).toContainText("Unlimited");
    // Still counted, and the other metrics keep their allowances.
    await expect(page.getByTestId("usage-card-social")).toContainText("2of 5");
  });
});
