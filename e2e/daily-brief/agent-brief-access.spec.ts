/**
 * Who may open the Agent brief: the agency owner only, for people of their own agency.
 *
 * Covered: the owner gets the data and the page; a shop manager, agent, homeworker, social media manager and referral agent get
 * 403 from the API (brief, read note, save note) and the "access denied" page, and nothing is saved; another agency's owner gets
 * 404 for this agency's agent (brief, read note, save note, and the page's not-found message) and nothing is saved; a bad day is
 * a 400; a Super Admin with no agency in context is told to open one.
 */
import { signIn } from "../helpers/deals";
import { AB, fetchAgentBrief, openAgentBrief } from "../helpers/agent-brief";
import { expect, expectLoginOk, test } from "../helpers/fixtures";
import { queryRows, seedPlatformAdmin, TEST_PASSWORD } from "../helpers/seed";
import { workWorld } from "../helpers/work";

const noteRows = async (userId: string) => (await queryRows(`select 1 from agent_brief_notes where subject_user_id = $1`, [userId])).length;

test.describe("who may open the Agent brief", () => {
  test("the owner gets the data and the page", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.admin.email);
    const brief = await fetchAgentBrief(page, w.agent.id);
    expect(brief.agent.id).toBe(w.agent.id);
    expect(brief.day).toBe("today");
    await openAgentBrief(page, w.agent.id);
    await expect(page.getByTestId("agent-brief-name")).toHaveText(brief.agent.name);
    expect((await page.request.get(`${AB}/${w.agent.id}?day=tomorrow`)).status()).toBe(400);
  });

  test("a shop manager, agent, homeworker, social media manager and referral agent are refused and save nothing", async ({ page }) => {
    const w = await workWorld(page);
    const people = [
      ["shop manager", w.manager1.email],
      ["agent", w.agent.email],
      ["homeworker", w.homeworker.email],
      ["social media manager", w.smm.email],
      ["referral agent", w.referral.email],
    ] as const;
    for (const [who, email] of people) {
      await signIn(page, email);
      const read = await page.request.get(`${AB}/${w.agent.id}?day=today`);
      expect(read.status(), `${who} read: ${await read.text()}`).toBe(403);
      const note = await page.request.get(`${AB}/${w.agent.id}/notes`);
      expect(note.status(), `${who} note read: ${await note.text()}`).toBe(403);
      const save = await page.request.put(`${AB}/${w.agent.id}/notes`, { data: { body: `sneaky from ${who}` } });
      expect(save.status(), `${who} note save: ${await save.text()}`).toBe(403);
      await page.goto(`/agency/daily-brief/agents/${w.agent.id}`);
      await expect(page.getByTestId("forbidden-go-home"), who).toBeVisible({ timeout: 90_000 });
      await expect(page.getByTestId("agent-brief-page"), who).toHaveCount(0);
    }
    expect(await noteRows(w.agent.id)).toBe(0);
  });

  test("another agency's owner gets 404 for this agency's agent and cannot read or write a note", async ({ page }) => {
    const w = await workWorld(page);
    await signIn(page, w.foreign.admin.email);
    for (const path of [`${AB}/${w.agent.id}?day=today`, `${AB}/${w.agent.id}?day=yesterday`, `${AB}/${w.agent.id}/notes`]) {
      const res = await page.request.get(path);
      expect(res.status(), `${path}: ${await res.text()}`).toBe(404);
    }
    const save = await page.request.put(`${AB}/${w.agent.id}/notes`, { data: { body: "from another agency" } });
    expect(save.status(), await save.text()).toBe(404);
    expect(await noteRows(w.agent.id)).toBe(0);

    await page.goto(`/agency/daily-brief/agents/${w.agent.id}`);
    await expect(page.getByTestId("agent-brief-not-found")).toContainText("not found", { timeout: 90_000 });
    await expect(page.getByTestId("agent-brief-name")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Back to Daily Brief" })).toBeVisible();
  });

  test("a Super Admin with no agency is told to open one, and gets no figures", async ({ page }) => {
    const w = await workWorld(page);
    const admin = await seedPlatformAdmin();
    await expectLoginOk(page.request, admin.email, TEST_PASSWORD);
    const res = await page.request.get(`${AB}/${w.agent.id}?day=today`);
    expect(res.status(), await res.text()).toBe(403);
    await page.goto(`/agency/daily-brief/agents/${w.agent.id}`);
    await expect(page.getByTestId("agent-brief-forbidden")).toContainText("needs an agency", { timeout: 90_000 });
    await expect(page.getByTestId("agent-brief-name")).toHaveCount(0);
  });
});
