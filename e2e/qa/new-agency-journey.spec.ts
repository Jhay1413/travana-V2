/**
 * QA journey: one brand-new agency, created through /signup, taken from sign-up to day-to-day work through the real
 * screens (docs/agency-signup-to-live-flow.md). Nothing is seeded except the global reference data every run has.
 *
 * Checks do not stop the journey: they are written to e2e-results/qa/observations.jsonl (with console errors, failed
 * requests and actions over 3 s), and the last test fails if any check failed that is not a confirmed, annotated bug.
 * Only a step the story cannot continue without is a hard expect.
 *
 * Database reads (queryRows, tokens) are used to verify, and where noted to work around a step the screens cannot do.
 */
import type { Browser, Page } from "@playwright/test";
import { installBrowserGuard } from "../helpers/browser-guard";
import { BASE_URL } from "../helpers/env";
import { expect, fillSignupForm, loginViaUi, submitSignupForm, test } from "../helpers/fixtures";
import { check, emailedLink, note, observations, resetObservations, shot, timed, watch } from "./qa-recorder";
import { queryRows, randomIp } from "../helpers/seed";
import { chooseOption, chooseSearchable, dismissNotificationsPanel, pickDate, pressChip, setNumber } from "../helpers/ui";

test.describe.configure({ mode: "serial", timeout: 300_000 });

const tag = Date.now().toString(36).slice(-6);
const PASSWORD = "Qa-Journey-Passw0rd!";
const owner = { business: `Harbour Travel ${tag}`, first: "Olivia", last: "Owner", email: `qa-owner-${tag}@e2e.test` };
const agent = { first: "Aaron", last: "Agent", email: `qa-agent-${tag}@e2e.test`, phone: "07700900222" };
const manager = { first: "Maya", last: "Manager", email: `qa-manager-${tag}@e2e.test`, phone: "07700900333" };
const homeworker = { first: "Henry", last: "Homeworker", email: `qa-home-${tag}@e2e.test`, phone: "07700900444" };
const customer = { first: "Jess", last: `Traveller${tag.replace(/[^a-z]/g, "") || "q"}`, email: `qa-client-${tag}@e2e.test`, phone: "07700900777" };
const TITLE = `Majorca summer ${tag}`;
const LOST_TITLE = `Tenerife maybe ${tag}`;
const OPERATOR = "Jet2holidays";
const PRICE = "2600";

const state = { clientId: "", enquiryId: "", txnId: "", quoteId: "", shareUrl: "", bookingId: "", orgId: "", slug: "" };
let current = "setup";

test.beforeAll(() => resetObservations());
test.beforeEach(({ page }) => watch(page, () => current));

function step(name: string): string {
  current = name;
  return name;
}

async function login(page: Page, email: string): Promise<void> {
  await page.context().clearCookies();
  await loginViaUi(page, email, PASSWORD);
  await expect(page.getByTestId("button-login")).toBeHidden({ timeout: 60_000 });
}

/** A second person with no staff session (the customer). */
async function stranger(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 900 }, extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  await installBrowserGuard(context);
  await context.routeWebSocket(/\/vite-hmr/, () => {});
  const page = await context.newPage();
  watch(page, () => current);
  return page;
}

async function acceptInvite(page: Page, person: { first: string; last: string; email: string; phone: string }, s: string): Promise<void> {
  await page.context().clearCookies();
  const link = await emailedLink(person.email, "accept-invite");
  await check(s, "invite link points at this site", async () => expect(link.startsWith(BASE_URL)).toBe(true));
  await page.goto(link);
  await expect(page.getByTestId("text-accept-title")).toContainText(owner.business);
  await page.getByTestId("input-first-name").fill(person.first);
  await page.getByTestId("input-last-name").fill(person.last);
  await page.getByTestId("input-phone").fill(person.phone);
  await page.getByTestId("input-password").fill(PASSWORD);
  await timed(s, "accept invite", async () => {
    await page.getByTestId("button-accept-invite").click();
    await expect(page.getByRole("heading", { name: "You're all set" })).toBeVisible();
  });
  await page.getByTestId("button-continue-to-signin").click();
  await page.getByTestId("input-email").fill(person.email);
  await page.getByTestId("input-password").fill(PASSWORD);
  await page.getByTestId("button-login").click();
  await expect(page.getByTestId("button-login")).toBeHidden({ timeout: 60_000 });
}

const denied = (page: Page) => page.getByRole("heading", { name: /403.*Access denied/ });

/* ------------------------------------------------------------------------------------------------------------------ */

test("1. sign up, refuse an unverified sign-in, verify from the emailed link, sign in", async ({ page }) => {
  let s = step("1 Sign up");
  await page.goto("/signup");
  await expect(page.getByTestId("text-signup-title")).toBeVisible();

  await fillSignupForm(page, { businessName: owner.business, firstName: owner.first, lastName: owner.last, email: owner.email, password: "short" });
  await submitSignupForm(page);
  await check(s, "short password explained", () => expect(page.getByText("Use at least 8 characters.")).toBeVisible());
  await shot(page, "01-signup-short-password");

  await page.locator("#signup-password").fill(PASSWORD);
  await timed(s, "create account", async () => {
    await submitSignupForm(page);
    await expect(page).toHaveURL(/\/verify-email\?email=/);
  });
  await shot(page, "02-verify-pending");

  // A second sign-up with the same address.
  await page.goto("/signup");
  await fillSignupForm(page, { businessName: "Another Agency", firstName: "Zed", lastName: "Again", email: owner.email, password: PASSWORD });
  await submitSignupForm(page);
  await check(s, "taken email explained", () => expect(page.getByText("An account with this email already exists").first()).toBeVisible());
  await shot(page, "03-signup-taken-email");

  s = step("1 Sign in before verifying");
  await loginViaUi(page, owner.email, PASSWORD);
  await check(s, "unverified owner is told to verify their email", async () => {
    await expect(page).toHaveURL(/\/verify-email/);
    await expect(page.getByText(/verify|check your email/i).first()).toBeVisible();
  });
  await shot(page, "04-unverified-login");

  s = step("1 Verify email");
  const link = await emailedLink(owner.email, "verify-email");
  await check(s, "verification link points at this site", async () => expect(link.startsWith(BASE_URL)).toBe(true));
  await page.goto(link);
  await expect(page.getByTestId("text-verify-confirm-title")).toHaveText("Email verified");
  await shot(page, "05-email-verified");
  await page.getByTestId("button-continue-to-signin").click();
  await page.getByTestId("input-email").fill(owner.email);
  await page.getByTestId("input-password").fill(PASSWORD);
  await timed(s, "first sign-in", async () => {
    await page.getByTestId("button-login").click();
    await expect(page).toHaveURL(/\/onboarding$/);
  });

  const [org] = await queryRows<{ id: string; slug: string }>(`select o.id, o.slug from organization o join "user" u on u.org_id = o.id where u.email = $1`, [owner.email]).catch(
    async () => queryRows<{ id: string; slug: string }>(`select id, slug from organization where name = $1`, [owner.business]),
  );
  state.orgId = org.id;
  state.slug = org.slug;
});

