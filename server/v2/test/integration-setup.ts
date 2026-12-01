import { afterAll } from "vitest";
import { pool } from "../config/database";

// Every test file gets its own copy of the database module, and so its own pool. Close it when the file is
// done, or the suite runs past Postgres's 100-connection limit and later files fail with "too many clients".
afterAll(async () => {
  await pool.end();
});
