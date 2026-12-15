import { apiCreateClient, signIn, uniqueSurname } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { waitForActivity } from "../helpers/activity-log";
import { queryRows, seedAgency, seedDealsAgency } from "../helpers/seed";

/** The agency owner's page at /agency/audit: title, subtitle, filters, table, states and paging. */
test.describe("audit log: the agency owner's page", () => {
  test("shows the title, the subtitle, the filters and the owner's own activity in UK time", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const surname = uniqueSurname();
    await apiCreateClient(page.request, { surename: surname });
    await signIn(page, agency.adminEmail);
    await waitForActivity(page, { q: surname }, () => true, "the client row");

    await page.goto("/agency/audit");
    await expect(page.getByTestId("text-audit-title")).toHaveText("Audit log", { timeout: 90_000 });
    await expect(page.getByTestId("text-audit-subtitle")).toHaveText("Everything people did in your agency in the last 7 days.");
    await expect(page.getByText("Coming soon")).toHaveCount(0);
    await expect(page.getByTestId("chip-activity-date-today")).toBeVisible();
    await expect(page.getByTestId("chip-activity-date-last7")).toHaveAttribute("aria-pressed", "true");
    for (const category of ["All", "Sign-in", "Deals", "Quotes", "Bookings", "Clients", "Team", "Settings", "Messages", "Exports"]) {
      await expect(page.getByRole("button", { name: category, exact: true })).toBeVisible();
    }
    await expect(page.getByTestId("select-activity-person")).toBeVisible();
    await expect(page.getByTestId("select-activity-agency")).toHaveCount(0);

    for (const header of ["When (UK time)", "Who", "Action", "What", "Details"]) await expect(page.getByRole("columnheader", { name: header })).toBeVisible();
    const row = page.getByTestId("row-activity-client.create").filter({ hasText: surname });
    await expect(row).toHaveCount(1, { timeout: 15_000 });
    await expect(row).toContainText("Ann Agent");
    await expect(row).toContainText("Client created");
    await expect(row.getByRole("cell").first()).toHaveText(/^\d{1,2} [A-Z][a-z]{2}, \d{2}:\d{2}$/);
  });

  test("category chips, the person select and the search narrow the table", async ({ page }) => {
    const agency = await seedDealsAgency();
    await signIn(page, agency.agentEmail);
    const surname = uniqueSurname();
    await apiCreateClient(page.request, { surename: surname });
    await signIn(page, agency.adminEmail);
    await waitForActivity(page, { q: surname }, () => true, "the client row");

    await page.goto("/agency/audit");
    await expect(page.getByTestId("row-activity-client.create").filter({ hasText: surname })).toHaveCount(1, { timeout: 90_000 });

    await page.getByTestId("chip-activity-category-Quotes").click();
    await expect(page.getByTestId("state-activity-empty")).toBeVisible();
    await page.getByTestId("chip-activity-category-Clients").click();
    await expect(page.getByTestId("row-activity-client.create").filter({ hasText: surname })).toHaveCount(1);
    await expect(page.getByTestId("row-activity-auth.sign_in")).toHaveCount(0);

    await page.getByTestId("chip-activity-category-all").click();
    await page.getByTestId("select-activity-person").selectOption({ label: "Ann Agent" });
    await expect(page.getByTestId("row-activity-client.create").filter({ hasText: surname })).toHaveCount(1);
    await page.getByTestId("select-activity-person").selectOption({ label: "Olive Owner" });
    await expect(page.getByTestId("row-activity-client.create")).toHaveCount(0);
    await page.getByTestId("select-activity-person").selectOption({ label: "Everyone" });

    await page.getByTestId("input-activity-search").fill(`${surname}-nothing`);
    await expect(page.getByTestId("state-activity-empty")).toBeVisible();
    await page.getByTestId("input-activity-search").fill(surname);
    await expect(page.getByTestId("row-activity-client.create").filter({ hasText: surname })).toHaveCount(1);
  });

  test("a search with no match shows the empty state, and 'Today' hides older rows", async ({ page }) => {
    const agency = await seedAgency();
    await queryRows(
      `insert into activity_log (org_id, actor_name, action, summary, created_at) values ($1, 'Old Timer', 'client.update', 'An edit from three days ago', now() - interval '3 days')`,
      [agency.orgId],
    );
    await signIn(page, agency.adminEmail);
    // Their own sign-in and the old edit are the only rows; search for something else.
    await page.goto("/agency/audit");
    await expect(page.getByTestId("text-audit-title")).toBeVisible({ timeout: 90_000 });
    await page.getByTestId("input-activity-search").fill("nothing-matches-this");
    await expect(page.getByTestId("state-activity-empty")).toBeVisible();

    await page.getByTestId("input-activity-search").fill("");
    await expect(page.getByText("An edit from three days ago")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("chip-activity-date-today").click();
    await expect(page.getByText("An edit from three days ago")).toHaveCount(0);
  });

  test("pages 25 at a time with Previous and Next", async ({ page }) => {
    const agency = await seedAgency();
    for (let i = 0; i < 30; i += 1) {
      await queryRows(
        `insert into activity_log (org_id, actor_name, action, summary, created_at) values ($1, 'Pager', 'client.update', $2, now() - ($3 || ' minutes')::interval)`,
        [agency.orgId, `Paged edit ${String(i).padStart(2, "0")}`, String(i + 1)],
      );
    }
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/audit");
    await expect(page.getByTestId("text-activity-page")).toContainText("Showing 1 to 25 of 3", { timeout: 90_000 });
    await expect(page.getByTestId("button-activity-prev")).toBeDisabled();
    await expect(page.getByTestId("row-activity-client.update")).toHaveCount(24); // the owner's own sign-in is the newest of the 31 rows
    await page.getByTestId("button-activity-next").click();
    await expect(page.getByTestId("text-activity-page")).toContainText("Showing 26 to");
    await expect(page.getByTestId("row-activity-client.update").first()).toBeVisible();
    await expect(page.getByTestId("button-activity-next")).toBeDisabled();
  });

  test("a server error shows a message with Try again", async ({ page }) => {
    const agency = await seedAgency();
    await signIn(page, agency.adminEmail);
    await page.route("**/api/v2/activity-log?*", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ success: false, message: "The log is down" }) }));
    await page.goto("/agency/audit");
    await expect(page.getByTestId("state-activity-error")).toContainText("The log is down", { timeout: 90_000 });
    await page.unroute("**/api/v2/activity-log?*");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("table-activity")).toBeVisible({ timeout: 15_000 });
  });
});