test("2. onboarding wizard: single shop, one agent, done, dashboard checklist", async ({ page }) => {
  const s = step("2 Onboarding wizard");
  await login(page, owner.email);
  await expect(page.getByRole("heading", { name: "Welcome to Travana" })).toBeVisible();
  await check(s, "business name and email prefilled from sign-up", async () => {
    await expect(page.getByLabel(/Business name/i)).toHaveValue(owner.business);
    await expect(page.getByLabel(/email/i).first()).toHaveValue(owner.email);
  });
  await page.getByLabel("Phone", { exact: true }).fill("0191 000 0000");
  await page.getByLabel("Address", { exact: true }).fill("12 High Street, Newcastle");
  await shot(page, "06-wizard-business");
  await timed(s, "save business step", async () => {
    await page.getByRole("button", { name: /^Next/ }).click();
    await expect(page.getByRole("heading", { name: "Invite your agents" })).toBeVisible();
  });

  await check(s, "the owner can tick I also sell, and only a Branch Manager row offers Also sells", async () => {
    await expect(page.getByTestId("check-owner-sells")).not.toBeChecked();
    await expect(page.getByTestId("check-also-sells-1")).toBeVisible();
    await expect(page.getByTestId("check-also-sells-2")).toHaveCount(0);
  });

  // Row 1 (branch manager by default) is left empty on purpose: only one agent is invited.
  await page.getByLabel("First name, person 2").fill(agent.first);
  await page.getByLabel("Last name, person 2").fill(agent.last);
  await page.getByLabel("Email address, person 2").fill(agent.email);
  await shot(page, "07-wizard-agents");
  await page.getByRole("button", { name: /Send invite/ }).click();
  await timed(s, "send invite", () => expect(page.getByRole("heading", { name: "You're all set" })).toBeVisible());
  await check(s, "done step says one invite was sent", () => expect(page.getByText(/^1 invite sent\./)).toBeVisible());
  await shot(page, "08-wizard-done");

  await timed(s, "go to dashboard", async () => {
    await page.getByRole("button", { name: /Go to dashboard/ }).click();
    await expect(page).toHaveURL(/\/agency\/overview$/);
  });
  const checklist = page.getByTestId("setup-checklist").first();
  await check(s, "setup checklist is on the dashboard", () => expect(checklist).toBeVisible());
  await page.waitForTimeout(1500);
  await shot(page, "09-dashboard-first-visit");
  note({ kind: "note", step: s, what: "checklist text after wizard", detail: (await checklist.innerText().catch(() => "missing")).replace(/\n+/g, " | ") });
});

test("3a. business profile: fill details, colour, save, completeness", async ({ page }) => {
  const s = step("3 Business profile");
  await login(page, owner.email);
  await page.goto("/agency/profile");
  const ring = page.getByTestId("profile-completeness");
  await expect(ring).toBeVisible({ timeout: 90_000 });
  const before = await ring.innerText();
  await shot(page, "10-profile-before");

  await check(s, "colour can be changed", async () => {
    const colour = page.locator('[data-testid^="input-colour-"]').first();
    await colour.fill("#0f766e");
    await expect(page.getByTestId("button-save-profile")).toBeEnabled();
  });
  await page.getByTestId("profile-tab-details").click();
  await check(s, "address from the wizard is on the profile", () => expect(page.getByRole("textbox", { name: "Address line 1" })).toHaveValue("12 High Street, Newcastle"));
  await page.getByTestId("input-profile-companyNumber").fill("01234567");
  await page.getByTestId("input-profile-vatNumber").fill("GB 123 4567 89");
  await page.getByTestId("input-profile-abta").fill("P1234");
  await page.getByTestId("input-profile-atol").fill("5678");
  await page.getByTestId("input-profile-about").fill("Family travel agents by the harbour.");
  await shot(page, "11-profile-details");
  await page.getByTestId("profile-tab-contact").click();
  await page.getByTestId("input-profile-whatsappNumber").fill("07700 900456");
  await page.getByTestId("input-profile-emergencyPhone").fill("0191 000 1111");
  await page.getByTestId("input-social-instagram").fill("@harbourtravel");
  await page.getByTestId("profile-tab-legal").click();
  await page.getByTestId("input-legal-termsUrl").fill("https://example.com/terms");
  await page.getByTestId("input-legal-privacyUrl").fill("https://example.com/privacy");
  await timed(s, "save profile", async () => {
    await page.getByTestId("button-save-profile").click();
    await expect(page.getByTestId("profile-status")).toHaveText("Saved.");
  });
  await check(s, "completeness is 83% with only the two images missing", async () => {
    await expect(ring).toContainText("83% complete");
    await expect(page.getByTestId("profile-tab-dot-brand")).toBeVisible();
    for (const id of ["details", "contact", "legal"]) await expect(page.getByTestId(`profile-tab-dot-${id}`)).toHaveCount(0);
  });
  note({ kind: "note", step: s, what: "completeness before -> after", detail: `${before} -> ${await ring.innerText()}`.replace(/\n+/g, " | ") });
  await page.reload();
  await check(s, "saved values survive a reload", async () => {
    await expect(ring).toContainText("83% complete", { timeout: 60_000 });
    await page.getByTestId("profile-tab-details").click();
    await expect(page.getByTestId("input-profile-companyNumber")).toHaveValue("01234567");
  });
  await shot(page, "12-profile-saved");
});

