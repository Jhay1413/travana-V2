/**
 * The Teams & Roles page (/agency/team): hero with four figures and the seats line, the inline invite card, the Team table with
 * filters and search, the Manage panel, the read-only roles matrix, Shops today and Recent changes.
 *
 * Covered: who may use the page and its two APIs; the table rows (role pills, works from, status, seen line) incl. leave rules and
 * last-seen wording; last seen really being recorded; filters and search; the four figures and the seats line; Shops today (covered /
 * needs cover, off and also-at markers); the invite card (shop, from home, validation, seat limit, cancel, resend); the Manage panel
 * (role + shops saved together, last shop, shopless owner, homeworker lock and commission share, pause / restore, self protection,
 * edit name and phone, remove, archive); the permissions matrix and the per-person "What they can do"; and the bulk invite page.
 *
 * Remove-with-hand-over is covered in e2e/onboarding/remove-user.spec.ts and invites in e2e/onboarding/invite.spec.ts.
 *
 * Not covered here (see docs/e2e-test-coverage.md): the London midnight rollover while a test runs, daylight-saving days, a very large
 * team, dark mode.
 */
import type { APIRequestContext, Page } from "@playwright/test";
import { dataOf, signIn } from "../helpers/deals";
import { BROWSER_LOG, OUTBOUND_LOG } from "../helpers/env";
import { expect, expectLoginOk, expectToast, loginViaApi, test } from "../helpers/fixtures";
import { inviteViaApi } from "../helpers/flows";
import { readOutboundAttempts, unexpectedAttempts } from "../helpers/outbound-report";
import { sharedWorld } from "../helpers/shared-world";
import {
  findUser,
  queryRows,
  readInviteToken,
  seedAgency,
  seedMember,
  seedPlatformAdmin,
  TEST_PASSWORD,
  uniqueEmail,
} from "../helpers/seed";
import {
  DAY,
  HOUR,
  MINUTE,
  addDays,
  addRoleRow,
  addLeave,
  addShop,
  ago,
  auditRows,
  changeLines,
  dayLabel,
  homeworkerShareOf,
  lastActiveOf,
  londonToday,
  manage,
  membershipsOf,
  openTeam,
  overviewApi,
  seedManageWorld,
  seedTeamWorld,
  setLastActive,
  userCount,
  userIdByEmail,
  userRow,
} from "../helpers/team";

test.describe.configure({ timeout: 150_000 });

const SUB_TAIL = "Click Manage to change a role or access.";

test.afterAll(() => {
  // The run-wide outbound block logs every attempt to reach anything but the test server; none may exist.
  expect(unexpectedAttempts(readOutboundAttempts(OUTBOUND_LOG)), "server outbound attempts").toEqual([]);
  expect(unexpectedAttempts(readOutboundAttempts(BROWSER_LOG)), "browser outbound attempts").toEqual([]);
});

const row = (page: Page, id: string) => page.getByTestId(`team-row-${id}`);
const name = (page: Page, id: string) => page.getByTestId(`team-name-${id}`);
const seen = (page: Page, id: string) => page.getByTestId(`team-seen-${id}`);
const status = (page: Page, id: string) => page.getByTestId(`team-status-${id}`);
const works = (page: Page, id: string) => page.getByTestId(`team-works-${id}`);
const role = (page: Page, id: string) => page.getByTestId(`team-role-${id}`);

async function rowCount(page: Page): Promise<number> {
  return page.locator('[data-testid^="team-row-"]').count();
}

async function pressed(page: Page, testId: string, on: boolean): Promise<void> {
  await expect(page.getByTestId(testId), testId).toHaveAttribute("aria-pressed", on ? "true" : "false");
}

/* ======================================================================================= */

test.describe("who may use the page and the APIs", () => {

  test("a branch manager sees the page with their own shop only, no Recent changes, a read-only Manage panel and can invite only an agent to their shop", async ({ page }) => {
    const w = await seedTeamWorld(page);
    await signIn(page, w.mia.email);
    await openTeam(page);

    // Shops today: only the manager's own shop.
    await expect(page.locator('[data-testid^="shop-row-"]')).toHaveCount(1);
    await expect(page.getByTestId(`shop-row-${w.alpha}`)).toBeVisible();
    await expect(page.getByTestId("changes-card")).toHaveCount(0);

    // Read-only panel for another person: no Save, Pause, Remove or Archive; roles cannot be changed.
    await manage(page, w.ann.id);
    await expect(page.getByTestId("manage-save")).toHaveCount(0);
    await expect(page.getByTestId("manage-access")).toHaveCount(0);
    await expect(page.getByTestId("manage-remove")).toHaveCount(0);
    await expect(page.getByTestId("manage-archive")).toHaveCount(0);
    await expect(page.getByTestId("manage-edit-details")).toHaveText("View details");
    await expect(page.getByTestId("manage-role-help")).toHaveText("Only the owner can change roles.");
    for (const r of ["org_admin", "branch_manager", "agent"]) await expect(page.getByTestId(`manage-role-${r}`)).toBeDisabled();
    await expect(page.getByTestId("manage-sells")).toHaveCount(0);

    // "Also sells": a manager sees it on an owner's or manager's row but cannot flip it, and the API refuses.
    await manage(page, w.mia.id);
    await expect(page.getByTestId("manage-sells")).toBeDisabled();
    await expect(page.getByTestId("manage-sells-help")).toHaveText("Only the owner can change roles.");
    const refused = await page.request.put(`/api/v2/organizations/me/members/${w.mia.id}/sells`, { data: { sells: true } });
    expect(refused.status()).toBe(403);

    // People outside the manager's shop have no data: neutral "No data" status and no seen line; the figures count only their shop.
    // A suspended person stays "Access paused": that is known from the roster.
    await expect(status(page, w.pat.id)).toHaveAttribute("data-status", "paused");
    for (const outsider of [w.gary, w.sue, w.hana]) {
      await expect(status(page, outsider.id), outsider.name).toHaveAttribute("data-status", "unknown");
      await expect(status(page, outsider.id), outsider.name).toHaveText("No data");
      await expect(seen(page, outsider.id), outsider.name).toHaveText("");
    }
    await expect(status(page, w.ann.id)).toHaveAttribute("data-status", "active");
    await expect(status(page, w.mia.id)).toHaveAttribute("data-status", "off");
    await expect(page.getByTestId("team-kpi-members-value")).toHaveText("3");
    await expect(page.getByTestId("team-kpi-members-sub")).toHaveText("3 in shops · 0 homeworkers");
    await expect(page.getByTestId("team-kpi-working-value")).toHaveText("2");
    await expect(page.getByTestId("team-kpi-shops-value")).toHaveText("1 of 1");

    // The overview API: own shop and own shop's people only; history is admin-only.
    const ov = await overviewApi(page.request);
    expect(ov.status).toBe(200);
    expect(ov.data?.shops.map((s) => s.branchId)).toEqual([w.alpha]);
    expect(ov.data?.members.map((m) => m.userId).sort()).toEqual([w.olive.id, w.mia.id, w.ann.id].sort());
    expect((await page.request.get("/api/v2/organizations/me/team-history?limit=6")).status()).toBe(403);

    // Invite card: only the Agent role and only their shop; no "From home".
    await page.getByTestId("team-invite-button").click();
    await expect(page.getByTestId("team-invite-card")).toBeVisible();
    await expect(page.locator('[data-testid^="team-invite-role-"]')).toHaveCount(1);
    await expect(page.getByTestId("team-invite-role-agent")).toBeVisible();
    await expect(page.locator('[data-testid^="team-invite-base-"]')).toHaveCount(1);
    await expect(page.getByTestId(`team-invite-base-${w.alpha}`)).toBeVisible();
    await expect(page.getByTestId("team-invite-base-home")).toHaveCount(0);
    const email = uniqueEmail("mgr-invite");
    await page.getByTestId("team-invite-name").fill("Nell Newagent");
    await page.getByTestId("team-invite-email").fill(email);
    await page.getByTestId("team-invite-send").click();
    await expect(page.getByText("Invite sent", { exact: true }).first()).toBeVisible();
    const created = await findUser(email);
    expect(created?.orgRole).toBe("agent");
    const placed = await queryRows<{ branch_id: string }>(`select branch_id from branch_members where user_id = $1`, [created?.id ?? ""]);
    expect(placed.map((p) => p.branch_id)).toEqual([w.alpha]);
    await expect(name(page, created?.id ?? "")).toHaveText("Nell Newagent");

    // The API refuses what the card does not offer.
    const other = await inviteViaApi(page.request, { email: uniqueEmail("mgr-other"), orgRole: "agent", branchId: w.beta });
    expect(other.status).toBe(403);
    const asManager = await inviteViaApi(page.request, { email: uniqueEmail("mgr-mgr"), orgRole: "branch_manager", branchId: w.alpha });
    expect(asManager.status).toBe(403);
  });

  test("an agent, a homeworker, a social media manager and a referral partner cannot open the page and get 403 from both APIs", { tag: "@smoke" }, async ({ page }) => {
    const w = await seedTeamWorld(page);
    const referral = await seedMember({ orgId: w.agency.orgId, branchId: w.alpha, orgRole: "referral_agent", firstName: "Rita", lastName: "Referral" });
    for (const [who, email] of [
      ["agent", w.ann.email],
      ["homeworker", w.hana.email],
      ["social media manager", w.sue.email],
      ["referral partner", referral.email],
    ] as const) {
      await signIn(page, email);
      expect((await page.request.get("/api/v2/organizations/me/team-overview")).status(), `${who} overview`).toBe(403);
      expect((await page.request.get("/api/v2/organizations/me/team-history?limit=6")).status(), `${who} history`).toBe(403);
      await page.goto("/agency/team");
      // Wait for the access-denied page itself, so the absence checks below cannot pass before anything has rendered.
      await expect(page.getByRole("heading", { name: /403.*Access denied/ }), `${who} denied`).toBeVisible();
      await expect(page.getByTestId("team-page"), `${who} page`).toHaveCount(0);
      await expect(page.getByTestId("team-hero"), `${who} hero`).toHaveCount(0);
      await expect(page.getByTestId("team-table-card"), `${who} table`).toHaveCount(0);
    }
    await page.context().clearCookies();
    expect([401, 403]).toContain((await page.request.get("/api/v2/organizations/me/team-overview")).status());
    expect([401, 403]).toContain((await page.request.get("/api/v2/organizations/me/team-history?limit=6")).status());
  });

  test("a platform admin with no agency selected sees the 'needs an organisation' card and both APIs say 403", async ({ page }) => {
    const admin = await seedPlatformAdmin();
    await expectLoginOk(page.request, admin.email, TEST_PASSWORD);
    const noOrgRes = await page.request.get("/api/v2/organizations/me/team-overview");
    expect(noOrgRes.status()).toBe(403);
    expect((await noOrgRes.json()).code).toBe("NO_ORGANISATION");
    expect((await page.request.get("/api/v2/organizations/me/team-history?limit=6")).status()).toBe(403);
    await page.goto("/agency/team");
    const noOrg = page.getByTestId("team-no-org");
    await expect(noOrg).toBeVisible();
    await expect(noOrg).toContainText("This page needs an organisation");
    await expect(page.getByTestId("team-page")).toBeVisible();
    for (const id of ["team-table-card", "shops-card", "changes-card"]) await expect(page.getByTestId(id), id).toHaveCount(0);
  });
});

