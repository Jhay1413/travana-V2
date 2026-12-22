import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { AsyncLocalStorage } from "node:async_hooks";

// Single shared pool for the whole server (the legacy server/config/database.ts
// re-exports this one), so v1 and v2 code never open two competing pools.
//
// Why these numbers: the database is a remote Neon pooler endpoint whose DNS
// name round-robins across several load-balancer IPs. From some networks only
// a subset of those IPs is reachable, so a NEW connection either succeeds in
// ~1.5-3s or hangs until the OS gives up (~21s on Windows) and pg reports
// "Connection terminated due to connection timeout" / "timeout exceeded when
// trying to connect". A short idle timeout made every page load after a brief
// pause reopen a dozen connections at once, each with that gamble. So: keep
// connections alive for a long time so they are reused, cap the pool, fail a
// stalled connect at 10s (a connect that has not completed by then never
// will), and warm the pool at startup with retries (see warmPool) so traffic
// runs on connections that already landed on a reachable IP.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 15,
  idleTimeoutMillis: 10 * 60 * 1000,
  connectionTimeoutMillis: 10000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
});

// An idle client can be dropped by the server/network; without a handler pg
// re-throws this as an uncaught error and takes the process down.
pool.on("error", (err) => {
  console.warn("[db] idle client error:", err.message);
});

/**
 * Opens `target` connections one at a time, retrying stalled attempts, and
 * keeps them in the pool so traffic starts against warm connections that are
 * known to work. Sequential on purpose so a bad attempt only costs one
 * connect timeout. Never throws — the pool still works if warm-up gives up,
 * it just warms lazily under traffic.
 */
export async function warmPool(target = pool.options.max ?? 15, maxAttempts = 60): Promise<void> {
  const held: Array<{ release: () => void }> = [];
  const started = Date.now();
  let attempts = 0;
  let failures = 0;
  while (held.length < target && attempts < maxAttempts) {
    attempts++;
    try {
      const client = await pool.connect();
      await client.query("select 1");
      held.push(client);
    } catch (err) {
      failures++;
      if (failures === 1) console.warn("[db] warm-up connect failed, retrying:", (err as Error).message);
    }
  }
  for (const client of held) client.release();
  console.log(
    `[db] pool warmed with ${held.length}/${target} connections in ${Date.now() - started}ms` +
      (failures ? ` (${failures} stalled connects retried)` : ""),
  );
}

const rootDb = drizzle(pool);

// While withDbTransaction() runs, every `db.xxx` call made inside it (in any repository) goes through that
// transaction's connection, so a multi-repository write can be one atomic unit without threading a handle.
interface TxContext {
  tx: typeof rootDb;
  /** Work queued by afterCommit(): runs once the transaction has committed, and is dropped when it rolls back. */
  afterCommit: Array<() => void>;
}
const txStore = new AsyncLocalStorage<TxContext>();

export const db: typeof rootDb = new Proxy(rootDb, {
  get(_target, prop) {
    const target = txStore.getStore()?.tx ?? rootDb;
    const value = Reflect.get(target, prop, target);
    return typeof value === "function" ? value.bind(target) : value;
  },
});

/** Runs `fn` in ONE database transaction; a throw anywhere rolls everything back. Nested calls join the outer one. */
export async function withDbTransaction<T>(fn: () => Promise<T>): Promise<T> {
  if (txStore.getStore()) return fn();
  const hooks: Array<() => void> = [];
  const result = await rootDb.transaction((tx) => txStore.run({ tx: tx as unknown as typeof rootDb, afterCommit: hooks }, fn));
  for (const hook of hooks) {
    try {
      hook();
    } catch (err) {
      console.error("[db] after-commit hook failed:", err instanceof Error ? err.message : "error");
    }
  }
  return result;
}

/**
 * Runs `fn` once the surrounding withDbTransaction() has COMMITTED (never when it rolls back). Outside a transaction it runs at
 * once. For fire-and-forget side effects (the activity log) that must not join the transaction or describe work that was undone.
 */
export function afterCommit(fn: () => void): void {
  const ctx = txStore.getStore();
  if (ctx) ctx.afterCommit.push(fn);
  else fn();
}

/**
 * Runs `fn` inside ONE transaction that first takes a TRANSACTION-level advisory lock (pg_try_advisory_xact_lock). The lock ends
 * with the transaction, so it works behind a transaction-mode connection pooler (Neon "-pooler" hosts), where a session lock
 * (pg_try_advisory_lock + pg_advisory_unlock) can leak because the unlock reaches another backend. Everything `fn` writes through
 * `db` is part of the same transaction. { acquired: false } when another run holds the lock.
 */
export async function withTransactionLock<T>(lockKey: number, fn: () => Promise<T>): Promise<{ acquired: true; result: T } | { acquired: false }> {
  return withDbTransaction(async () => {
    const res = await db.execute(sql`select pg_try_advisory_xact_lock(${lockKey}) as locked`);
    const row = (res as unknown as { rows: Array<{ locked: boolean }> }).rows[0];
    if (row?.locked !== true) return { acquired: false as const };
    return { acquired: true as const, result: await fn() };
  });
}

export { pool };
