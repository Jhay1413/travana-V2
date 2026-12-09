/**
 * Helpers for the Teams & Roles spec (e2e/team/teams-roles.spec.ts). Setup goes through the test database and the app's
 * own API; the behaviour under test is driven through the screens.
 *
 * Every expected date is computed from the London calendar day, never a fixed date, and written without the app's own date
 * helpers (the day names below are typed out) so a wrong helper cannot agree with itself.
 */
import "./test-db-env";
import type { APIRequestContext, Page } from "@playwright/test";
import { makeBranch, makeBranchMember } from "../../server/v2/test/factories";
import { signIn } from "./deals";
import { expect } from "./fixtures";
import { inviteViaApi } from "./flows";
import { queryRows, seedAgency, seedHomeworker, seedMember, uniqueEmail, type SeededAgency } from "./seed";

/* ----------------------------------- dates ----------------------------------- */

/** Today's date in London as YYYY-MM-DD. */
export function londonToday(now: Date = new Date()): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return p; // en-CA formats as YYYY-MM-DD
}

/** YYYY-MM-DD plus whole days (calendar arithmetic, no time zone involved). */
export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Wed 9 Dec": the short day the page shows after "Holiday until" and "Invite sent". */
export function dayLabel(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}

/* ------------------------------- row-level setup ------------------------------ */

export type LeaveStatus = "Approved" | "Pending" | "Rejected" | "Cancelled";

/** One leave row (the HR record is created on first use). Both dates inclusive, YYYY-MM-DD. */
export async function addLeave(orgId: string, userId: string, status: LeaveStatus, from: string, to: string): Promise<void> {
  const [record] = await queryRows<{ id: string }>(
    `insert into hr_records (org_id, user_id) values ($1, $2) on conflict (user_id) do update set org_id = excluded.org_id returning id`,
    [orgId, userId],
  );
  await queryRows(`insert into hr_leaves (hr_record_id, type, from_date, to_date, status) values ($1, 'Annual', $2, $3, $4)`, [record.id, from, to, status]);
}

/** Writes the last-seen stamp directly (null = never seen). */
export async function setLastActive(userId: string, at: Date | null): Promise<void> {
  await queryRows(`update "user" set last_active_at = $1 where id = $2`, [at ? at.toISOString() : null, userId]);
}

export async function lastActiveOf(userId: string): Promise<Date | null> {
  const [row] = await queryRows<{ at: string | null }>(`select last_active_at::text as at from "user" where id = $1`, [userId]);
  return row?.at ? new Date(row.at) : null;
}

/** Minutes, hours and days before now, as a Date. */
export const ago = (ms: number): Date => new Date(Date.now() - ms);
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export async function addShop(orgId: string, name: string): Promise<string> {
  const shop = await makeBranch(orgId, { name, branchType: "shop", email: uniqueEmail("shop") });
  return shop.id;
}

export async function addShopMembership(orgId: string, branchId: string, userId: string, orgRole: string): Promise<void> {
  await makeBranchMember({ orgId, branchId, userId, orgRole, isActive: true });
}

export async function addRoleRow(orgId: string, userId: string, role: string): Promise<void> {
  await queryRows(`insert into user_org_roles (user_id, org_id, role) values ($1, $2, $3) on conflict do nothing`, [userId, orgId, role]);
}

export async function setHomeworkerShare(branchId: string, percent: number): Promise<void> {
  await queryRows(`update branches set profit_share_percent = $1 where id = $2`, [percent.toFixed(2), branchId]);
}

/* --------------------------------- reading rows -------------------------------- */

export interface AuditRow {
  action: string;
  metadata: Record<string, unknown>;
}

/** The org's audit rows whose action starts with the prefix, oldest first. */
export async function auditRows(orgId: string, prefix: string): Promise<AuditRow[]> {
  const rows = await queryRows<{ action: string; metadata: Record<string, unknown> }>(
    `select action, metadata from admin_audit_log where target_org_id = $1 and action like $2 order by created_at, id`,
    [orgId, `${prefix}%`],
  );
  return rows;
}

export async function membershipsOf(userId: string): Promise<Array<{ branchId: string; orgRole: string; isActive: boolean }>> {
  const rows = await queryRows<{ branch_id: string; org_role: string; is_active: boolean }>(
    `select branch_id, org_role, is_active from branch_members where user_id = $1 order by branch_id`,
    [userId],
  );
  return rows.map((r) => ({ branchId: r.branch_id, orgRole: r.org_role, isActive: r.is_active }));
}

export async function userRow(id: string): Promise<{ orgRole: string | null; firstName: string | null; name: string; phone: string | null; banned: boolean | null } | undefined> {
  const [r] = await queryRows<{ org_role: string | null; first_name: string | null; name: string; phone_number: string | null; banned: boolean | null }>(
    `select org_role, "firstName" as first_name, name, "phoneNumber" as phone_number, banned from "user" where id = $1`,
    [id],
  );
  return r ? { orgRole: r.org_role, firstName: r.first_name, name: r.name, phone: r.phone_number, banned: r.banned } : undefined;
}

