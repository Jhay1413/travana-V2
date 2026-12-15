import "../helpers/test-db-env";
import { signIn } from "../helpers/deals";
import { expect, test } from "../helpers/fixtures";
import { fetchActivity } from "../helpers/activity-log";
import { queryRows, seedAgency } from "../helpers/seed";
import { runActivityLogPurge } from "../../server/v2/modules/activity-log/activity-log.retention";
import { ACTIVITY_LOG_RETENTION_DAYS } from "../../shared/activity-log/activity-log.contract";

/** The daily job keeps one week of the log: an 8-day-old row goes, a 6-day-old one stays. */
test.describe("audit log: retention", () => {
  test("the purge deletes an 8-day-old row and keeps newer ones", async ({ page }) => {
    expect(ACTIVITY_LOG_RETENTION_DAYS).toBe(7);
    const agency = await seedAgency();
    const insert = (summary: string, days: number) =>
      queryRows(`insert into activity_log (org_id, actor_name, action, summary, created_at) values ($1, 'Seeder', 'client.update', $2, now() - ($3 || ' days')::interval)`, [agency.orgId, summary, String(days)]);
    await insert("too old: 8 days", 8);
    await insert("old enough to go: 30 days", 30);
    await insert("still kept: 6 days", 6);
    await insert("still kept: today", 0);

    const summary = await runActivityLogPurge();
    expect(summary.lockAcquired).toBe(true);
    expect(summary.deleted).toBeGreaterThanOrEqual(2);

    const left = await queryRows<{ summary: string }>(`select summary from activity_log where org_id = $1 order by summary`, [agency.orgId]);
    expect(left.map((r) => r.summary)).toEqual(["still kept: 6 days", "still kept: today"]);

    // And the owner's page of the API agrees.
    await signIn(page, agency.adminEmail);
    const seen = (await fetchActivity(page, { q: "kept" })).items.map((i) => i.summary).sort();
    expect(seen).toEqual(["still kept: 6 days", "still kept: today"]);
  });
});
