import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db, withTransactionLock } from "./database";

// DB-backed: the transaction-level advisory lock used by the iSell jobs (safe behind a transaction-mode connection pooler).
const KEY = 7_319_999;

const heldByAnyone = async (): Promise<boolean> => {
  const res = await db.execute(sql`select count(*)::int as n from pg_locks where locktype = 'advisory' and objid = ${KEY}`);
  return (res as unknown as { rows: Array<{ n: number }> }).rows[0].n > 0;
};

describe("withTransactionLock", () => {
  it("runs the work and releases the lock when the transaction ends (nothing left to leak)", async () => {
    const out = await withTransactionLock(KEY, async () => "done");
    expect(out).toEqual({ acquired: true, result: "done" });
    expect(await heldByAnyone()).toBe(false);
  });

  it("a second run while the first holds it is refused; afterwards it is free again", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const first = withTransactionLock(KEY, async () => {
      await gate;
      return 1;
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(await withTransactionLock(KEY, async () => 2)).toEqual({ acquired: false });
    release();
    expect(await first).toEqual({ acquired: true, result: 1 });
    expect(await withTransactionLock(KEY, async () => 3)).toEqual({ acquired: true, result: 3 });
  });

  it("a throw rolls the work back and still frees the lock", async () => {
    await expect(withTransactionLock(KEY, async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(await heldByAnyone()).toBe(false);
  });
});