/* ======================================================================================= */

test.describe("the Team table", () => {

  test("the seen line wordings: under five minutes is Online now, then minutes, a singular hour and a singular day", async ({ page }) => {
    const w = await seedTeamWorld(page);
    await setLastActive(w.ann.id, ago(4 * MINUTE));
    await setLastActive(w.hana.id, ago(7 * MINUTE));
    await setLastActive(w.sue.id, ago(HOUR + 5 * MINUTE));
    await setLastActive(w.pat.id, ago(DAY + HOUR));
    await openTeam(page);
    await expect(seen(page, w.ann.id)).toHaveText("Online now");
    await expect(seen(page, w.hana.id)).toHaveText("Active 7 min ago");
    await expect(seen(page, w.sue.id)).toHaveText("Active 1 hr ago");
    await expect(seen(page, w.pat.id)).toHaveText("Active 1 day ago");
  });

  test("leave only counts when it is approved and covers today: pending, rejected, cancelled, ended yesterday and starting tomorrow do not", async ({ page }) => {
    const agency = await seedAgency({ branchName: "Alpha" });
    const org = agency.orgId;
    const T = londonToday();
    const mk = async (first: string) => seedMember({ orgId: org, branchId: agency.branchId, orgRole: "agent", firstName: first, lastName: "Leave" });
    const pend = await mk("Pen");
    const rej = await mk("Rex");
    const canc = await mk("Cam");
    const ended = await mk("Eve");
    const later = await mk("Lou");
    const one = await mk("Zed");
    const gap = await mk("Gus");
    await addLeave(org, pend.id, "Pending", addDays(T, -1), addDays(T, 3));
    await addLeave(org, rej.id, "Rejected", addDays(T, -1), addDays(T, 3));
    await addLeave(org, canc.id, "Cancelled", addDays(T, -1), addDays(T, 3));
    await addLeave(org, ended.id, "Approved", addDays(T, -5), addDays(T, -1));
    await addLeave(org, later.id, "Approved", addDays(T, 1), addDays(T, 3));
    await addLeave(org, one.id, "Approved", T, T);
    // A one-day gap is not "directly consecutive": the holiday ends on T+1, not T+4.
    await addLeave(org, gap.id, "Approved", addDays(T, -1), addDays(T, 1));
    await addLeave(org, gap.id, "Approved", addDays(T, 3), addDays(T, 4));
    await signIn(page, agency.adminEmail);
    await openTeam(page);

    for (const p of [pend, rej, canc, ended, later]) {
      await expect(status(page, p.id), p.name).toHaveAttribute("data-status", "active");
      await expect(seen(page, p.id), p.name).toHaveText("Not seen yet");
    }
    await expect(status(page, one.id)).toHaveAttribute("data-status", "off");
    await expect(seen(page, one.id)).toHaveText(`Holiday until ${dayLabel(T)}`);
    await expect(status(page, gap.id)).toHaveAttribute("data-status", "off");
    await expect(seen(page, gap.id)).toHaveText(`Holiday until ${dayLabel(addDays(T, 1))}`);

    // Working today = the owner + the five people not off; off = Zed and Gus.
    await expect(page.getByTestId("team-kpi-working-value")).toHaveText("6");
    await expect(page.getByTestId("team-kpi-working-sub")).toContainText("Zed");
    await expect(page.getByTestId("team-kpi-working-sub")).toContainText("Gus");
    // Alpha still has people in, so it is covered.
    await expect(page.getByTestId(`shop-badge-${agency.branchId}`)).toHaveText("Covered");
  });

  test("an owner with no shop reads 'No shop' and an owner who also sells shows the extra pill and the switch on", async ({ page }) => {
    const w = await seedManageWorld(page);
    await addRoleRow(w.agency.orgId, w.otto.id, "org_admin");
    await addRoleRow(w.agency.orgId, w.otto.id, "agent");
    await openTeam(page);
    await expect(works(page, w.otto.id)).toHaveText("No shop");
    await expect(role(page, w.otto.id)).toContainText("Owner");
    await expect(role(page, w.otto.id)).toContainText("Also sells");
    await manage(page, w.otto.id);
    await expect(page.getByTestId("manage-sells")).toBeChecked();
  });

  test("last seen is really recorded: 'Not seen yet' until the person uses the app, then 'Online now'", async ({ page }) => {
    const agency = await seedAgency({ branchName: "Alpha" });
    const newt = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent", firstName: "Newt", lastName: "Never" });
    expect(await lastActiveOf(newt.id)).toBeNull();

    await signIn(page, agency.adminEmail);
    await openTeam(page);
    await expect(seen(page, newt.id)).toHaveText("Not seen yet");

    // Newt signs in and loads the app.
    await signIn(page, newt.email);
    await page.goto("/");
    await page.waitForLoadState("load");
    await expect.poll(async () => (await lastActiveOf(newt.id)) !== null, { timeout: 20_000 }).toBe(true);
    const stamp = await lastActiveOf(newt.id);
    expect(Date.now() - (stamp?.getTime() ?? 0)).toBeLessThan(5 * MINUTE);

    await signIn(page, agency.adminEmail);
    await openTeam(page);
    await expect(seen(page, newt.id)).toHaveText("Online now");
  });
});

