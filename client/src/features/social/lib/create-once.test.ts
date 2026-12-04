import { describe, expect, it, vi } from "vitest";
import { createOnce } from "./create-once";

describe("createOnce", () => {
  it("two concurrent calls make one create and share its result", async () => {
    const once = createOnce<string>();
    let resolve: (id: string) => void = () => undefined;
    const create = vi.fn(() => new Promise<string>((r) => { resolve = r; }));
    const a = once.run(create);
    const b = once.run(create);
    resolve("g1");
    expect(await Promise.all([a, b])).toEqual(["g1", "g1"]);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("reuses the id after a success", async () => {
    const once = createOnce<string>();
    const create = vi.fn(async () => "g1");
    await once.run(create);
    expect(await once.run(create)).toBe("g1");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("a failure is forgotten: the next call creates again, and both concurrent callers see the failure", async () => {
    const once = createOnce<string>();
    const create = vi.fn().mockRejectedValueOnce(new Error("403")).mockResolvedValueOnce("g2");
    const first = once.run(create);
    const second = once.run(create);
    await expect(first).rejects.toThrow("403");
    await expect(second).rejects.toThrow("403");
    expect(await once.run(create)).toBe("g2");
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("reset forgets a remembered result", async () => {
    const once = createOnce<string>();
    const create = vi.fn().mockResolvedValueOnce("a").mockResolvedValueOnce("b");
    await once.run(create);
    once.reset();
    expect(await once.run(create)).toBe("b");
  });
});
