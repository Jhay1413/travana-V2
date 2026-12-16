import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

vi.mock("./storage", () => ({ authStorage: { getUser: vi.fn() } }));
vi.mock("../../modules/user/user-activity.service", () => ({ userActivityService: { touch: vi.fn() } }));

import { requireDealFinder } from "./require-deal-finder";
import { authStorage } from "./storage";
import { userActivityService } from "../../modules/user/user-activity.service";

function setup(userId: string | null = "df1") {
  const destroy = vi.fn((cb: () => void) => cb());
  const res = { status: vi.fn(), json: vi.fn(), clearCookie: vi.fn() };
  res.status.mockReturnValue(res);
  const req = {
    user: userId ? { authType: "password", userId } : undefined,
    logout: (cb: () => void) => cb(),
    session: { destroy },
  } as unknown as Request;
  return { req, res, resTyped: res as unknown as Response, next: vi.fn(), destroy };
}

beforeEach(() => vi.clearAllMocks());

describe("requireDealFinder", () => {
  it("lets an active deal finder through and records activity", async () => {
    vi.mocked(authStorage.getUser).mockResolvedValue({ id: "df1", role: "deal_finder", banned: false } as never);
    const { req, resTyped, next } = setup();
    await requireDealFinder(req, resTyped, next);
    expect(next).toHaveBeenCalledOnce();
    expect(userActivityService.touch).toHaveBeenCalledWith("df1");
  });

  it("401s when there is no session user", async () => {
    const { req, res, resTyped, next } = setup(null);
    await requireDealFinder(req, resTyped, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects a banned deal finder with 401 ACCOUNT_DEACTIVATED and destroys the session", async () => {
    vi.mocked(authStorage.getUser).mockResolvedValue({ id: "df1", role: "deal_finder", banned: true } as never);
    const { req, res, resTyped, next, destroy } = setup();
    await requireDealFinder(req, resTyped, next);
    expect(next).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "ACCOUNT_DEACTIVATED" }));
  });

  it.each(["Agent", "platform_admin"])("403s a %s", async (role) => {
    vi.mocked(authStorage.getUser).mockResolvedValue({ id: "u1", role, banned: false } as never);
    const { req, res, resTyped, next } = setup("u1");
    await requireDealFinder(req, resTyped, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ message: "Deal finder access only" });
    expect(next).not.toHaveBeenCalled();
  });
});