/* ======================================================================================= */

test.describe("the figures, seats and Shops today", () => {


  test("a shop whose only manager is on approved leave needs cover, and is covered once the leave is gone", async ({ page }) => {
    const agency = await seedAgency({ branchName: "Alpha" });
    const org = agency.orgId;
    const solo = await addShop(org, "Solo");
    const boss = await seedMember({ orgId: org, branchId: solo, orgRole: "branch_manager", firstName: "Bo", lastName: "Boss" });
    const T = londonToday();
    await addLeave(org, boss.id, "Approved", T, addDays(T, 1));
    await signIn(page, agency.adminEmail);
    await openTeam(page);
    await expect(page.getByTestId(`shop-badge-${solo}`)).toHaveText("Needs cover");
    await expect(page.getByTestId(`shop-people-${solo}`)).toHaveText("Bo Boss (off)");
    await expect(page.getByTestId("team-kpi-shops-value")).toHaveText("1 of 2");
    await expect(page.getByTestId("team-kpi-shops-sub")).toHaveText("Solo needs cover");

    await queryRows(`delete from hr_leaves where hr_record_id in (select id from hr_records where user_id = $1)`, [boss.id]);
    await page.reload();
    await expect(page.getByTestId(`shop-badge-${solo}`)).toHaveText("Covered");
    await expect(page.getByTestId("team-kpi-shops-value")).toHaveText("2 of 2");
    await expect(page.getByTestId("team-kpi-shops-sub")).toHaveText("Every shop has someone in");
  });
});

/* ======================================================================================= */

test.describe("invite a team member from the card", () => {
  test("an agent to a shop: a pending row by name, Invites waiting and seats go up by one, Recent changes logs it", async ({ page }) => {
    const w = await seedTeamWorld(page);
    await openTeam(page);
    await page.getByTestId("team-invite-button").click();
    await expect(page.getByTestId("team-invite-card")).toBeVisible();
    await expect(page.getByTestId("team-invite-note")).toContainText("As an agent they can:");

    const email = uniqueEmail("nina");
    await page.getByTestId("team-invite-name").fill("Nina Newhire");
    await page.getByTestId("team-invite-email").fill(email);
    await pressed(page, "team-invite-role-agent", true);
    await page.getByTestId(`team-invite-base-${w.beta}`).click();
    await pressed(page, `team-invite-base-${w.beta}`, true);
    await page.getByTestId("team-invite-send").click();

    await expect(page.getByText("Invite sent", { exact: true }).first()).toBeVisible();
    const id = await userIdByEmail(email);
    await expect(name(page, id)).toHaveText("Nina Newhire");
    await expect(status(page, id)).toHaveAttribute("data-status", "invited");
    await expect(role(page, id)).toHaveText("Agent");
    await expect(works(page, id)).toHaveText("Beta");
    await expect(page.getByTestId("manage-panel")).toHaveAttribute("data-user-id", id); // the new row is selected
    await expect(page.getByTestId("team-invite-card")).toHaveCount(0); // the card closes after sending
    await expect(page.getByTestId("team-kpi-invites-value")).toHaveText("2");
    await expect(page.getByTestId("team-seats-value")).toHaveText(`8 / ${w.seatLimit}`);
    await expect(page.getByTestId("team-seats-note")).toHaveText("incl. 2 pending invites");
    await expect(page.getByTestId("change-what").first()).toHaveText("Nina Newhire invited as an agent");
    expect((await findUser(email))?.password).toBeNull();
    expect((await queryRows<{ branch_id: string }>(`select branch_id from branch_members where user_id = $1`, [id])).map((r) => r.branch_id)).toEqual([w.beta]);
  });

  test("a manager, a social media manager and a referral partner can be invited with the role chips; 'Cancel' closes the card without sending", async ({ page }) => {
    const w = await seedTeamWorld(page);
    await openTeam(page);
    await page.getByTestId("team-invite-button").click();
    for (const r of ["branch_manager", "agent", "homeworker", "social_media_manager", "referral_agent"]) {
      await expect(page.getByTestId(`team-invite-role-${r}`), r).toBeVisible();
    }
    await page.getByTestId("team-invite-role-branch_manager").click();
    await pressed(page, "team-invite-role-branch_manager", true);
    await expect(page.getByTestId("team-invite-note")).toContainText("As a manager they can:");
    await page.getByTestId("team-invite-name").fill("Maud Newmanager");
    await page.getByTestId("team-invite-email").fill(uniqueEmail("maud"));
    await page.getByTestId("team-invite-cancel").click();
    await expect(page.getByTestId("team-invite-card")).toHaveCount(0);
    expect(await userCount(w.agency.orgId)).toBe(8); // 7 members + Ian; nothing was added
  });

  test("validation: no name, a bad email and an email already on the team (member or pending) are refused with a message and nothing is created", async ({ page }) => {
    const w = await seedTeamWorld(page);
    await openTeam(page);
    const before = await userCount(w.agency.orgId);
    await page.getByTestId("team-invite-button").click();
    const err = page.getByTestId("team-invite-error");

    await page.getByTestId("team-invite-email").fill(uniqueEmail("noname"));
    await page.getByTestId("team-invite-send").click();
    await expect(err).toHaveText("Add a name and a valid email address.");

    await page.getByTestId("team-invite-name").fill("Val Idation");
    await page.getByTestId("team-invite-email").fill("not-an-email");
    await page.getByTestId("team-invite-send").click();
    await expect(err).toHaveText("Add a name and a valid email address.");

    await page.getByTestId("team-invite-email").fill(w.ann.email.toUpperCase());
    await page.getByTestId("team-invite-send").click();
    await expect(err).toHaveText("Someone in your team already uses this email");

    await page.getByTestId("team-invite-email").fill(w.ian.email);
    await page.getByTestId("team-invite-send").click();
    await expect(err).toHaveText("Someone in your team already uses this email");

    // Typing again clears the message.
    await page.getByTestId("team-invite-email").fill(uniqueEmail("fixed"));
    await expect(err).toHaveText("");
    expect(await userCount(w.agency.orgId)).toBe(before);
  });

  test("'From home' switches the role to Homeworker and shows the share box; picking a shop switches back; a homeworker invite with a share succeeds", async ({ page }) => {
    const w = await seedTeamWorld(page);
    await openTeam(page);
    await page.getByTestId("team-invite-button").click();
    await expect(page.getByTestId("team-invite-share")).toHaveCount(0);

    await page.getByTestId("team-invite-base-home").click();
    await pressed(page, "team-invite-base-home", true);
    await pressed(page, "team-invite-role-homeworker", true);
    await expect(page.getByTestId("team-invite-share")).toBeVisible();
    await expect(page.getByTestId("team-invite-note")).toContainText("As a homeworker they can:");

    await page.getByTestId(`team-invite-base-${w.alpha}`).click();
    await pressed(page, "team-invite-role-agent", true);
    await expect(page.getByTestId("team-invite-share")).toHaveCount(0);

    await page.getByTestId("team-invite-role-homeworker").click();
    await pressed(page, "team-invite-base-home", true);
    const email = uniqueEmail("homer");
    await page.getByTestId("team-invite-name").fill("Homer Newhome");
    await page.getByTestId("team-invite-email").fill(email);

    // A share is required: an empty or out-of-range one is refused.
    await page.getByTestId("team-invite-share").fill("");
    await page.getByTestId("team-invite-send").click();
    await expect(page.getByTestId("team-invite-error")).not.toHaveText("");
    expect(await findUser(email)).toBeUndefined();
    await page.getByTestId("team-invite-share").fill("150");
    await page.getByTestId("team-invite-send").click();
    await expect(page.getByTestId("team-invite-error")).not.toHaveText("");
    expect(await findUser(email)).toBeUndefined();

    await page.getByTestId("team-invite-share").fill("35");
    await page.getByTestId("team-invite-send").click();
    await expect(page.getByText("Invite sent", { exact: true }).first()).toBeVisible();
    await expect.poll(async () => (await findUser(email))?.orgRole, { timeout: 15_000 }).toBe("homeworker");
    const id = await userIdByEmail(email);
    await expect(name(page, id)).toHaveText("Homer Newhome");
    await expect(role(page, id)).toHaveText("Homeworker");
    await expect(works(page, id)).toHaveText("Home");
    await expect(status(page, id)).toHaveAttribute("data-status", "invited");
    const share = await queryRows<{ share: string }>(`select profit_share_percent::text as share from branches where owner_user_id = $1`, [id]);
    expect(share[0]?.share).toBe("35.00");
    await expect(page.getByTestId("change-what").first()).toHaveText("Homer Newhome invited as a homeworker");
  });

  test("when every seat is taken the invite is refused with a clear message and nothing is created", { tag: "@smoke" }, async ({ page }) => {
    // Two seats: the owner and one agent.
    const agency = await seedAgency({ seatLimit: 2, branchName: "Alpha" });
    await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent", firstName: "Full", lastName: "House" });
    await signIn(page, agency.adminEmail);
    await openTeam(page);
    await expect(page.getByTestId("team-seats-value")).toHaveText("2 / 2");
    await expect(page.getByTestId("team-seats-note")).toContainText("All seats are in use.");

    const before = await userCount(agency.orgId);
    await page.getByTestId("team-invite-button").click();
    const email = uniqueEmail("toomany");
    await page.getByTestId("team-invite-name").fill("Too Many");
    await page.getByTestId("team-invite-email").fill(email);
    await page.getByTestId("team-invite-send").click();
    await expect(page.getByTestId("team-invite-error")).toContainText(/seats/i);
    expect(await findUser(email)).toBeUndefined();
    expect(await userCount(agency.orgId)).toBe(before);

    // A homeworker invite is refused the same way (no role is exempt).
    await page.getByTestId("team-invite-base-home").click();
    const hw = uniqueEmail("toomanyhw");
    await page.getByTestId("team-invite-email").fill(hw);
    await page.getByTestId("team-invite-share").fill("30");
    await page.getByTestId("team-invite-send").click();
    await expect(page.getByTestId("team-invite-error")).toContainText(/seats/i);
    expect(await findUser(hw)).toBeUndefined();
    expect(await userCount(agency.orgId)).toBe(before);
  });

  test("Cancel invite asks first, then removes the row, frees the seat and logs it; Escape keeps the invite", async ({ page }) => {
    const w = await seedTeamWorld(page);
    await openTeam(page);
    await manage(page, w.ian.id);
    await page.getByTestId("manage-access").click();
    const dialog = page.getByTestId("cancel-invite-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Cancel the invite to Ian Invited?");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(row(page, w.ian.id)).toBeVisible();
    expect(await findUser(w.ian.email)).toBeDefined();

    await page.getByTestId("manage-access").click();
    await page.getByTestId("button-confirm").click();
    await expectToast(page, "Invite cancelled");
    await expect(row(page, w.ian.id)).toHaveCount(0);
    await expect(page.getByTestId("team-kpi-invites-value")).toHaveText("0");
    await expect(page.getByTestId("team-seats-value")).toHaveText(`6 / ${w.seatLimit}`);
    expect(await findUser(w.ian.email)).toBeUndefined();
    await expect(page.getByTestId("change-what").first()).toHaveText(`Invite to ${w.ian.email} cancelled`);
  });

  test("Resend invite sends a fresh link (the old one stops working) and logs it; no email leaves the test block", async ({ page }) => {
    const w = await seedTeamWorld(page);
    await openTeam(page);
    const oldToken = await readInviteToken(w.ian.email);
    await manage(page, w.ian.id);
    await expect(page.getByTestId("manage-save")).toHaveCount(0); // a pending person has nothing to save
    await page.getByTestId("manage-resend").click();
    await expectToast(page, "Invite sent again");
    const newToken = await readInviteToken(w.ian.email);
    expect(newToken).not.toBe(oldToken);
    await expect(page.getByTestId("change-what").first()).toHaveText("Invite to Ian Invited sent again");
    const resends = await auditRows(w.agency.orgId, "invite.resend");
    expect(resends).toHaveLength(1);
    expect(unexpectedAttempts(readOutboundAttempts(OUTBOUND_LOG))).toEqual([]);
  });
});

