import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The database is reached through a transaction-mode connection pooler: a SESSION advisory lock can be unlocked on another
// backend and stay held for ever. Only transaction-level locks (pg_advisory_xact_lock / pg_try_advisory_xact_lock, inside
// withDbTransaction) are allowed in this module.
describe("no session-level advisory lock in the isell-import module", () => {
  const files = readdirSync(__dirname).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

  it("has source files to check", () => {
    expect(files.length).toBeGreaterThan(8);
  });

  it.each(files)("%s uses no session lock helper or SQL function", (file) => {
    const code = readFileSync(join(__dirname, file), "utf8");
    for (const banned of [/pg_try_advisory_lock\b/, /pg_advisory_lock\b/, /pg_advisory_unlock/, /pg_advisory_lock_shared/, /runWithAdvisoryLock/]) {
      expect(code, `${file} contains ${banned}`).not.toMatch(banned);
    }
  });

  it("the locks it does use are transaction-level", () => {
    const repo = readFileSync(join(__dirname, "isell-import.repository.ts"), "utf8");
    expect(repo).toMatch(/pg_advisory_xact_lock/);
    const retention = readFileSync(join(__dirname, "isell-import.retention.ts"), "utf8");
    expect(retention).toMatch(/withTransactionLock/);
  });
});