test("3b. team: invite a branch manager and a homeworker, seats, Also sells", async ({ page }) => {
  const s = step("3 Teams and roles");
  await login(page, owner.email);
  await page.goto("/agency/team");
  await expect(page.getByTestId("team-page")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId("team-table-card")).toBeVisible();
  const seats = () => page.getByTestId("seats-summary").or(page.getByTestId("team-seats-value")).first().innerText().catch(() => "no seats line");
  const seatsBefore = await seats();
  await check(s, "seats line shows 2 / 10 (owner + pending agent)", () => expect(page.getByTestId("team-page")).toContainText(/2 \/ 10/));
  await shot(page, "13-team-before");

  for (const [person, role, home] of [
    [manager, "branch_manager", false],
    [homeworker, "homeworker", true],
  ] as const) {
    await page.getByTestId("team-invite-button").click();
    await expect(page.getByTestId("team-invite-card")).toBeVisible();
    await page.getByTestId("team-invite-name").fill(`${person.first} ${person.last}`);
    await page.getByTestId("team-invite-email").fill(person.email);
    if (home) {
      // The homeworker is picked either as a role or as "works from home".
      const roleChip = page.getByTestId("team-invite-role-homeworker");
      if (await roleChip.count()) await roleChip.click();
      else await page.getByTestId("team-invite-base-home").click();
    } else {
      await page.getByTestId(`team-invite-role-${role}`).click();
    }
    if (home) {
      await check(
        s,
        "the missing-share message names the field the way its label does",
        async () => {
          await page.getByTestId("team-invite-send").click();
          await expect(page.getByTestId("team-invite-error")).toContainText(/commission share/i, { timeout: 3000 });
        },
        "Field is labelled 'Commission share they keep, %' but the error says 'Profit share is required'",
      );
      await page.getByTestId("team-invite-card").getByLabel(/Commission share/).fill("50");
    }
    await shot(page, home ? "15-team-invite-homeworker" : "14-team-invite-manager");
    await check(s, `${role} can be invited from the card and appears in the table without a reload`, async () => {
      await timed(s, `invite ${role}`, async () => {
        const answer = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === (home ? "/api/v2/homeworkers" : "/api/v2/invites"), { timeout: 30_000 });
        await page.getByTestId("team-invite-send").click();
        expect((await answer).status()).toBe(201);
      });
      await expect(page.getByTestId("team-table-card")).toContainText(`${person.first} ${person.last}`);
    });
    if (await page.getByTestId("team-invite-card").isVisible()) await shot(page, `15b-team-invite-${role}-after-send`);
    await page.reload();
    await expect(page.getByTestId("team-table-card")).toBeVisible();
  }
  await check(s, "seats line shows 4 / 10", () => expect(page.getByTestId("team-page")).toContainText(/4 \/ 10/));
  note({ kind: "note", step: s, what: "seats before -> after", detail: `${seatsBefore} -> ${await seats()}`.replace(/\n+/g, " | ") });
  await shot(page, "16-team-after");

  // "Also sells" for the owner.
  const [me] = await queryRows<{ id: string }>(`select id from "user" where email = $1`, [owner.email]);
  note({ kind: "note", step: s, what: "owner menu before Also sells", detail: (await page.locator('[data-testid^="nav-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))).join(", ") });
  await check(s, "owner can turn on Also sells from their own Manage panel", async () => {
    await page.getByTestId(`team-manage-${me.id}`).click();
    const sells = page.getByTestId("manage-sells");
    await expect(sells).toBeEnabled();
    await timed(s, "toggle Also sells", async () => {
      await sells.click();
      const confirm = page.getByRole("alertdialog").getByRole("button").last();
      if (await confirm.isVisible().catch(() => false)) await confirm.click();
      await expect(sells).toBeChecked();
    });
  });
  await shot(page, "17-team-also-sells");
  await check(s, "owner row shows the Also sells pill", () => expect(page.getByTestId(`team-role-${me.id}`)).toContainText("Also sells"));
  await page.goto("/pipeline");
  await check(s, "owner who sells can open the pipeline", () => expect(page.getByTestId("pipeline-column-enquiry")).toBeVisible({ timeout: 60_000 }));
  await shot(page, "18-owner-pipeline");
  note({ kind: "note", step: s, what: "owner menu after Also sells", detail: (await page.locator('[data-testid^="nav-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))).join(", ") });
});

test("3c. tour operators: set the agency commission", async ({ page }) => {
  const s = step("3 Tour operators");
  await login(page, owner.email);
  await page.goto("/agency/tour-operators");
  await expect(page.getByTestId("tour-operators-page")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId("input-search-operators")).toBeVisible();
  const count = Number((await queryRows<{ n: string }>(`select count(*)::text n from org_tour_operator where org_id = $1`, [state.orgId]))[0].n);
  note({ kind: "note", step: s, what: "operators linked at sign-up", detail: String(count) });
  await check(s, "the standard catalogue (about 150) is linked", async () => expect(count).toBeGreaterThan(140));
  await shot(page, "19-operators");
  await page.getByTestId("input-search-operators").fill(OPERATOR);
  const row = page.locator('[data-testid^="operator-row-"], [data-testid^="operator-card-"]').filter({ hasText: OPERATOR }).first();
  await expect(row).toBeVisible();
  await row.locator('[data-testid^="edit-"]').click();
  const form = page.getByTestId("operator-edit-form");
  await form.getByLabel("Commission Rate (%)").fill("12.5");
  await timed(s, "save commission", async () => {
    await form.getByTestId("button-save-operator").click();
    await expect(form).toHaveCount(0);
  });
  await check(s, "new rate shows on the row", () => expect(row).toContainText("12.5%"));
  await check(s, "saving gives feedback", () => expect(page.getByText(`${OPERATOR} saved`).first()).toBeVisible({ timeout: 5000 }));
  await shot(page, "20-operators-saved");
});

test("3d. targets: set this month's target and see the checklist tick", async ({ page }) => {
  const s = step("3 Targets");
  await login(page, owner.email);
  await page.goto("/agency/targets");
  await expect(page.getByTestId("targets-editor")).toBeVisible({ timeout: 90_000 });
  await shot(page, "21-targets-before");
  const month = new Date().getMonth() + 1;
  const head = await page.getByTestId("targets-editor-head").innerText();
  note({ kind: "note", step: s, what: "editor opens on", detail: head });
  const year = new Date().getFullYear();
  if (!head.includes(String(year))) note({ kind: "note", step: s, what: "editor defaults to next year, not the year of the checklist", detail: head });
  await check(s, "this month can be typed and saved", async () => {
    await page.getByTestId(`targets-year-${year}`).click();
    // The year buttons only change the month view; a row's Edit opens that year in the editor.
    await page.locator('[data-testid^="targets-edit-"]').last().click();
    await expect(page.getByTestId("targets-editor-head")).toContainText(String(year));
    const field = page.getByTestId(`targets-month-${month}`);
    await field.fill("5000");
    await timed(s, "save target", async () => {
      await page.getByTestId("targets-save").click();
      await expect(page.getByTestId("targets-saved")).not.toHaveText("");
    });
  });
  note({ kind: "note", step: s, what: "save message", detail: await page.getByTestId("targets-saved").innerText().catch(() => "") });
  await shot(page, "22-targets-saved");
  await page.goto("/agency/overview");
  const checklist = page.getByTestId("setup-checklist").first();
  await expect(checklist).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  note({ kind: "note", step: s, what: "checklist after profile, team and target", detail: (await checklist.innerText()).replace(/\n+/g, " | ") });
  await check(s, "checklist ticks the target item", () => expect(checklist.getByRole("button", { name: "Set targets" })).toHaveCount(0, { timeout: 8000 }));
  await shot(page, "23-checklist-after-target");
});

test("3e. integrations, inbox notice, messages, billing and usage", async ({ page }) => {
  let s = step("3 Integrations");
  await login(page, owner.email);
  await page.goto("/agency/integrations");
  await check(s, "integrations page loads", () => expect(page.getByTestId("integrations-page")).toBeVisible({ timeout: 60_000 }));
  await page.waitForTimeout(2000);
  await shot(page, "24-integrations");
  note({ kind: "note", step: s, what: "page text", detail: (await page.getByTestId("integrations-page").innerText().catch(() => "")).replace(/\n+/g, " | ").slice(0, 600) });

  s = step("3 Inbox with no channels");
  await page.goto("/conversations");
  await check(s, "inbox shows No channels connected yet", () => expect(page.getByTestId("inbox-no-channels")).toContainText("No channels connected yet", { timeout: 30_000 }));
  await check(s, "inbox does not claim everything is answered", () => expect(page.getByText("Everything is answered. Nice work.")).toHaveCount(0));
  await page.waitForTimeout(3000);
  const badge = await page.getByTestId("badge-nav-conversations").allInnerTexts();
  const counts: string[] = [];
  for (const url of ["/api/v2/conversations/badge-counts", "/api/v2/portal-conversations/badge-counts"]) {
    const res = await page.request.get(url);
    counts.push(`${url} ${res.status()} ${(await res.text()).slice(0, 250)}`);
  }
  note({ kind: "note", step: s, what: "inbox badge of an agency with no messages", detail: `badge=${badge.join(",") || "none"}; ${counts.join(" ; ")}` });
  await check(s, "no unread badge on a brand-new inbox", () => expect(page.getByTestId("badge-nav-conversations")).toHaveCount(0, { timeout: 3000 }));
  await check(s, "a brand-new inbox lists no conversations", () => expect(page.locator('[data-testid^="conversation-row-"]')).toHaveCount(0, { timeout: 3000 }));
  await shot(page, "25-inbox-no-channels");
  await check(s, "Connect button opens Integrations", async () => {
    await timed(s, "connect button", async () => {
      await page.getByTestId("inbox-connect-channel").click();
      await expect(page).toHaveURL(/\/agency\/integrations$/);
      await expect(page.getByTestId("integrations-page")).toBeVisible();
    });
  });

  s = step("3 Messages");
  await page.goto("/agency/messages");
  await check(s, "messages page loads", () => expect(page.getByTestId("message-centre-page")).toBeVisible({ timeout: 60_000 }));
  await shot(page, "26-messages");
  await check(s, "Automatic tab opens", async () => {
    if (!(await page.getByTestId("auto-table").isVisible().catch(() => false))) await page.getByRole("tab", { name: /Automatic/i }).or(page.getByRole("button", { name: /^Automatic/i })).first().click();
    await expect(page.getByTestId("auto-table")).toBeVisible();
  });
  const rows = page.locator('[data-testid^="auto-row-"]');
  await check(s, "Edit opens a pop-up", async () => {
    await page.getByTestId("auto-row-booking_confirmation").getByRole("button", { name: /Edit/ }).click();
    await expect(page.getByTestId("auto-editor-dialog")).toBeVisible({ timeout: 8000 });
  });
  await shot(page, "27-messages-edit-popup");
  const dialog = page.getByTestId("auto-editor-dialog");
  if (await dialog.isVisible().catch(() => false)) {
    note({ kind: "note", step: s, what: "edit pop-up text", detail: (await dialog.innerText()).replace(/\n+/g, " | ").slice(0, 600) });
    await check(s, "pop-up closes with Escape", async () => {
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    });
  }
  const sw = page.getByTestId("auto-switch-booking_confirmation").getByRole("switch");
  note({ kind: "note", step: s, what: "switches", detail: `${await rows.count()} rows; booking confirmation aria-disabled=${await sw.getAttribute("aria-disabled").catch(() => "?")}; held: ${await page.getByTestId("auto-held-booking_confirmation").innerText().catch(() => "none")}` });
  await check(s, "a locked Send on switch says why", async () => {
    if ((await sw.getAttribute("aria-disabled")) === "true") await expect(page.getByTestId("auto-held-booking_confirmation")).toBeVisible();
    else {
      await sw.click();
      await expect(sw).toBeChecked();
    }
  });
  await shot(page, "28-messages-switch");

  s = step("3 Billing");
  await page.goto("/agency/billing");
  await check(s, "billing page loads", () => expect(page.getByTestId("page-agency-billing")).toBeVisible({ timeout: 60_000 }));
  await page.waitForTimeout(1500);
  await check(s, "no error on billing", () => expect(page.getByTestId("text-billing-error")).toHaveCount(0));
  await shot(page, "29-billing");
  note({ kind: "note", step: s, what: "page text", detail: (await page.getByTestId("page-agency-billing").innerText().catch(() => "")).replace(/\n+/g, " | ").slice(0, 700) });

  s = step("3 Monthly usage");
  await page.goto("/agency/usage");
  await check(s, "usage page loads", () => expect(page.getByTestId("usage-page")).toBeVisible({ timeout: 60_000 }));
  await page.waitForTimeout(1500);
  await check(s, "no error on usage", () => expect(page.getByTestId("usage-error")).toHaveCount(0));
  await shot(page, "30-usage");
  note({ kind: "note", step: s, what: "page text", detail: (await page.getByTestId("usage-page").innerText().catch(() => "")).replace(/\n+/g, " | ").slice(0, 700) });
});

test("4a. the agent accepts the invite, creates a client and an enquiry", async ({ page }) => {
  let s = step("4 Agent accepts invite");
  await acceptInvite(page, agent, s);
  await check(s, "agent lands on the agent dashboard", () => expect(page).toHaveURL(/\/agent-overview$/));
  await page.waitForTimeout(1500);
  await shot(page, "31-agent-dashboard");

  s = step("4 Create client");
  await page.goto("/clients");
  await page.getByTestId("button-primary-action").click();
  await page.getByTestId("button-primary-action-client").click();
  await page.getByTestId("input-first-name").fill(customer.first);
  await page.getByTestId("input-last-name").fill(customer.last);
  await page.getByTestId("input-phone").fill(customer.phone);
  await page.getByTestId("input-email").fill(customer.email);
  await shot(page, "32-client-form");
  await timed(s, "save client", async () => {
    await page.getByTestId("button-save-client").click();
    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
  });
  await expect(page.getByTestId("client-center-header")).toContainText(`${customer.first} ${customer.last}`);
  state.clientId = page.url().split("/").pop()!;
  await shot(page, "33-client-page");

  s = step("4 Create enquiry");
  await page.getByTestId("client-index-create").click();
  await page.getByTestId("client-index-create-enquiry").click();
  const drawer = page.getByTestId("enquiry-drawer");
  await drawer.getByTestId("input-enquiry-title").fill(TITLE);
  await chooseSearchable(page, drawer.getByTestId("select-enquiry-country"), "Spain", { multi: true });
  await chooseSearchable(page, drawer.getByTestId("select-enquiry-destination"), "Majorca", { multi: true });
  await pickDate(page, drawer.getByTestId("input-travel-date"), "2027-07-05");
  await setNumber(drawer.getByTestId("input-adults"), 2);
  await pressChip(drawer.getByTestId("select-board-basis"), "All Inclusive");
  await drawer.getByTestId("input-budget").fill("2600");
  await shot(page, "34-enquiry-form");
  await timed(s, "save enquiry", async () => {
    await drawer.getByTestId("form-drawer-submit").click();
    await expect(page.getByText("Enquiry created successfully").first()).toBeVisible();
  });
  await check(s, "enquiry shows on the client page without a reload", () => expect(page.getByTestId("all-holidays-panel").getByText(TITLE)).toBeVisible());
  const [enq] = await queryRows<{ id: string; transaction_id: string }>(`select id, transaction_id from enquiry_table where title = $1`, [TITLE]);
  state.enquiryId = enq.id;
  state.txnId = enq.transaction_id;
  await shot(page, "35-enquiry-saved");
});

test("4b. convert to quote with an operator, check profit, share it, find it in the pipeline", async ({ page }) => {
  let s = step("4 Convert to quote");
  await login(page, agent.email);
  await page.goto(`/clients/${state.clientId}?holiday=enquiry:${state.enquiryId}`);
  await page.getByTestId("holiday-top-actions").getByTestId("client-header-actions").click();
  await page.getByRole("menuitem", { name: "Convert to Quote" }).click();
  const drawer = page.getByTestId("convert-enquiry-drawer");
  await expect(drawer.getByTestId("input-drawer-title")).toHaveValue(TITLE);
  await chooseSearchable(page, drawer.getByRole("combobox").filter({ hasText: "Select operator" }), OPERATOR, { search: OPERATOR });
  await drawer.getByTestId("drawer-costing-price").fill(PRICE);
  await page.waitForTimeout(800);
  await check(s, "commission is filled from the agency's 12.5% (GBP 325)", () => expect(drawer.getByTestId("drawer-costing-commission")).toHaveValue(/^325(\.00)?$/, { timeout: 5000 }));
  await check(s, "total profit reads 325", () => expect(drawer.getByTestId("drawer-total-profit")).toContainText("325", { timeout: 5000 }));
  note({ kind: "note", step: s, what: "costing summary", detail: (await drawer.getByTestId("drawer-costing-summary").innerText().catch(() => "")).replace(/\n+/g, " | ") });
  await drawer.getByTestId("drawer-section-costings").scrollIntoViewIfNeeded().catch(() => {});
  await shot(page, "36-quote-form");
  await timed(s, "save quote", async () => {
    await drawer.getByTestId("form-drawer-submit").click();
    await expect(page).toHaveURL(/holiday=quote:/);
  });
  state.quoteId = new URL(page.url()).searchParams.get("holiday")!.split(":")[1];
  await expect(page.getByTestId("holiday-top-bar")).toBeVisible();
  await page.waitForTimeout(1500);
  const [q] = await queryRows<{ sales_price: string; package_commission: string; quote_status: string }>(`select sales_price, package_commission, quote_status from quote_table where id = $1`, [state.quoteId]);
  note({ kind: "note", step: s, what: "saved quote", detail: JSON.stringify(q) });
  await shot(page, "37-quote-page");

  s = step("4 Share quote");
  await page.getByTestId("holiday-top-share").click();
  const share = page.getByTestId("dialog-share-quote");
  await expect(share).toBeVisible();
  await check(s, "share link is produced", () => expect(share.getByTestId("input-share-link")).toHaveValue(/\/view-quote\/.+/, { timeout: 15_000 }));
  state.shareUrl = await share.getByTestId("input-share-link").inputValue();
  await page.waitForTimeout(1500);
  note({ kind: "note", step: s, what: "share dialog", detail: (await share.innerText()).replace(/\n+/g, " | ") });
  await shot(page, "38-share-dialog");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const send = share.getByTestId("button-copy-share-link");
  if (await send.isEnabled().catch(() => false)) {
    await send.click();
    await page.waitForTimeout(2500);
    await shot(page, "39-share-sent");
    await check(
      s,
      "button does not say Sent when nothing was sent",
      async () => {
        await send.click();
        await expect(share.getByTestId("whatsapp-fallback")).toBeVisible({ timeout: 10_000 });
        await expect(send).not.toHaveText("Sent", { timeout: 1000 });
      },
      "Share Quote button reads 'Sent' while the dialog says WhatsApp is not connected (QuoteShareDialog.tsx uses shareCopied)",
    );
    note({ kind: "note", step: s, what: "after Send", detail: (await page.locator("body").innerText()).split("\n").filter((l) => /sent|copied|whatsapp|couldn|text/i.test(l)).slice(0, 8).join(" | ") });
  } else {
    await check(s, "with no channel connected the link can still be copied", async () => {
      await share.getByTestId("button-copy-link-only").click();
      await expect(page.getByText(/copied/i).first()).toBeVisible({ timeout: 5000 });
    });
    await shot(page, "39-share-copy-only");
  }
  await page.keyboard.press("Escape");

  s = step("4 Pipeline");
  await page.goto("/pipeline");
  await check(s, "deal is in the Quoted column", () => expect(page.getByTestId("pipeline-column-quoted").getByTestId(`pipeline-card-${state.txnId}`)).toBeVisible({ timeout: 30_000 }));
  note({ kind: "note", step: s, what: "card text", detail: (await page.getByTestId(`pipeline-card-${state.txnId}`).innerText().catch(() => "")).replace(/\n+/g, " | ") });
  await shot(page, "40-pipeline-quoted");
});

test("5. the customer opens the public link, signs in to the portal and accepts", async ({ browser }) => {
  let s = step("5 Public quote link");
  const page = await stranger(browser);
  await check(s, "share link points at this site", async () => expect(state.shareUrl.startsWith(BASE_URL)).toBe(true));
  const path = new URL(state.shareUrl).pathname;
  await timed(s, "open public quote", async () => {
    await page.goto(path);
    await expect(page.getByTestId("page-public-quote")).toBeVisible({ timeout: 60_000 });
  });
  await check(s, "price is shown as GBP 2,600", () => expect(page.getByTestId("page-public-quote")).toContainText("2,600"));
  await check(s, "the agency name is shown", () => expect(page.getByTestId("public-quote-header")).toContainText(owner.business));
  await check(s, "cost and commission are not shown", () => expect(page.getByTestId("page-public-quote")).not.toContainText(/commission|325/i));
  await check(s, "journey has no doubled words", () => expect(page.getByTestId("page-public-quote")).not.toContainText("to to be confirmed"), "Flight with no airports reads 'To be confirmed to to be confirmed' (quote-journey.ts)");
  await shot(page, "41-public-quote");

  s = step("5 Customer portal sign-in");
  await page.addInitScript(() => localStorage.setItem("portal_setup_wizard_done", "1"));
  await check(s, "customer signs in with email and last 4 phone digits, then chooses a PIN", async () => {
    await page.goto(`/portal/login?org=${state.slug}`);
    await page.getByTestId("input-email").fill(customer.email);
    await page.getByTestId("input-pin").fill(customer.phone.slice(-4));
    await page.getByTestId("button-login").click();
    await expect(page.getByTestId("input-new-pin")).toBeVisible();
    await shot(page, "42-portal-choose-pin");
    await page.getByTestId("input-new-pin").fill("9073");
    await page.getByTestId("input-confirm-pin").fill("9073");
    await page.getByTestId("button-save-pin").click();
    await expect(page.getByTestId("input-new-pin")).toHaveCount(0);
  });
  await page.waitForTimeout(2000);
  await shot(page, "43-portal-home");

  await page.goto("/portal/quotes");
  await page.waitForTimeout(3000);
  // Interest tags are platform data: a brand-new database has none, and other specs of a full run may have added some.
  const tags = await queryRows<{ n: string }>(`select count(*)::text n from tags`);
  note({ kind: "note", step: s, what: "interest tags in the database", detail: tags[0].n });
  if (Number(tags[0].n) === 0) {
    await check(s, "with nothing to choose, the customer is not sent to the interests step", () => expect(page).toHaveURL(/\/portal\/quotes$/, { timeout: 3000 }));
    await check(s, "the interests page opened directly has a working Continue", async () => {
      await page.goto("/portal/tags");
      await expect(page.getByTestId("interests-none")).toBeVisible();
      await shot(page, "44a-portal-interests");
      await page.getByTestId("button-save-interests").click();
      await expect(page).toHaveURL(/\/portal$/);
    });
    await page.goto("/portal/quotes");
  } else if (/\/portal\/tags/.test(page.url())) {
    await check(s, "picking an interest lets the customer continue", async () => {
      await page.locator('[data-testid^="button-interest-tag-"]').first().click();
      await page.getByRole("button", { name: /Continue/i }).click();
      await expect(page).not.toHaveURL(/\/portal\/tags/);
    });
    await page.goto("/portal/quotes");
  }
  await check(s, "the sent quote is listed in the portal", () => expect(page.getByTestId(`quote-card-${state.quoteId}`)).toBeVisible({ timeout: 15_000 }));
  await shot(page, "44-portal-quotes");

  s = step("5 Customer accepts");
  await check(s, "customer says I'm interested (accept)", async () => {
    const card = page.getByTestId(`quote-card-${state.quoteId}`);
    if (await card.isVisible().catch(() => false)) await card.click();
    else await page.goto(path);
    const button = page.getByTestId("button-interested").first();
    await expect(button).toBeVisible();
    await timed(s, "accept quote", async () => {
      await button.click();
      // Some layouts open a note box first.
      const submit = page.getByTestId("button-interested-submit");
      if (await submit.isVisible().catch(() => false)) await submit.click();
      await expect
        .poll(async () => (await queryRows(`select 1 from quote_customer_actions where quote_id = $1 and action_type = 'accepted'`, [state.quoteId]).catch(() => [])).length, { timeout: 10_000 })
        .toBeGreaterThan(0);
    });
  });
  await page.waitForTimeout(1500);
  await shot(page, "45-portal-accepted");
  await page.context().close();
});

test("6. agent sees the acceptance, books, adds a passenger; client page and pipeline", async ({ page }) => {
  let s = step("6 Agent sees acceptance");
  await login(page, agent.email);
  await dismissNotificationsPanel(page, 4000).catch(() => {});
  await page.goto(`/clients/${state.clientId}?holiday=quote:${state.quoteId}`);
  await expect(page.getByTestId("holiday-stage-box")).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2000);
  note({ kind: "note", step: s, what: "stage box", detail: (await page.getByTestId("holiday-stage-box").innerText()).replace(/\n+/g, " | ") });
  await check(s, "quote page shows the customer accepted it", () => expect(page.getByTestId("holiday-stage-box").getByRole("listitem").filter({ hasText: "Accepted" })).toContainText(/Jess|customer|\d/i));
  await check(s, "no manual 'Mark accepted' once the customer accepted", () => expect(page.getByTestId("button-mark-accepted")).toHaveCount(0));
  await shot(page, "46-agent-sees-accepted");

  s = step("6 Convert to booking");
  await page.getByTestId("holiday-top-convert").click();
  const dialog = page.getByTestId("dialog-convert-booking");
  await dialog.getByLabel("HAYS Ref").fill("hay 2468135");
  await dialog.getByLabel(/^Supplier Ref/).fill("JET2 778899");
  await shot(page, "47-convert-dialog");
  await timed(s, "confirm booking", async () => {
    await dialog.getByRole("button", { name: "Confirm booking" }).click();
    await expect(page).toHaveURL(/holiday=booking:/);
  });
  state.bookingId = new URL(page.url()).searchParams.get("holiday")!.split(":")[1];
  await check(s, "confirmation message names the HAYS ref", () => expect(page.getByText("HAY-2468135").first()).toBeVisible());
  await page.waitForTimeout(1500);
  await shot(page, "48-booking-page");

  s = step("6 Passengers");
  await page.goto(`/clients/${state.clientId}`);
  await check(s, "a second passenger can be added", async () => {
    // The Title list reads "Mr." beside "Mrs", "Ms", "Miss".
    await page.getByTestId("button-add-passenger").click();
    const d = page.getByTestId("dialog-passenger");
    await chooseOption(page, d.getByTestId("select-passenger-title"), "Mr.");
    await d.getByTestId("input-passenger-first-name").fill("Sam");
    await d.getByTestId("input-passenger-surname").fill(customer.last);
    await d.getByTestId("input-passenger-dob").fill("1988-04-12");
    await d.getByTestId("input-passenger-passport-number").fill("123456789");
    await d.getByTestId("input-passenger-passport-expiry").fill("2032-04-12");
    await timed(s, "save passenger", async () => {
      await d.getByTestId("button-save-passenger").click();
      await expect(d).toHaveCount(0);
    });
    await expect(page.getByTestId("passenger-count")).toHaveText("2 passengers");
  });
  await shot(page, "49-passengers");

  s = step("6 Client page and pipeline");
  await check(s, "booking is on the client page with its price", async () => {
    await page.getByTestId("all-holidays-panel").getByText("Bookings").first().click();
    await expect(page.getByTestId("all-holidays-panel").getByText(TITLE)).toBeVisible();
    await expect(page.getByTestId("all-holidays-panel")).toContainText("£2,600");
  });
  await check(s, "client Bookings side tab lists it", async () => {
    await page.getByTestId("client-side-tab-bookings").click();
    await expect(page.getByTestId("bookings-count")).toHaveText("1 booking");
  });
  await shot(page, "50-client-bookings");
  await page.goto("/pipeline");
  await check(s, "deal is in Booked and gone from Quoted", async () => {
    await expect(page.getByTestId("pipeline-column-booked").getByTestId(`pipeline-card-${state.txnId}`)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("pipeline-column-quoted").getByTestId(`pipeline-card-${state.txnId}`)).toHaveCount(0);
  });
  await shot(page, "51-pipeline-booked");
});

test("7a. owner records a payment; departures, daily brief and dashboard show the booking", async ({ page }) => {
  let s = step("7 Balances");
  await login(page, owner.email);
  await page.goto(`/agency/balances?booking=${state.bookingId}`);
  await check(s, "balances page opens the booking", () => expect(page.getByTestId("balance-drawer")).toBeVisible({ timeout: 120_000 }));
  await shot(page, "52-balance-drawer");
  note({ kind: "note", step: s, what: "drawer before payment", detail: (await page.getByTestId("balance-drawer").innerText().catch(() => "")).replace(/\n+/g, " | ").slice(0, 800) });
  await check(s, "GBP 600 deposit leaves GBP 2,000 to pay", async () => {
    await expect(page.getByTestId("text-drawer-still")).toHaveText("£2,600");
    await page.getByTestId("input-payment-amount").fill("600");
    await page.getByTestId("button-payment-method-bank_transfer").click();
    await timed(s, "record payment", async () => {
      await page.getByTestId("button-payment-save").click();
      await expect(page.getByTestId("text-drawer-still")).toHaveText("£2,000");
    });
    await expect(page.getByTestId("text-drawer-paid-of")).toContainText("£600");
  });
  await shot(page, "53-payment-recorded");
  note({ kind: "note", step: s, what: "drawer after payment", detail: (await page.getByTestId("balance-drawer").innerText().catch(() => "")).replace(/\n+/g, " | ").slice(0, 800) });
  await page.getByTestId("button-drawer-close").click().catch(() => {});
  await page.getByTestId("chip-balances-all").click().catch(() => {});
  await check(s, "list row shows the new balance within 10 s", () => expect(page.getByTestId(`row-balance-${state.bookingId}`)).toContainText("2,000", { timeout: 10_000 }));
  await shot(page, "54-balances-list");

  s = step("7 Departures");
  await page.goto("/agency/departures");
  await check(s, "departures page loads", () => expect(page.getByTestId("departures-page")).toBeVisible({ timeout: 60_000 }));
  await page.waitForTimeout(2000);
  note({ kind: "note", step: s, what: "departures text", detail: (await page.getByTestId("departures-page").innerText().catch(() => "")).replace(/\n+/g, " | ").slice(0, 600) });
  await shot(page, "55-departures");

  s = step("7 Daily Brief");
  await page.goto("/agency/daily-brief");
  await check(s, "daily brief loads", () => expect(page.getByTestId("daily-brief-page")).toBeVisible({ timeout: 60_000 }));
  await page.waitForTimeout(2500);
  note({ kind: "note", step: s, what: "brief text", detail: (await page.getByTestId("daily-brief-page").innerText().catch(() => "")).replace(/\n+/g, " | ").slice(0, 1500) });
  await check(s, "today's booking counts for the agent", () => expect(page.getByTestId("brief-agents")).toContainText(agent.first));
  await check(
    s,
    "feed and counters agree about quotes sent",
    async () => {
      const feed = await page.getByTestId("brief-feed").innerText();
      const counter = await page.getByTestId("daily-brief-page").innerText();
      if (/sent a quote to a customer/.test(feed)) expect(counter).not.toMatch(/Quotes sent\s+0\b/);
    },
    "Feed says 'sent a quote to a customer' for a WhatsApp that was only handed to the agent's phone; Quotes sent stays 0",
  );
  await shot(page, "56-daily-brief");

  s = step("7 Admin dashboard");
  await page.goto("/agency/overview");
  await check(s, "admin dashboard loads", () => expect(page.getByTestId("organization-overview-page")).toBeVisible({ timeout: 60_000 }));
  await page.waitForTimeout(3000);
  note({ kind: "note", step: s, what: "dashboard text", detail: (await page.getByTestId("organization-overview-page").innerText().catch(() => "")).replace(/\n+/g, " | ").slice(0, 1800) });
  await check(s, "profit of the booking (GBP 325) is on the dashboard", () => expect(page.getByTestId("organization-overview-page")).toContainText("£325"));
  await shot(page, "57-admin-dashboard");
});

test("7b. extras: a ticket, a task, a second enquiry marked Lost", async ({ page }) => {
  let s = step("7 Ticket");
  await login(page, agent.email);
  await dismissNotificationsPanel(page, 3000).catch(() => {});
  await page.goto("/tickets?new=1");
  const dlg = page.getByTestId("create-ticket-dialog");
  if (!(await dlg.isVisible({ timeout: 3000 }).catch(() => false))) {
    await page.getByRole("button", { name: /New ticket/i }).first().click({ timeout: 30_000 }).catch(() => {});
  }
  await check(s, "a ticket can be raised", async () => {
    await expect(dlg).toBeVisible();
    await dlg.getByPlaceholder(/Search a client/).fill(customer.last);
    await dlg.getByText(`${customer.first} ${customer.last}`).first().click();
    await dlg.getByTestId("select-user").click();
    await page.getByRole("option", { name: new RegExp(agent.first) }).click();
    await dlg.getByTestId("input-subject").fill(`Seat request ${tag}`);
    await dlg.getByTestId("input-description").locator('[contenteditable="true"]').fill("Client would like seats together.");
    await shot(page, "58-ticket-form");
    await timed(s, "create ticket", async () => {
      await dlg.getByTestId("button-create-ticket").click();
      await expect(dlg).toHaveCount(0);
    });
    await expect(page.getByText(`Seat request ${tag}`).first()).toBeVisible();
  });
  await shot(page, "59-tickets");

  s = step("7 Task");
  await page.goto("/agent-overview");
  await check(s, "a task can be added from the dashboard", async () => {
    await page.getByTestId("button-dashboard-add").click({ timeout: 45_000 });
    const modal = page.getByTestId("dashboard-new-task-modal");
    await chooseOption(page, modal.getByTestId("dashboard-new-task-type"), "Quote follow up");
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
    await modal.getByTestId("dashboard-new-task-date").fill(today);
    await modal.getByTestId("dashboard-new-task-time").fill("23:30");
    await timed(s, "create task", async () => {
      await modal.getByTestId("dashboard-new-task-submit").click();
      await expect(modal).toHaveCount(0);
    });
    await expect(page.getByTestId("panel-dashboard-tasks")).toContainText("Quote follow up");
  });
  await shot(page, "60-task");

  s = step("7 Lost enquiry");
  await page.goto(`/clients/${state.clientId}`);
  await page.getByTestId("client-index-create").click();
  await page.getByTestId("client-index-create-enquiry").click();
  const drawer = page.getByTestId("enquiry-drawer");
  await expect(drawer).toBeVisible();
  await drawer.getByTestId("input-enquiry-title").fill(LOST_TITLE);
  await chooseSearchable(page, drawer.getByTestId("select-enquiry-country"), "Spain", { multi: true });
  await chooseSearchable(page, drawer.getByTestId("select-enquiry-destination"), "Tenerife", { multi: true });
  await pickDate(page, drawer.getByTestId("input-travel-date"), "2027-09-06");
  await setNumber(drawer.getByTestId("input-adults"), 2);
  await pressChip(drawer.getByTestId("select-board-basis"), "Half Board");
  await drawer.getByTestId("input-budget").fill("1500");
  await drawer.getByTestId("form-drawer-submit").click();
  await check(s, "second enquiry saves", () => expect(page.getByText("Enquiry created successfully").first()).toBeVisible());
  const [lost] = await queryRows<{ transaction_id: string }>(`select transaction_id from enquiry_table where title = $1`, [LOST_TITLE]);
  await page.goto("/pipeline");
  await check(s, "it can be marked Lost from the pipeline", async () => {
    await page.getByTestId(`pipeline-card-${lost.transaction_id}`).click();
    await page.getByTestId("button-drawer-mark-lost").click();
    await shot(page, "61-mark-lost-confirm");
    const confirm = page.getByTestId("button-confirm-mark-lost");
    if (await confirm.isVisible({ timeout: 3000 }).catch(() => false)) await confirm.click();
    else await page.getByRole("alertdialog").getByRole("button").last().click();
    await expect(page.getByText(/marked as lost/i).first()).toBeVisible();
    await expect(page.getByTestId("pipeline-column-enquiry").getByTestId(`pipeline-card-${lost.transaction_id}`)).toHaveCount(0);
  });
  await shot(page, "62-pipeline-after-lost");
});

test("7c. branch manager: restricted view", async ({ page }) => {
  const s = step("7 Branch manager");
  await acceptInvite(page, manager, s);
  await check(s, "manager lands on the branch overview", () => expect(page).toHaveURL(/\/branch-overview$/));
  await page.waitForTimeout(2500);
  await shot(page, "63-manager-home");
  note({ kind: "note", step: s, what: "manager menu", detail: (await page.locator('[data-testid^="nav-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))).join(", ") });
  note({ kind: "note", step: s, what: "branch overview text", detail: (await page.locator("main").first().innerText().catch(() => "")).replace(/\n+/g, " | ").slice(0, 900) });
  for (const url of ["/agency/overview", "/agency/profile", "/agency/billing", "/agency/usage", "/agency/targets", "/agency/daily-brief", "/platform-admin"]) {
    await page.goto(url);
    await check(s, `manager is refused ${url} with the 403 page`, () => expect(denied(page)).toBeVisible({ timeout: 20_000 }));
  }
  await shot(page, "64-manager-403");
  for (const [url, testId] of [
    ["/agency/team", "team-page"],
    ["/agency/balances", "balances-page"],
    ["/agency/integrations", "integrations-page"],
    ["/agency/messages", "message-centre-page"],
    ["/agency/departures", "departures-page"],
  ] as const) {
    await page.goto(url);
    await check(s, `manager can open ${url}`, () => expect(page.getByTestId(testId)).toBeVisible({ timeout: 90_000 }));
  }
  await page.goto("/branch/targets");
  await page.waitForTimeout(2000);
  await shot(page, "65-manager-targets");
});

test("7d. homeworker: accepts and sees only their own work", async ({ page }) => {
  const s = step("7 Homeworker");
  await acceptInvite(page, homeworker, s);
  await check(s, "homeworker lands on the agent dashboard", () => expect(page).toHaveURL(/\/agent-overview$/));
  await page.waitForTimeout(2500);
  await shot(page, "66-homeworker-home");
  note({ kind: "note", step: s, what: "homeworker menu", detail: (await page.locator('[data-testid^="nav-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))).join(", ") });
  await page.goto("/pipeline");
  await expect(page.getByTestId("pipeline-column-enquiry")).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2000);
  await check(s, "homeworker's pipeline does not show the agent's deals", () => expect(page.getByTestId(`pipeline-card-${state.txnId}`)).toHaveCount(0));
  await shot(page, "67-homeworker-pipeline");
  await page.goto("/tickets");
  await page.waitForTimeout(2000);
  await check(s, "homeworker does not see the agent's ticket", () => expect(page.getByText(`Seat request ${tag}`)).toHaveCount(0));
  await page.goto(`/clients/${state.clientId}`);
  await page.waitForTimeout(3000);
  note({ kind: "note", step: s, what: "homeworker opening the agent's client by URL", detail: (await page.locator("body").innerText()).replace(/\n+/g, " | ").slice(0, 500) });
  await shot(page, "68-homeworker-client-by-url");
  for (const url of ["/agency/team", "/agency/balances", "/agency/overview"]) {
    await page.goto(url);
    await check(s, `homeworker is refused ${url}`, () => expect(denied(page)).toBeVisible({ timeout: 20_000 }));
  }
});

test("7e. the direct login link shown on the profile page", async ({ page }) => {
  const s = step("7 Direct login link");
  await page.context().clearCookies();
  await page.goto(`/${state.slug}`);
  await page.waitForTimeout(4000);
  note({ kind: "note", step: s, what: `logged-out visit to /<slug>`, detail: (await page.locator("body").innerText()).replace(/\n+/g, " | ").slice(0, 300) });
  await shot(page, "69-direct-login-link");
});

test("summary: no unexplained check failures", async () => {
  const failed = observations().filter((o) => o.kind === "check-failed");
  expect.soft(failed.map((f) => `${f.step}: ${f.what}`)).toEqual([]);
});