/* ======================================================================================= */

test.describe("the Manage panel", () => {
  test("an agent becomes a manager and gains a second shop in one Save (with a confirm), and it is still there after a reload", async ({ page }) => {
    const w = await seedManageWorld(page);
    await openTeam(page);
    await manage(page, w.dan.id);
    await expect(page.getByTestId("manage-save")).toBeDisabled();
    await pressed(page, "manage-role-agent", true);
    await pressed(page, `manage-base-${w.alpha}`, true);

    await page.getByTestId("manage-role-branch_manager").click();
    await page.getByTestId(`manage-base-${w.beta}`).click();
    await expect(page.getByTestId("manage-save")).toBeEnabled();
    // Nothing is saved until Save.
    expect((await userRow(w.dan.id))?.orgRole).toBe("agent");
    await page.getByTestId("manage-save").click();

    const confirm = page.getByTestId("manage-role-confirm");
    await expect(confirm).toContainText("Change Dan Agent to Manager?");
    await page.getByTestId("button-confirm").click();
    await expect(page.getByTestId("manage-saved")).toHaveText("Saved.");
    await expect(role(page, w.dan.id)).toHaveText("Manager");
    await expect(works(page, w.dan.id)).toHaveText(/Alpha.*Beta|Beta.*Alpha/);

    await page.reload();
    await expect(role(page, w.dan.id)).toHaveText("Manager");
    await manage(page, w.dan.id);
    await pressed(page, "manage-role-branch_manager", true);
    await pressed(page, `manage-base-${w.alpha}`, true);
    await pressed(page, `manage-base-${w.beta}`, true);
    await pressed(page, `manage-base-${w.gamma}`, false);

    // Recent changes: both steps, in the app's wording.
    const lines = await changeLines(page);
    expect(lines).toContain("Dan Agent changed from Agent to Manager");
    expect(lines).toContain("Dan Agent now also works from Beta");
    // The role is the same on every membership row (a membership must not keep the old role).
    const memberships = await membershipsOf(w.dan.id);
    expect(memberships).toHaveLength(2);
    expect(memberships.map((m) => m.orgRole)).toEqual(["branch_manager", "branch_manager"]);
    expect((await userRow(w.dan.id))?.orgRole).toBe("branch_manager");
  });

  test("the owner turns 'Also sells' on and off for a manager: Agent pill, kept after reload, logged, main role unchanged", async ({ page }) => {
    const w = await seedManageWorld(page);
    const mo = await seedMember({ orgId: w.agency.orgId, branchId: w.alpha, orgRole: "branch_manager", firstName: "Mo", lastName: "Manager" });
    await openTeam(page);

    // Not offered for an agent or a homeworker.
    for (const other of [w.dan, w.hana]) {
      await manage(page, other.id);
      await expect(page.getByTestId("manage-sells"), other.name).toHaveCount(0);
    }

    await manage(page, mo.id);
    await expect(page.getByTestId("manage-sells")).not.toBeChecked();
    await page.getByTestId("manage-sells").click();
    await expect(page.getByTestId("manage-sells")).toBeChecked();
    await expect(role(page, mo.id)).toContainText("Also sells");

    await page.reload();
    await openTeam(page);
    await manage(page, mo.id);
    await expect(page.getByTestId("manage-sells")).toBeChecked();
    await expect(role(page, mo.id)).toContainText("Manager");
    await expect.poll(() => changeLines(page)).toContain("Mo Manager now also sells");
    expect((await userRow(mo.id))?.orgRole).toBe("branch_manager");

    await page.getByTestId("manage-sells").click();
    await expect(page.getByTestId("manage-sells")).not.toBeChecked();
    await expect(role(page, mo.id)).not.toContainText("Also sells");
    await expect.poll(() => changeLines(page)).toContain("Mo Manager no longer sells");
    expect((await userRow(mo.id))?.orgRole).toBe("branch_manager");
  });

  test("the owner turns 'Also sells' on for themselves: they stay Owner and their own roles gain Agent", async ({ page }) => {
    const w = await seedManageWorld(page);
    await openTeam(page);
    await manage(page, w.olive.id);
    await page.getByTestId("manage-sells").click();
    await expect(page.getByTestId("manage-sells")).toBeChecked();
    await expect(role(page, w.olive.id)).toContainText("Owner");
    await expect(role(page, w.olive.id)).toContainText("Also sells");
    await expect.poll(() => changeLines(page)).toContain("Olive Owner now also sells");
    expect((await userRow(w.olive.id))?.orgRole).toBe("org_admin");
    const me = (await (await page.request.get("/api/auth/user")).json()) as { orgRole: string; orgRoles: string[] };
    expect(me.orgRole).toBe("org_admin");
    expect(me.orgRoles).toContain("agent");

    // Still an owner after turning it off again.
    await page.getByTestId("manage-sells").click();
    await expect(page.getByTestId("manage-sells")).not.toBeChecked();
    expect((await userRow(w.olive.id))?.orgRole).toBe("org_admin");
  });

  test("a shop can be removed from a two-shop agent (no confirm needed), and the change is logged", async ({ page }) => {
    const w = await seedManageWorld(page);
    await openTeam(page);
    await manage(page, w.eli.id);
    await page.getByTestId(`manage-base-${w.beta}`).click();
    await pressed(page, `manage-base-${w.beta}`, false);
    await page.getByTestId("manage-save").click();
    await expect(page.getByTestId("manage-saved")).toHaveText("Saved.");
    await expect(page.getByTestId("manage-role-confirm")).toHaveCount(0);
    await expect(works(page, w.eli.id)).toHaveText("Alpha");

    await page.reload();
    await manage(page, w.eli.id);
    await pressed(page, `manage-base-${w.alpha}`, true);
    await pressed(page, `manage-base-${w.beta}`, false);
    expect((await membershipsOf(w.eli.id)).map((m) => m.branchId)).toEqual([w.alpha]);
    expect(await changeLines(page)).toContain("Eli Elder no longer works from Beta");
  });

  test("the last shop of a non-owner cannot be removed: a hint shows, the chip stays on and Save stays off", async ({ page }) => {
    const w = await seedManageWorld(page);
    await openTeam(page);
    await manage(page, w.dan.id);
    await page.getByTestId(`manage-base-${w.alpha}`).click();
    await expect(page.getByTestId("manage-shop-hint")).toHaveText("Everyone except an owner works from at least one shop.");
    await pressed(page, `manage-base-${w.alpha}`, true);
    await expect(page.getByTestId("manage-save")).toBeDisabled();
    // "From home" is for homeworkers: it is shown but cannot be switched on here.
    await expect(page.getByTestId("manage-base-home")).toBeDisabled();
    expect((await membershipsOf(w.dan.id)).map((m) => m.branchId)).toEqual([w.alpha]);
  });

  test("the last-shop rule cannot be bypassed in the UI: Owner, untick the only shop, back to Agent leaves Save disabled", async ({ page }) => {
    const w = await seedManageWorld(page);
    await openTeam(page);
    await manage(page, w.dan.id);
    await page.getByTestId("manage-role-org_admin").click();
    await page.getByTestId(`manage-base-${w.alpha}`).click();
    await pressed(page, `manage-base-${w.alpha}`, false); // allowed while the draft role is Owner
    await page.getByTestId("manage-role-agent").click();
    await expect(page.getByTestId("manage-save")).toBeDisabled();
    expect((await membershipsOf(w.dan.id)).map((m) => m.branchId)).toEqual([w.alpha]);
  });

  test("the API refuses to remove a non-owner's last shop (agent and manager), allows it for an owner and when another shop remains", { tag: "@smoke" }, async ({ page }) => {
    const w = await seedManageWorld(page);
    const org = w.agency.orgId;
    const mgr = await seedMember({ orgId: org, branchId: w.alpha, orgRole: "branch_manager", firstName: "Mo", lastName: "Mgr" });
    const MSG = "Everyone except an owner works from at least one shop. Add another shop first.";
    const del = (id: string, shop: string) => page.request.delete(`/api/v2/organizations/me/members/${id}/branches/${shop}`);

    for (const who of [w.dan, mgr]) {
      const res = await del(who.id, w.alpha);
      expect(res.status(), await res.text()).toBe(400);
      expect((await res.json()).message).toBe(MSG);
      expect((await membershipsOf(who.id)).map((m) => m.branchId)).toEqual([w.alpha]);
    }
    // Another shop remains: allowed.
    expect((await del(w.eli.id, w.beta)).status()).toBe(200);
    // ...but now Alpha is Eli's last.
    expect((await del(w.eli.id, w.alpha)).status()).toBe(400);
    // Owners may have no shop: Otto gets one, then loses it.
    const add = await page.request.post(`/api/v2/organizations/me/members/${w.otto.id}/branches`, { data: { branchId: w.alpha } });
    expect(add.status(), await add.text()).toBeLessThan(300);
    expect((await del(w.otto.id, w.alpha)).status()).toBe(200);
    expect(await membershipsOf(w.otto.id)).toHaveLength(0);
  });

  test("an owner with no shop can be given one and can have it taken away again (owners may work from no shop)", async ({ page }) => {
    const w = await seedManageWorld(page);
    await openTeam(page);
    await manage(page, w.otto.id);
    await pressed(page, `manage-base-${w.alpha}`, false);
    await page.getByTestId(`manage-base-${w.alpha}`).click();
    await page.getByTestId("manage-save").click();
    await expect(page.getByTestId("manage-saved")).toHaveText("Saved.");
    await expect(works(page, w.otto.id)).toHaveText("Alpha");

    await page.getByTestId(`manage-base-${w.alpha}`).click();
    await expect(page.getByTestId("manage-shop-hint")).toHaveCount(0); // no "at least one shop" rule for an owner
    await page.getByTestId("manage-save").click();
    await expect(page.getByTestId("manage-saved")).toHaveText("Saved.");
    await expect(works(page, w.otto.id)).toHaveText("No shop");
    expect(await membershipsOf(w.otto.id)).toHaveLength(0);
  });

  test("a homeworker's role control is locked with the reason, 'Works from' is Home, and the API refuses a role change", async ({ page }) => {
    const w = await seedManageWorld(page);
    await openTeam(page);
    await manage(page, w.hana.id);
    await expect(page.getByTestId("manage-role-help")).toHaveText("Homeworkers are invite-only; archive instead");
    await pressed(page, "manage-role-homeworker", true);
    for (const r of ["homeworker", "org_admin", "branch_manager", "agent", "social_media_manager", "referral_agent"]) {
      await expect(page.getByTestId(`manage-role-${r}`), r).toBeDisabled();
    }
    await pressed(page, "manage-base-home", true);
    await expect(page.getByTestId("manage-base-home")).toBeDisabled();
    await expect(page.locator(`[data-testid^="manage-base-"]`)).toHaveCount(1); // no shop chips for a homeworker

    const res = await page.request.patch(`/api/v2/organizations/me/members/${w.hana.id}/role`, { data: { orgRole: "agent" } });
    expect(res.status(), await res.text()).toBe(400);
    expect((await userRow(w.hana.id))?.orgRole).toBe("homeworker");
  });

  test("a homeworker's commission share saves, shows on /agency/homeworkers and is logged; the same value again logs nothing", async ({ page }) => {
    const w = await seedManageWorld(page);
    await openTeam(page);
    await manage(page, w.hana.id);
    const share = page.getByTestId("manage-share");
    await expect(share).toHaveValue("40");
    await expect(page.getByTestId("manage-save")).toBeDisabled();

    await share.fill("150");
    await expect(page.getByTestId("manage-share-error")).toHaveText("Profit share cannot exceed 100");
    await expect(page.getByTestId("manage-save")).toBeDisabled();
    await share.fill("abc");
    await expect(page.getByTestId("manage-share-error")).toBeVisible();
    await expect(page.getByTestId("manage-save")).toBeDisabled();
    await share.fill("40.0"); // the same number written differently is not a change
    await expect(page.getByTestId("manage-save")).toBeDisabled();

    await share.fill("55");
    await page.getByTestId("manage-save").click();
    await expect(page.getByTestId("manage-saved")).toHaveText("Saved.");
    expect(await homeworkerShareOf(w.hana.branchId)).toBe("55.00");

    await page.reload();
    await manage(page, w.hana.id);
    await expect(page.getByTestId("manage-share")).toHaveValue("55");
    expect(await changeLines(page)).toContain("Hana Homeworker's commission share changed from 40% to 55%");

    await page.goto("/agency/homeworkers");
    await expect(page.getByTestId(`row-homeworker-${w.hana.branchId}`)).toContainText("55%");

    // Saving the same share again (the API, as another client would) is not a change and is not logged.
    expect(await auditRows(w.agency.orgId, "homeworker.share")).toHaveLength(1);
    for (const same of ["55", "55.00"]) {
      const res = await page.request.patch(`/api/v2/homeworkers/${w.hana.branchId}`, { data: { profitSharePercent: same } });
      expect(res.status(), await res.text()).toBe(200);
    }
    expect(await auditRows(w.agency.orgId, "homeworker.share")).toHaveLength(1);
  });

  test("Pause access signs the person out and blocks sign-in; Restore access brings them back", async ({ page, playwright, baseURL }) => {
    const w = await seedManageWorld(page);
    const eliCtx: APIRequestContext = await playwright.request.newContext({ baseURL: baseURL! });
    await expectLoginOk(eliCtx, w.eli.email);
    expect((await eliCtx.get("/api/auth/user")).status()).toBe(200);

    await openTeam(page);
    await manage(page, w.eli.id);
    await expect(page.getByTestId("manage-access")).toHaveText("Pause access");
    await page.getByTestId("manage-access").click();
    await expect(page.getByTestId("suspend-dialog")).toBeVisible();
    await page.getByTestId("check-notify").click(); // no email to the test address
    await page.getByTestId("button-confirm-suspend").click();
    await expectToast(page, "Eli Elder suspended");

    await expect(status(page, w.eli.id)).toHaveAttribute("data-status", "paused");
    await expect(status(page, w.eli.id)).toHaveText("Access paused");
    await expect(page.getByTestId("manage-access")).toHaveText("Restore access");
    await expect(page.getByTestId("manage-role-help")).toHaveText("Restore access before changing the role.");
    await expect(page.getByTestId("manage-role-branch_manager")).toBeDisabled();
    await expect(page.getByTestId("team-kpi-working-value")).toHaveText("4"); // Olive, Otto, Dan and Hana; Eli is paused
    expect((await membershipsOf(w.eli.id)).every((m) => !m.isActive)).toBe(true);

    // They are really locked out: the live session is gone and signing in is refused.
    expect((await eliCtx.get("/api/auth/user")).status()).toBe(401);
    const blocked = await loginViaApi(eliCtx, w.eli.email);
    expect([401, 403]).toContain(blocked.status());

    await page.getByTestId("manage-access").click();
    await expectToast(page, "Eli Elder reactivated");
    await expect(status(page, w.eli.id)).toHaveAttribute("data-status", "active");
    await expect(page.getByTestId("manage-access")).toHaveText("Pause access");
    await expectLoginOk(eliCtx, w.eli.email);
    expect((await eliCtx.get("/api/auth/user")).status()).toBe(200);
    await eliCtx.dispose();

    const lines = await changeLines(page);
    expect(lines).toContain("Eli Elder's access paused");
    expect(lines).toContain("Eli Elder's access restored");
  });

  test("an owner cannot change their own role, pause or remove themselves (screen and API)", async ({ page }) => {
    const w = await seedManageWorld(page);
    await openTeam(page);
    await manage(page, w.olive.id);
    await expect(page.getByTestId("manage-name")).toContainText("(you)");
    await expect(page.getByTestId("manage-role-help")).toHaveText("You can't change your own role.");
    for (const r of ["org_admin", "branch_manager", "agent"]) await expect(page.getByTestId(`manage-role-${r}`)).toBeDisabled();
    await expect(page.getByTestId("manage-access")).toHaveCount(0);
    await expect(page.getByTestId("manage-remove")).toHaveCount(0);
    await expect(page.getByTestId("manage-archive")).toHaveCount(0);
    await expect(page.getByTestId("manage-save")).toBeDisabled();
    await expect(page.getByTestId("manage-edit-details")).toHaveText("View details");

    const demote = await page.request.patch(`/api/v2/organizations/me/members/${w.olive.id}/role`, { data: { orgRole: "agent" } });
    expect(demote.status()).toBe(400);
    const pause = await page.request.patch(`/api/v2/organizations/me/members/${w.olive.id}/suspended`, { data: { suspended: true } });
    expect(pause.status()).toBe(400);
    const remove = await page.request.post(`/api/v2/organizations/me/members/${w.olive.id}/remove`, { data: { confirm: "REMOVE" } });
    expect(remove.status()).toBe(400);
    expect((await remove.json()).message).toBe("You cannot remove yourself"); // the exact message (moved here from remove-user.spec.ts)
    expect((await userRow(w.olive.id))?.orgRole).toBe("org_admin");
    expect((await userRow(w.olive.id))?.banned).toBeFalsy();
  });

  test("Edit name and phone opens the drawer, saves, and the table shows the new name", async ({ page }) => {
    const w = await seedManageWorld(page);
    await openTeam(page);
    await manage(page, w.dan.id);
    await page.getByTestId("manage-edit-details").click();
    await expect(page.getByTestId("user-drawer")).toBeVisible();
    await page.getByTestId("input-drawer-first").fill("Daniel");
    await page.getByTestId("input-drawer-phone").fill("07700900999");
    await page.getByTestId("button-drawer-save").click();
    await expect.poll(async () => (await userRow(w.dan.id))?.firstName).toBe("Daniel");
    const saved = await userRow(w.dan.id);
    expect(saved?.name).toBe("Daniel Agent");
    expect(saved?.phone).toBe("07700900999");
    if (await page.getByTestId("button-close-drawer").isVisible()) await page.getByTestId("button-close-drawer").click();
    await expect(page.getByTestId("user-drawer")).toHaveCount(0);
    await expect(name(page, w.dan.id)).toHaveText("Daniel Agent");
    expect(await changeLines(page)).toContain("Daniel Agent's details updated");
  });

  test("Remove from team opens the hand-over dialog; with nothing open the person is removed and logged (hand-over rules: remove-user.spec.ts)", async ({ page }) => {
    const w = await seedManageWorld(page);
    await openTeam(page);
    await manage(page, w.dan.id);
    await page.getByTestId("manage-remove").click();
    await expect(page.getByTestId("remove-dialog")).toBeVisible();
    await expect(page.getByTestId("button-confirm-remove")).toBeDisabled();
    await page.getByTestId("input-remove-confirm").fill("REMOVE");
    await page.getByTestId("button-confirm-remove").click();
    await expectToast(page, "Dan Agent removed");
    await expect(row(page, w.dan.id)).toHaveCount(0);
    expect((await userRow(w.dan.id))?.banned).toBe(true);
    expect(await changeLines(page)).toContain("Dan Agent removed from the team");
  });

  test("Archive homeworker archives, locks them out and is logged (the sign-in lock is checked in remove-user.spec.ts)", async ({ page }) => {
    const w = await seedManageWorld(page);
    await openTeam(page);
    await manage(page, w.hana.id);
    await page.getByTestId("manage-archive").click();
    await page.getByTestId("button-confirm-archive-homeworker").click();
    await expectToast(page, "Homeworker archived");
    await expect(status(page, w.hana.id)).toHaveAttribute("data-status", "paused");
    await expect(page.getByTestId("manage-archive")).toHaveCount(0); // already archived
    await expect.poll(async () => (await auditRows(w.agency.orgId, "homeworker.archive")).length).toBe(1);
    expect(await changeLines(page)).toContain("Hana Homeworker archived");
  });
});

