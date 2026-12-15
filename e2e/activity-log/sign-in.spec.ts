import { signIn } from "../helpers/deals";
import { expect, loginViaApi, test } from "../helpers/fixtures";
import { fetchActivity, waitForActivity } from "../helpers/activity-log";
import { seedAgency, seedPlatformAdmin, seedMember, unique } from "../helpers/seed";

/**
 * Sign-in, failed sign-in and sign-out reach the audit log of the right agency. A failed sign-in with an unknown email has no
 * agency: only the Super Admin can see it, and the typed address is masked down to its domain.
 */
test.describe("audit log: sign-in events", () => {
  test("a sign-in and a sign-out appear in that agency's log, with who and when", { tag: "@smoke" }, async ({ page }) => {
    const agency = await seedAgency();
    const adminId = await signIn(page, agency.adminEmail);

    const signedIn = await waitForActivity(page, { action: "auth.sign_in" }, (i) => i.actorUserId === adminId, "the sign-in row");
    expect(signedIn).toMatchObject({ orgId: agency.orgId, label: "Signed in", category: "Sign-in", actorName: "Olive Owner", impersonated: false });
    expect(Math.abs(Date.now() - new Date(signedIn.createdAt).getTime())).toBeLessThan(5 * 60_000);

    const out = await page.request.get("/api/logout", { maxRedirects: 0 });
    expect([200, 302]).toContain(out.status());
    await signIn(page, agency.adminEmail);
    const signedOut = await waitForActivity(page, { action: "auth.sign_out" }, (i) => i.actorUserId === adminId, "the sign-out row");
    expect(signedOut).toMatchObject({ orgId: agency.orgId, label: "Signed out" });
  });

  test("a wrong password for a known user is logged against their agency, never the other one", async ({ page }) => {
    const a = await seedAgency();
    const b = await seedAgency();
    const res = await loginViaApi(page.request, a.adminEmail, "not-the-password");
    expect(res.status()).toBe(401);

    await signIn(page, a.adminEmail);
    const failed = await waitForActivity(page, { action: "auth.sign_in_failed" }, (i) => i.actorUserId === a.adminId, "the failed sign-in row");
    expect(failed.orgId).toBe(a.orgId);
    expect(failed.entityLabel).toMatch(/^\*\*\*@/);
    expect(JSON.stringify(failed)).not.toContain(a.adminEmail.split("@")[0]);
    expect(JSON.stringify(failed)).not.toContain("not-the-password");

    await signIn(page, b.adminEmail);
    expect((await fetchActivity(page, { action: "auth.sign_in_failed" })).items).toEqual([]);
  });

  test("an unknown email is logged with no agency: hidden from agency owners, visible to the Super Admin, masked", async ({ page }) => {
    const agency = await seedAgency();
    const domain = `${unique("nowhere")}.example`;
    const typed = `Someone.Else@${domain}`;
    expect((await loginViaApi(page.request, typed, "whatever")).status()).toBe(401);

    // The agency owner never sees it.
    await signIn(page, agency.adminEmail);
    await expect.poll(async () => (await fetchActivity(page, { q: domain })).total, { timeout: 5_000 }).toBe(0);

    // The Super Admin does, with the address cut down to its domain.
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    const row = await waitForActivity(page, { action: "auth.sign_in_failed", q: domain }, () => true, "the unknown-email row");
    expect(row).toMatchObject({ orgId: null, orgName: null, actorUserId: null, entityLabel: `***@${domain}` });
    expect(JSON.stringify(row)).not.toContain("Someone");
  });

  test("a member's sign-in lands in their own agency's log, not a neighbour's", async ({ page }) => {
    const a = await seedAgency();
    const b = await seedAgency();
    const agent = await seedMember({ orgId: a.orgId, branchId: a.branchId, orgRole: "agent" });
    await signIn(page, agent.email);
    await signIn(page, a.adminEmail);
    await waitForActivity(page, { action: "auth.sign_in" }, (i) => i.actorUserId === agent.id, "the agent's sign-in in agency A");
    await signIn(page, b.adminEmail);
    expect((await fetchActivity(page, { actorId: agent.id })).total).toBe(0);
  });
});

