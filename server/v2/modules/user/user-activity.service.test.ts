import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("./user.repository", () => ({ userRepository: { touchLastActive: vi.fn() } }));

import { userActivityService, LAST_ACTIVE_WINDOW_MS } from "./user-activity.service";
import { userRepository } from "./user.repository";

const T0 = new Date("2026-12-08T10:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(userRepository.touchLastActive).mockResolvedValue(undefined);
  userActivityService.resetThrottle();
});

afterEach(() => vi.restoreAllMocks());

describe("userActivityService.touch", () => {
  it("writes on the first call", () => {
    userActivityService.touch("u1", T0);
    expect(userRepository.touchLastActive).toHaveBeenCalledWith("u1", T0);
  });

  it("does not write again within the window", () => {
    userActivityService.touch("u1", T0);
    userActivityService.touch("u1", at(LAST_ACTIVE_WINDOW_MS - 1));
    expect(userRepository.touchLastActive).toHaveBeenCalledTimes(1);
  });

  it("writes again once the window has passed", () => {
    userActivityService.touch("u1", T0);
    userActivityService.touch("u1", at(LAST_ACTIVE_WINDOW_MS));
    expect(userRepository.touchLastActive).toHaveBeenCalledTimes(2);
  });

  it("throttles per user", () => {
    userActivityService.touch("u1", T0);
    userActivityService.touch("u2", at(5));
    expect(userRepository.touchLastActive).toHaveBeenCalledTimes(2);
  });

  it("skips a missing user id (unauthenticated / public / portal)", () => {
    userActivityService.touch(null, T0);
    userActivityService.touch(undefined, T0);
    userActivityService.touch("", T0);
    expect(userRepository.touchLastActive).not.toHaveBeenCalled();
  });

  it("swallows an async write failure (never throws, only logs)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(userRepository.touchLastActive).mockRejectedValue(new Error("db down"));
    expect(() => userActivityService.touch("u1", T0)).not.toThrow();
    await new Promise((resolve) => setImmediate(resolve));
    expect(log).toHaveBeenCalled();
  });

  it("swallows a synchronous failure", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(userRepository.touchLastActive).mockImplementation(() => {
      throw new Error("boom");
    });
    expect(() => userActivityService.touch("u1", T0)).not.toThrow();
    expect(log).toHaveBeenCalled();
  });

  it("returns before the write completes (fire-and-forget)", () => {
    let resolveWrite: () => void = () => undefined;
    vi.mocked(userRepository.touchLastActive).mockReturnValue(new Promise<void>((r) => { resolveWrite = r; }));
    expect(userActivityService.touch("u1", T0)).toBeUndefined();
    resolveWrite();
  });
});
