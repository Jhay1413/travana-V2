import { defineConfig, devices } from "@playwright/test";
import { BASE_URL } from "./e2e/helpers/env";
import { BROWSER_ARGS } from "./e2e/helpers/browser-guard";
import { SERIAL_GLOBS, parallelWorkers } from "./e2e/helpers/lanes";

const isCI = Boolean(process.env.CI);

const WITH_VALUE = new Set(["--project", "-j", "--workers", "--grep", "-g", "--grep-invert", "--reporter", "--config", "-c", "--retries", "--timeout", "--repeat-each", "--shard", "--output", "--max-failures", "--tsconfig"]);
const cli = process.argv.slice(3);
/** A path filter on the command line (a folder, a file, file:line). Write options as --option=value. */
// Worker processes load this config again with a different argv, so the answer is computed once in the main process and handed on through the environment.
const PATH_FILTERED = process.env.E2E_PATH_FILTERED !== undefined ? process.env.E2E_PATH_FILTERED === "1" : cli.some((a, i) => !a.startsWith("-") && !WITH_VALUE.has(cli[i - 1] ?? ""));
process.env.E2E_PATH_FILTERED = PATH_FILTERED ? "1" : "0";
/** The smoke run (npm run test:e2e:smoke): both lanes apply the tag themselves, see the projects below. */
const SMOKE = process.env.E2E_SMOKE !== undefined ? process.env.E2E_SMOKE === "1" : cli.some((a) => a.includes("@smoke"));
process.env.E2E_SMOKE = SMOKE ? "1" : "0";

/**
 * End-to-end tests. They run against a real app server (started by
 * e2e/global-setup.ts through e2e/helpers/start-server.ts, with an explicit, credential-free environment) and the
 * disposable Postgres from docker-compose.test.yml (npm run db:test:up).
 * Never use `networkidle` in a test: the SSE stream at /api/v2/realtime stays open.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  outputDir: "./test-results",

  // Upper bound for the whole run (E2E_WORKERS, default 4). The "serial" project below caps itself at one worker.
  fullyParallel: false,
  workers: PATH_FILTERED ? 1 : parallelWorkers(),
  retries: isCI ? 1 : 0,
  forbidOnly: isCI,
  timeout: 60_000,
  expect: { timeout: 10_000 },

  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],

  use: {
    baseURL: BASE_URL,
    // Date text on screen ("14 Jun 2027", "Returns: ...") must not depend on the machine's zone.
    timezoneId: "Europe/London",
    trace: "on-first-retry",
    video: "off",
    screenshot: "only-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },

  // Tall enough that the floating AI-assistant button does not sit on top of table row menus.
  // The browser also refuses to resolve any host but localhost (second layer behind the route guard in fixtures.ts).
  //
  // Two lanes (the list of serial specs and the rules for adding one are in e2e/helpers/lanes.ts):
  //  - "parallel": every spec that seeds its own agency. Files run side by side (E2E_WORKERS, default 4); the tests
  //    inside one file stay in order.
  //  - "serial": specs that share the fake providers, the outbound log or global tables. One worker. It is the TEARDOWN
  //    of "parallel", so it starts only after every parallel test has finished (nothing else touches the shared state
  //    meanwhile) and it still runs when a parallel test failed.
  // Playwright does not apply path filters to a teardown project and ignores --grep for it, so:
  //  - a run narrowed by a path (npm run test:e2e:dir -- e2e/pipeline) uses ONE project and ONE worker: the old behaviour,
  //    safe for anything, and such runs are small;
  //  - the smoke run (--grep=@smoke) puts the tag on both lanes' own "grep", which Playwright does respect.
  // The two-host specs (e2e/hosts) run only under playwright.hosts.config.ts (npm run test:e2e:hosts): they need the portal host name.
  projects: PATH_FILTERED
    ? [{ name: "all", testIgnore: "**/hosts/**", workers: 1, use: browserUse() }]
    : [
        {
          name: "parallel",
          testIgnore: ["**/hosts/**", ...SERIAL_GLOBS],
          teardown: "serial",
          ...(SMOKE ? { grep: /@smoke/ } : {}),
          use: browserUse(),
        },
        {
          name: "serial",
          testMatch: SERIAL_GLOBS,
          testIgnore: "**/hosts/**",
          workers: 1,
          ...(SMOKE ? { grep: /@smoke/ } : {}),
          use: browserUse(),
        },
      ],
});

function browserUse() {
  return { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 }, launchOptions: { args: BROWSER_ARGS } };
}