export async function userCount(orgId: string): Promise<number> {
  const [r] = await queryRows<{ n: string }>(`select count(*)::text as n from "user" where org_id = $1`, [orgId]);
  return Number(r.n);
}

/** The user's id, waiting up to 15 s for the row (a toast on screen can appear before the test's own connection sees it). */
export async function userIdByEmail(email: string): Promise<string> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const [r] = await queryRows<{ id: string }>(`select id from "user" where email = $1`, [email.toLowerCase()]);
    if (r) return r.id;
    if (Date.now() > deadline) throw new Error(`No user with email ${email}`);
    await new Promise((res) => setTimeout(res, 250));
  }
}

export async function homeworkerShareOf(branchId: string): Promise<string | null> {
  const [r] = await queryRows<{ share: string | null }>(`select profit_share_percent::text as share from branches where id = $1`, [branchId]);
  return r?.share ?? null;
}

/* ----------------------------------- worlds ---------------------------------- */

export interface Person {
  id: string;
  email: string;
  name: string;
}

function person(u: { id: string; email: string; name: string }): Person {
  return { id: u.id, email: u.email, name: u.name };
}

export interface TeamWorld {
  agency: SeededAgency;
  today: string;
  seatLimit: number;
  /** Shop ids. Alpha is the agency's default shop. */
  alpha: string;
  beta: string;
  gamma: string;
  delta: string;
  epsilon: string;
  olive: Person;
  mia: Person;
  ann: Person;
  hana: Person & { branchId: string };
  sue: Person;
  pat: Person;
  gary: Person;
  ian: Person;
}

/**
 * The agency used by most checks. Worked out by hand (London today = T):
 *
 *   Shops (name order): Alpha, Beta, Delta, Epsilon, Gamma.
 *   Olive Owner      owner, Alpha                      last seen now (her own requests)  -> Active
 *   Mia Manager      manager, Alpha                    approved leave T-1..T+2            -> Off today, "Holiday until T+2"
 *   Ann Agent        agent, Alpha + Beta               last seen 30 min ago               -> Active
 *   Hana Homeworker  homeworker, home, share 40%       last seen 3 hours ago              -> Active
 *   Sue Social       social media manager, Delta       never seen                         -> Active, "Not seen yet"
 *   Pat Paused       agent, Beta, suspended            last seen 3 days ago               -> Access paused
 *   Gary Gamma       agent, Gamma                      approved leaves T..T+1 and T+2..T+4 (chained) -> Off today, "Holiday until T+4"
 *   Ian Invited      pending invite, agent, Beta       invited just now                   -> Invite sent
 *
 * 7 members (6 in shops, 1 homeworker), 4 working (Olive, Ann, Hana, Sue), Mia and Gary off, 1 invite, and
 * 2 of 5 shops covered (Alpha and Beta). Seats used = 6 active (Pat is paused) + 1 pending = 7 of 9.
 */
export async function seedTeamWorld(page: Page): Promise<TeamWorld> {
  const seatLimit = 9;
  const agency = await seedAgency({ seatLimit, branchName: "Alpha" });
  const org = agency.orgId;
  const today = londonToday();
  const beta = await addShop(org, "Beta");
  const gamma = await addShop(org, "Gamma");
  const delta = await addShop(org, "Delta");
  const epsilon = await addShop(org, "Epsilon");

  const mia = await seedMember({ orgId: org, branchId: agency.branchId, orgRole: "branch_manager", firstName: "Mia", lastName: "Manager" });
  const ann = await seedMember({ orgId: org, branchId: agency.branchId, orgRole: "agent", firstName: "Ann", lastName: "Agent" });
  await addShopMembership(org, beta, ann.id, "agent");
  const sue = await seedMember({ orgId: org, branchId: delta, orgRole: "social_media_manager", firstName: "Sue", lastName: "Social" });
  const pat = await seedMember({ orgId: org, branchId: beta, orgRole: "agent", firstName: "Pat", lastName: "Paused" });
  const gary = await seedMember({ orgId: org, branchId: gamma, orgRole: "agent", firstName: "Gary", lastName: "Gamma" });
  const hw = await seedHomeworker(org);
  await setHomeworkerShare(hw.branchId, 40);
  await addLeave(org, mia.id, "Approved", addDays(today, -1), addDays(today, 2));
  await addLeave(org, gary.id, "Approved", today, addDays(today, 1));
  await addLeave(org, gary.id, "Approved", addDays(today, 2), addDays(today, 4));

  await setLastActive(ann.id, ago(30 * MINUTE));
  await setLastActive(hw.id, ago(3 * HOUR));
  await setLastActive(pat.id, ago(3 * DAY));

  // Through the app, as the owner would do it: suspend Pat and invite Ian.
  await signIn(page, agency.adminEmail);
  const suspended = await page.request.patch(`/api/v2/organizations/me/members/${pat.id}/suspended`, { data: { suspended: true } });
  expect(suspended.status(), await suspended.text()).toBe(200);
  const ianEmail = uniqueEmail("ian");
  const sent = await inviteViaApi(page.request, { email: ianEmail, orgRole: "agent", branchId: beta, firstName: "Ian", lastName: "Invited" });
  expect(sent.status, sent.raw).toBe(201);

  return {
    agency,
    today,
    seatLimit,
    alpha: agency.branchId,
    beta,
    gamma,
    delta,
    epsilon,
    olive: { id: agency.adminId, email: agency.adminEmail, name: "Olive Owner" },
    mia: person(mia),
    ann: person(ann),
    hana: { ...person({ id: hw.id, email: hw.email, name: "Hana Homeworker" }), branchId: hw.branchId },
    sue: person(sue),
    pat: person(pat),
    gary: person(gary),
    ian: { id: sent.data?.userId ?? "", email: ianEmail, name: "Ian Invited" },
  };
}

