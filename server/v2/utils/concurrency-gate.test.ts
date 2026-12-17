import { describe, it, expect } from "vitest";
import { createGate } from "./concurrency-gate";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

describe("createGate", () => {
  it("never runs more than the limit at once, and still runs every task, returning each result", async () => {
    const gate = createGate(3);
    let running = 0;
    let peak = 0;
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        gate(async () => {
          running += 1;
          peak = Math.max(peak, running);
          await tick();
          running -= 1;
          return i;
        }),
      ),
    );
    expect(peak).toBe(3);
    expect(results).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("frees the slot when a task fails, and passes the error on", async () => {
    const gate = createGate(1);
    await expect(gate(async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    await expect(gate(async () => "next")).resolves.toBe("next");
  });

  it("starts tasks straight away when under the limit", async () => {
    const gate = createGate(3);
    const started: number[] = [];
    await Promise.all([1, 2, 3].map((n) => gate(async () => { started.push(n); await tick(); })));
    expect(started).toEqual([1, 2, 3]);
  });
});
