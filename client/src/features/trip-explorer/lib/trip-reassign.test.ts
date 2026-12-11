import { describe, expect, it, vi } from "vitest";
import type { TripBulkReassignInput, TripBulkReassignResult } from "@shared/trip-explorer/trip-explorer.contract";
import { chunkIds, reassignInChunks } from "./trip-reassign";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);

describe("chunkIds", () => {
  it("splits in order into pieces of at most the size", () => {
    expect(chunkIds([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunkIds([], 2)).toEqual([]);
  });
});

describe("reassignInChunks", () => {
  const ok = (chunk: TripBulkReassignInput): Promise<TripBulkReassignResult> => Promise.resolve({ moved: chunk.transactionIds.length, failed: [] });

  it("sends 250 deals as 100 + 100 + 50, one after another, and sums the results", async () => {
    const order: number[] = [];
    const send = vi.fn(async (chunk: TripBulkReassignInput) => {
      order.push(chunk.transactionIds.length);
      return { moved: chunk.transactionIds.length - 1, failed: [{ transactionId: chunk.transactionIds[0] as string, reason: "gone" }] };
    });
    const res = await reassignInChunks({ transactionIds: ids(250), agentId: "a1" }, send, 100);
    expect(order).toEqual([100, 100, 50]);
    expect(res.moved).toBe(247);
    expect(res.failed.map((f) => f.transactionId)).toEqual(["t0", "t100", "t200"]);
    expect(send.mock.calls.every(([c]) => c.agentId === "a1")).toBe(true);
  });

  it("uses the contract's limit by default and sends a duplicate id once", async () => {
    const send = vi.fn(ok);
    const res = await reassignInChunks({ transactionIds: [...ids(101), "t0"], agentId: "a1" }, send);
    expect(send).toHaveBeenCalledTimes(2);
    expect(res.moved).toBe(101);
  });

  it("throws when the first chunk fails (nothing moved)", async () => {
    const send = vi.fn().mockRejectedValue(new Error("boom"));
    await expect(reassignInChunks({ transactionIds: ids(3), agentId: "a1" }, send, 2)).rejects.toThrow("boom");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps what moved when a later chunk fails, and lists the rest as not moved", async () => {
    const send = vi.fn().mockResolvedValueOnce({ moved: 2, failed: [] }).mockRejectedValueOnce({ response: { data: { message: "Server busy" } } });
    const res = await reassignInChunks({ transactionIds: ids(5), agentId: "a1" }, send, 2);
    expect(res.moved).toBe(2);
    expect(res.failed).toEqual([
      { transactionId: "t2", reason: "Server busy" }, { transactionId: "t3", reason: "Server busy" }, { transactionId: "t4", reason: "Server busy" },
    ]);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
