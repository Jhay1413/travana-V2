import { describe, it, expect, vi } from "vitest";
import { pollUntil } from "./poll";

const noSleep = vi.fn(async () => undefined);

describe("pollUntil", () => {
  it("returns the first value that is good enough and stops asking", async () => {
    const read = vi.fn().mockResolvedValueOnce("incomplete").mockResolvedValueOnce("incomplete").mockResolvedValueOnce("active").mockResolvedValue("active");
    const result = await pollUntil(read, (s) => s === "active", { attempts: 15, delayMs: 2000, sleep: noSleep });
    expect(result).toBe("active");
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("waits between asks, but not after the last one", async () => {
    noSleep.mockClear();
    const result = await pollUntil(async () => "incomplete", (s) => s === "active", { attempts: 4, delayMs: 2000, sleep: noSleep });
    expect(result).toBeNull();
    expect(noSleep).toHaveBeenCalledTimes(3);
    expect(noSleep).toHaveBeenCalledWith(2000);
  });

  it("15 asks two seconds apart is about thirty seconds", async () => {
    let waited = 0;
    await pollUntil(async () => 0, () => false, { attempts: 15, delayMs: 2000, sleep: async (ms) => { waited += ms; } });
    expect(waited).toBe(28_000);
  });

  it("a failed read is treated as not yet", async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce("active");
    expect(await pollUntil(read, (s) => s === "active", { attempts: 3, delayMs: 1, sleep: noSleep })).toBe("active");
  });
});
