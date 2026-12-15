/**
 * Helpers for the audit log specs (e2e/activity-log). Setup goes through the app's own endpoints; every assertion about the log
 * reads the real GET /api/v2/activity-log or the real page. Log writes are fire-and-forget, so the specs poll for a row to show up.
 */
import "./test-db-env";
import type { Page } from "@playwright/test";
import type { ActivityLogItem, ActivityLogPage } from "@shared/activity-log/activity-log.contract";
import { dataOf } from "./deals";
import { expect } from "./fixtures";

export const AL_API = "/api/v2/activity-log";

export type ActivityQuery = Record<string, string | number | undefined>;

function queryString(query: ActivityQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** The page of the log the signed-in user gets (the filters of the real endpoint). */
export async function fetchActivity(page: Page, query: ActivityQuery = {}): Promise<ActivityLogPage> {
  return dataOf<ActivityLogPage>(await page.request.get(`${AL_API}${queryString({ pageSize: 100, ...query })}`), 200);
}

/** Waits (the write is fire-and-forget) until a row matching `match` is in the log, and returns it. */
export async function waitForActivity(
  page: Page,
  query: ActivityQuery,
  match: (item: ActivityLogItem) => boolean = () => true,
  message = "the audit log row",
): Promise<ActivityLogItem> {
  let found: ActivityLogItem | undefined;
  await expect
    .poll(async () => {
      found = (await fetchActivity(page, query)).items.find(match);
      return Boolean(found);
    }, { message, timeout: 20_000 })
    .toBe(true);
  return found as ActivityLogItem;
}