export interface ManageWorld {
  agency: SeededAgency;
  alpha: string;
  beta: string;
  gamma: string;
  olive: Person;
  /** Agent in Alpha only. */
  dan: Person;
  /** Agent in Alpha and Beta. */
  eli: Person;
  /** Homeworker with a 40% share. */
  hana: Person & { branchId: string };
  /** Owner with no shop at all. */
  otto: Person;
}

/** A smaller agency for the Manage panel: three shops, one single-shop agent, one two-shop agent, a homeworker and a shopless owner. */
export async function seedManageWorld(page: Page): Promise<ManageWorld> {
  const agency = await seedAgency({ seatLimit: 12, branchName: "Alpha" });
  const org = agency.orgId;
  const beta = await addShop(org, "Beta");
  const gamma = await addShop(org, "Gamma");
  const dan = await seedMember({ orgId: org, branchId: agency.branchId, orgRole: "agent", firstName: "Dan", lastName: "Agent" });
  const eli = await seedMember({ orgId: org, branchId: agency.branchId, orgRole: "agent", firstName: "Eli", lastName: "Elder" });
  await addShopMembership(org, beta, eli.id, "agent");
  const hw = await seedHomeworker(org);
  await setHomeworkerShare(hw.branchId, 40);
  // An owner with no shop: an active user of the organisation with no branch membership.
  const otto = await seedMember({ orgId: org, branchId: agency.branchId, orgRole: "org_admin", firstName: "Otto", lastName: "Owner" });
  await queryRows(`delete from branch_members where user_id = $1`, [otto.id]);
  await signIn(page, agency.adminEmail);
  return {
    agency,
    alpha: agency.branchId,
    beta,
    gamma,
    olive: { id: agency.adminId, email: agency.adminEmail, name: "Olive Owner" },
    dan: person(dan),
    eli: person(eli),
    hana: { ...person({ id: hw.id, email: hw.email, name: "Hana Homeworker" }), branchId: hw.branchId },
    otto: person(otto),
  };
}

/* ------------------------------------ screen ----------------------------------- */

/** Opens /agency/team and waits until the roster, the figures and the seats line have loaded. */
export async function openTeam(page: Page): Promise<void> {
  await page.goto("/agency/team");
  await expect(page.getByTestId("team-title")).toBeVisible();
  await expect(page.getByTestId("team-kpis")).toBeVisible();
  await expect(page.getByTestId("team-seats-value")).not.toHaveText("–");
  await expect(page.locator('[data-testid^="team-row-"]').first()).toBeVisible();
}

/** Clicks Manage on a person and waits for the panel to show them. */
export async function manage(page: Page, id: string): Promise<void> {
  await page.getByTestId(`team-manage-${id}`).click();
  await expect(page.getByTestId("manage-panel")).toHaveAttribute("data-user-id", id);
}

/** The "What changed" lines in the order shown (newest first). */
export async function changeLines(page: Page): Promise<string[]> {
  return page.getByTestId("change-what").allInnerTexts();
}

export async function visibleRowIds(page: Page): Promise<string[]> {
  const ids = await page.locator('[data-testid^="team-row-"]').evaluateAll((els) => els.map((e) => (e.getAttribute("data-testid") ?? "").replace("team-row-", "")));
  return ids;
}

export interface Overview {
  today: string;
  members: Array<{ userId: string; lastActiveAt: string | null; leaveUntil: string | null }>;
  shops: Array<{ branchId: string; name: string; covered: boolean; people: Array<{ userId: string; name: string; offToday: boolean; otherShops: string[] }> }>;
}

export async function overviewApi(request: APIRequestContext): Promise<{ status: number; data: Overview | null }> {
  const res = await request.get("/api/v2/organizations/me/team-overview");
  if (res.status() !== 200) return { status: res.status(), data: null };
  return { status: 200, data: ((await res.json()) as { data: Overview }).data };
}
