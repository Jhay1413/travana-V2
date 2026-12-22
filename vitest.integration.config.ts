import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Disposable Postgres from docker-compose.test.yml. Override with TEST_DATABASE_URL.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:55432/travana_test";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["server/**/*.integration.test.ts"],
    // Pushes shared/schema.ts into the test DB once before any test runs.
    globalSetup: ["./server/v2/test/integration-global-setup.ts"],
    // Closes each file's database pool when the file finishes.
    setupFiles: ["./server/v2/test/integration-setup.ts"],
    // config/database.ts reads DATABASE_URL at import — set it for the workers.
    // A throwaway key for code that seals data (iSell logins, import review data); never a real secret.
    env: { DATABASE_URL: TEST_DATABASE_URL, EMAIL_ENCRYPTION_KEY: "integration-test-key-not-a-real-secret" },
    // One DB, shared across files: run serially so TRUNCATE in one file can't
    // race another file's rows.
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
  resolve: {
    alias: {
      "@shared": fileURLToPath(new URL("./shared", import.meta.url)),
      "@": fileURLToPath(new URL("./client/src", import.meta.url)),
    },
  },
});