/* ======================================================================================= */

// One seeded team for every test that only LOOKS at it (see helpers/shared-world.ts). Tests that save, invite, pause, remove or
// age a person keep their own team in the describes above.
test.describe("read-only views of one seeded team", () => {
  const shared = sharedWorld(seedTeamWorld, async (page, w) => {
    await signIn(page, w.agency.adminEmail); // every per-test seed used to end signed in as the owner
  });
  test("the owner sees every section and the APIs answer 200, with no console errors", { tag: "@smoke" }, async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("ERR_BLOCKED_BY_CLIENT")) problems.push(`console.error: ${m.text()}`);
    });
    const w = await shared.use(page);
    await openTeam(page);
    await expect(page.getByTestId("team-title")).toHaveText("Your team, their roles and what they can see");
    for (const id of ["team-hero", "team-table-card", "permissions-card", "shops-card", "changes-card", "manage-panel", "team-invite-button", "team-upload-button"]) {
      await expect(page.getByTestId(id), id).toBeVisible();
    }
    await expect(page.getByTestId("team-no-org")).toHaveCount(0);
    expect((await page.request.get("/api/v2/organizations/me/team-overview")).status()).toBe(200);
    expect((await page.request.get("/api/v2/organizations/me/team-history?limit=6")).status()).toBe(200);
    expect(w.today).toBe(londonToday());
    expect(problems).toEqual([]);
  });

  test("every row shows the right role pill, works-from text, status and seen line", async ({ page }) => {
    const w = await shared.use(page);
    await openTeam(page);
    const T = w.today;

    // role pill / works from / status
    const expectations = [
      { p: w.olive, role: "Owner", works: "Alpha", status: "active" },
      { p: w.mia, role: "Manager", works: "Alpha", status: "off" },
      { p: w.ann, role: "Agent", works: /Alpha.*Beta|Beta.*Alpha/, status: "active" },
      { p: w.hana, role: "Homeworker", works: "Home", status: "active" },
      { p: w.sue, role: "Social Media Manager", works: "Delta", status: "active" },
      { p: w.pat, role: "Agent", works: "Beta", status: "paused" },
      { p: w.gary, role: "Agent", works: "Gamma", status: "off" },
      { p: w.ian, role: "Agent", works: "Beta", status: "invited" },
    ] as const;
    for (const e of expectations) {
      await expect(name(page, e.p.id), e.p.name).toHaveText(e.p.name);
      await expect(role(page, e.p.id), `${e.p.name} role`).toHaveText(e.role);
      await expect(works(page, e.p.id), `${e.p.name} works from`).toHaveText(e.works);
      await expect(status(page, e.p.id), `${e.p.name} status`).toHaveAttribute("data-status", e.status);
    }
    await expect(status(page, w.mia.id)).toHaveText("Off today");
    await expect(status(page, w.pat.id)).toHaveText("Access paused");
    await expect(status(page, w.ian.id)).toHaveText("Invite sent");
    await expect(status(page, w.olive.id)).toHaveText("Active");

    // seen line
    await expect(seen(page, w.olive.id)).toHaveText("Online now");
    await expect(seen(page, w.ann.id)).toHaveText("Active 30 min ago");
    await expect(seen(page, w.hana.id)).toHaveText("Active 3 hr ago");
    await expect(seen(page, w.pat.id)).toHaveText("Active 3 days ago");
    await expect(seen(page, w.sue.id)).toHaveText("Not seen yet");
    await expect(seen(page, w.mia.id)).toHaveText(`Holiday until ${dayLabel(addDays(T, 2))}`);
    // Two approved leaves that follow each other directly count as one holiday.
    await expect(seen(page, w.gary.id)).toHaveText(`Holiday until ${dayLabel(addDays(T, 4))}`);
    await expect(seen(page, w.ian.id)).toHaveText(`Invite sent ${dayLabel(T)}`);

    // A suspended person keeps their activity line; the panel line repeats role, works from and seen.
    await manage(page, w.pat.id);
    await expect(page.getByTestId("manage-line")).toHaveText("Agent · Beta · Active 3 days ago");
    await expect(page.getByTestId("manage-status")).toHaveAttribute("data-status", "paused");
  });

  test("All, each shop (the two-shop agent in both), Homeworkers, Invites and Paused list the right people with the 'N of M shown' line", async ({ page }) => {
    const w = await shared.use(page);
    await openTeam(page);
    const sub = page.getByTestId("team-sub");
    await expect(sub).toHaveText(`8 of 8 shown. ${SUB_TAIL}`);
    expect(await rowCount(page)).toBe(8);

    const cases: Array<{ key: string; ids: string[] }> = [
      { key: `shop:${w.alpha}`, ids: [w.olive.id, w.mia.id, w.ann.id] },
      { key: `shop:${w.beta}`, ids: [w.ann.id, w.pat.id, w.ian.id] },
      { key: `shop:${w.gamma}`, ids: [w.gary.id] },
      { key: `shop:${w.delta}`, ids: [w.sue.id] },
      { key: "home", ids: [w.hana.id] },
      { key: "invites", ids: [w.ian.id] },
      { key: "paused", ids: [w.pat.id] },
    ];
    for (const c of cases) {
      await page.getByTestId(`team-filter-${c.key}`).click();
      await expect(sub, c.key).toHaveText(`${c.ids.length} of 8 shown. ${SUB_TAIL}`);
      for (const id of c.ids) await expect(row(page, id), `${c.key} ${id}`).toBeVisible();
      expect(await rowCount(page), c.key).toBe(c.ids.length);
    }

    // A shop with nobody: empty table and the empty message.
    await page.getByTestId(`team-filter-shop:${w.epsilon}`).click();
    await expect(sub).toHaveText(`0 of 8 shown. ${SUB_TAIL}`);
    await expect(page.getByTestId("team-empty")).toHaveText("No one matches that search.");
    await expect(page.getByTestId("manage-empty")).toBeVisible();
    await expect(page.getByTestId("manage-panel")).toHaveCount(0);

    await page.getByTestId("team-filter-all").click();
    expect(await rowCount(page)).toBe(8);
    await pressed(page, "team-filter-all", true);
    await pressed(page, `team-filter-shop:${w.alpha}`, false);
  });

  test("search matches a name or an email in any letter case and combines with a filter", async ({ page }) => {
    const w = await shared.use(page);
    await openTeam(page);
    const search = page.getByTestId("team-search");
    const sub = page.getByTestId("team-sub");

    await search.fill("GARY GAMMA");
    await expect(sub).toHaveText(`1 of 8 shown. ${SUB_TAIL}`);
    await expect(row(page, w.gary.id)).toBeVisible();

    // By email: a fragment that only Ian's address has.
    await search.fill(w.ian.email.split("@")[0].toUpperCase());
    await expect(sub).toHaveText(`1 of 8 shown. ${SUB_TAIL}`);
    await expect(row(page, w.ian.id)).toBeVisible();

    // The shared "@e2e.test" matches everyone seeded with that domain (all eight).
    await search.fill("@e2e.test");
    await expect(sub).toHaveText(`8 of 8 shown. ${SUB_TAIL}`);

    // A name and a filter combine: Ann is in Alpha and Beta, not in Gamma.
    await search.fill("ann agent");
    await expect(sub).toHaveText(`1 of 8 shown. ${SUB_TAIL}`);
    await page.getByTestId(`team-filter-shop:${w.gamma}`).click();
    await expect(page.getByTestId("team-empty")).toBeVisible();
    await page.getByTestId(`team-filter-shop:${w.beta}`).click();
    await expect(row(page, w.ann.id)).toBeVisible();
    expect(await rowCount(page)).toBe(1);

    await search.fill("zzz-nobody");
    await expect(page.getByTestId("team-empty")).toBeVisible();
    await search.fill("");
    await page.getByTestId("team-filter-all").click();
    await expect(sub).toHaveText(`8 of 8 shown. ${SUB_TAIL}`);
  });

  test("the four figures and the seats line match the seeded team", async ({ page }) => {
    const w = await shared.use(page);
    await openTeam(page);

    await expect(page.getByTestId("team-kpi-members-label")).toHaveText("Team members");
    await expect(page.getByTestId("team-kpi-members-value")).toHaveText("7");
    await expect(page.getByTestId("team-kpi-members-sub")).toHaveText("6 in shops · 1 homeworkers");

    await expect(page.getByTestId("team-kpi-working-label")).toHaveText("Working today");
    await expect(page.getByTestId("team-kpi-working-value")).toHaveText("4");
    const off = page.getByTestId("team-kpi-working-sub");
    await expect(off).toContainText("Mia");
    await expect(off).toContainText("Gary");
    await expect(off).toContainText("off today");
    await expect(off).not.toContainText("Pat"); // paused is not "off today"

    await expect(page.getByTestId("team-kpi-invites-value")).toHaveText("1");
    await expect(page.getByTestId("team-kpi-invites-sub")).toHaveText("Not yet accepted");

    await expect(page.getByTestId("team-kpi-shops-value")).toHaveText("2 of 5");
    await expect(page.getByTestId("team-kpi-shops-sub")).toHaveText("Delta, Epsilon, Gamma need cover");

    // Seats: six active people (the paused one does not hold a seat) + the pending invite, out of nine.
    await expect(page.getByTestId("team-seats-value")).toHaveText(`7 / ${w.seatLimit}`);
    await expect(page.getByTestId("team-seats-note")).toHaveText("incl. 1 pending invite");
    const api = await dataOf<{ used: number; limit: number; pendingInvites: number }>(await page.request.get("/api/v2/organizations/me/seats"));
    expect(api).toMatchObject({ used: 7, limit: 9, pendingInvites: 1 });
  });

  test("Covered vs Needs cover: off people, a shop with only a social media manager, the two-shop agent covering both, and a shop with nobody", async ({ page }) => {
    const w = await shared.use(page);
    await openTeam(page);
    const badge = (id: string) => page.getByTestId(`shop-badge-${id}`);
    const people = (id: string) => page.getByTestId(`shop-people-${id}`);

    // Alpha: Olive in, Mia off, Ann (also at Beta). Sorted by name.
    await expect(badge(w.alpha)).toHaveText("Covered");
    await expect(people(w.alpha)).toHaveText("Ann Agent (also at Beta) · Mia Manager (off) · Olive Owner");
    // Beta: Ann (also at Alpha). Pat is paused and Ian has not accepted, so neither is listed.
    await expect(badge(w.beta)).toHaveText("Covered");
    await expect(people(w.beta)).toHaveText("Ann Agent (also at Alpha)");
    // Gamma: its only eligible person is on approved leave.
    await expect(badge(w.gamma)).toHaveText("Needs cover");
    await expect(people(w.gamma)).toHaveText("Gary Gamma (off)");
    // Delta: only a social media manager is assigned, who does not cover a shop. Epsilon: nobody.
    await expect(badge(w.delta)).toHaveText("Needs cover");
    await expect(people(w.delta)).toHaveText("No one assigned");
    await expect(badge(w.epsilon)).toHaveText("Needs cover");
    await expect(people(w.epsilon)).toHaveText("No one assigned");

    // Shops are listed in name order and the label gets " shop".
    const labels = await page.locator('[data-testid^="shop-row-"] b').allInnerTexts();
    expect(labels).toEqual(["Alpha shop", "Beta shop", "Delta shop", "Epsilon shop", "Gamma shop"]);
  });

  test("the matrix has five rows and is read-only, the Owner column is all allowed, and head counts match the team", async ({ page }) => {
    const w = await shared.use(page);
    await openTeam(page);
    const card = page.getByTestId("permissions-card");
    await expect(card.locator('[data-testid^="matrix-row-"]')).toHaveCount(5);
    for (const k of ["quotes", "allBookings", "targets", "export", "team"]) {
      await expect(page.getByTestId(`matrix-row-${k}`), k).toBeVisible();
      await expect(page.getByTestId(`matrix-cell-org_admin-${k}`), `owner ${k}`).toHaveAttribute("data-allowed", "true");
    }
    // No controls at all inside the card.
    await expect(card.locator('[role="switch"], [aria-pressed], button, input, select, [role="checkbox"]')).toHaveCount(0);

    // A few hand-checked cells and notes.
    await expect(page.getByTestId("matrix-cell-agent-quotes")).toHaveAttribute("data-allowed", "true");
    await expect(page.getByTestId("matrix-cell-agent-targets")).toHaveAttribute("data-allowed", "false");
    await expect(page.getByTestId("matrix-cell-branch_manager-allBookings")).toHaveAttribute("data-allowed", "false");
    await expect(page.getByTestId("matrix-note-branch_manager-allBookings")).toHaveText("Own shop");
    await expect(page.getByTestId("matrix-note-branch_manager-targets")).toHaveText("Own agents");
    await expect(page.getByTestId("matrix-note-branch_manager-export")).toHaveText("Reports, operators");
    await expect(page.getByTestId("matrix-note-agent-allBookings")).toHaveText("Own shop");
    await expect(page.getByTestId("matrix-note-agent-export")).toHaveText("Tour operators");
    await expect(page.getByTestId("matrix-note-homeworker-export")).toHaveText("Tour operators");
    await expect(page.getByTestId("matrix-note-social_media_manager-allBookings")).toHaveText("Read only");
    await expect(page.getByTestId("matrix-row-quotes")).toContainText("In their own shop");
    await expect(page.getByTestId("matrix-note-homeworker-targets")).toHaveText("Own target");
    await expect(page.getByTestId("matrix-note-social_media_manager-quotes")).toHaveText("Social only");
    await expect(page.getByTestId("matrix-cell-social_media_manager-team")).toHaveAttribute("data-allowed", "false");

    // Head counts follow the first role of every row, pending invite included: 4 agents (Ann, Pat, Gary, Ian), 1 of each other.
    await expect(page.getByTestId("matrix-head-agent")).toContainText("4 people");
    await expect(page.getByTestId("matrix-head-org_admin")).toContainText("1 person");
    await expect(page.getByTestId("matrix-head-branch_manager")).toContainText("1 person");
    await expect(page.getByTestId("matrix-head-homeworker")).toContainText("1 person");
    await expect(page.getByTestId("matrix-head-social_media_manager")).toContainText("1 person");
    expect(w.ian.id).not.toBe("");

    // Clicking a cell does nothing.
    await page.getByTestId("matrix-cell-agent-targets").click({ force: true });
    await expect(page.getByTestId("matrix-cell-agent-targets")).toHaveAttribute("data-allowed", "false");
  });

  test("'What they can do' follows the selected person's role, previews an unsaved role pick, and never changes the saved role", async ({ page }) => {
    const w = await shared.use(page);
    await openTeam(page);
    const perm = (k: string) => page.getByTestId(`perm-row-${k}`);
    const allowed = async (expected: Record<string, boolean>) => {
      for (const [k, v] of Object.entries(expected)) await expect(perm(k), k).toHaveAttribute("data-allowed", v ? "true" : "false");
    };

    await manage(page, w.olive.id);
    await allowed({ quotes: true, allBookings: true, targets: true, export: true, team: true });
    await manage(page, w.mia.id);
    await allowed({ quotes: true, allBookings: false, targets: false, export: false, team: false });
    await expect(perm("allBookings")).toContainText("Own shop");
    await manage(page, w.sue.id);
    await allowed({ quotes: false, allBookings: false, targets: false, export: false, team: false });
    await expect(perm("quotes")).toContainText("Social only");
    await expect(perm("allBookings")).toContainText("Read only");
    await manage(page, w.hana.id);
    await allowed({ quotes: true, allBookings: false, targets: false, export: false, team: false });
    await expect(perm("targets")).toContainText("Own target");

    // Ann: agent now; picking Owner previews all five, Referral partner previews the hub-only note. Nothing is saved.
    await manage(page, w.ann.id);
    await allowed({ quotes: true, allBookings: false, targets: false, export: false, team: false });
    await expect(perm("allBookings")).toContainText("Own shop");
    await page.getByTestId("manage-role-org_admin").click();
    await allowed({ quotes: true, allBookings: true, targets: true, export: true, team: true });
    await page.getByTestId("manage-role-referral_agent").click();
    await expect(page.getByTestId("manage-referral-note")).toHaveText("Referral hub only");
    await expect(perm("quotes")).toHaveCount(0);
    expect((await userRow(w.ann.id))?.orgRole).toBe("agent");
  });

  test("'Invite several people at once' and 'Upload spreadsheet' both lead to /agency/team/invite", async ({ page }) => {
    const w = await shared.use(page);
    await openTeam(page);

    await page.getByTestId("team-invite-button").click();
    await page.getByTestId("team-invite-more").click();
    await expect(page).toHaveURL(/\/agency\/team\/invite$/);
    await expect(page.getByTestId("invite-title")).toBeVisible();

    await page.goBack();
    await openTeam(page);
    const csv = ["first name,last name,email,role,branch", `Gina,Good,${uniqueEmail("csv")},Agent,Alpha`].join("\n");
    await page.getByTestId("team-upload").setInputFiles({ name: "team.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await expect(page).toHaveURL(/\/agency\/team\/invite$/);
    await expect(page.getByTestId("invite-title")).toBeVisible();
    await expect(page.getByTestId("ready-count")).toHaveText("1 invite ready");
    // Nothing was sent by opening the page.
    expect(await userCount(w.agency.orgId)).toBe(8);
  });
});
