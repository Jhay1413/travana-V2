import { describe, expect, it } from "vitest";
import { createKeyedSerialQueue } from "./keyed-serial-queue";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("createKeyedSerialQueue", () => {
  it("never lets a later job for a key start (or finish) before an earlier one, even if the earlier is slower", async () => {
    const q = createKeyedSerialQueue();
    const log: string[] = [];
    const read = q.run("c1", async () => {
      await delay(30);
      log.push("read");
    });
    const unread = q.run("c1", async () => {
      log.push("unread");
    });
    await Promise.all([read, unread]);
    expect(log).toEqual(["read", "unread"]);
  });

  it("does not make different keys wait for each other", async () => {
    const q = createKeyedSerialQueue();
    const log: string[] = [];
    const slow = q.run("a", async () => {
      await delay(30);
      log.push("a");
    });
    const fast = q.run("b", async () => {
      log.push("b");
    });
    await Promise.all([slow, fast]);
    expect(log).toEqual(["b", "a"]);
  });

  it("runs the next job after one fails, and still reports the failure to its caller", async () => {
    const q = createKeyedSerialQueue();
    const failing = q.run("c1", async () => {
      throw new Error("boom");
    });
    const next = q.run("c1", async () => "ok");
    await expect(failing).rejects.toThrow("boom");
    await expect(next).resolves.toBe("ok");
  });
});
