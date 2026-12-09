import { test, type Browser, type Page } from "@playwright/test";
import { BASE_URL } from "./env";
import { randomIp } from "./seed";

/**
 * Seeds an expensive world ONCE for a describe block whose tests only READ it, instead of once per test.
 *
 *   test.describe("the month grid", () => {
 *     const shared = sharedWorld(seedTargetsWorld, async (page, t) => { await signIn(page, t.w.admin.email); });
 *     test("...", async ({ page }) => { const t = await shared.use(page); ... });
 *   });
 *
 * Rules for a describe that uses this:
 *  - no test in it may change data the others read (saves, updates, deletes, inserts into the seeded agency). A test
 *    that writes keeps its own world (call the seed function itself) in a describe of its own.
 *  - refused writes (a 403/404 that must leave nothing behind) are fine: they change nothing.
 *  - serial mode is deliberately NOT used. Tests in a file already run in order in one worker. After a failure Playwright
 *    starts a fresh worker and runs this block's beforeAll again, so the remaining tests get a freshly seeded world
 *    instead of being skipped.
 * `seed` gets a page whose request context signs in and creates data, exactly as in a per-test seed (it carries its own
 * random X-Forwarded-For, so the rate limit sees a different caller than other tests).
 * `enter` runs per test on that test's own page, to leave it in the state the per-test seed used to leave (usually signed in
 * as the admin).
 */
export function sharedWorld<T>(seed: (page: Page) => Promise<T>, enter: (page: Page, world: T) => Promise<void>, seedTimeoutMs = 180_000) {
  let world: T | undefined;
  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    test.setTimeout(seedTimeoutMs);
    const context = await browser.newContext({ baseURL: BASE_URL, timezoneId: "Europe/London", extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
    try {
      world = await seed(await context.newPage());
    } finally {
      await context.close();
    }
  });
  test.afterAll(() => {
    world = undefined;
  });
  return {
    async use(page: Page): Promise<T> {
      if (world === undefined) throw new Error("sharedWorld: the world was not seeded (did beforeAll fail?)");
      await enter(page, world);
      return world;
    },
  };
}
