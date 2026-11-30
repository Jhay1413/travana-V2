import { defineConfig, devices } from "@playwright/test";

/**
 * Standalone config for the bookmarklet capture spec only. That spec loads static HTML with
 * page.setContent: it needs no app server, no database and no global setup, so this config has
 * none of them. Run with: npm run test:e2e:bookmarklet
 */
export default defineConfig({
  testDir: "./e2e/deals",
  testMatch: "capture-bookmarklet.spec.ts",
  outputDir: "./test-results/bookmarklet",
  fullyParallel: true,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { timezoneId: "Europe/London" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } }],
});
