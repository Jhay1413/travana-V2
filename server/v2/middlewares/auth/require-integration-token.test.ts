import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../utils/error-handler";

const mocks = vi.hoisted(() => ({ authenticate: vi.fn(), getLock: vi.fn() }));
vi.mock("../../modules/billing/billing-lock.service", () => ({ billingLockService: { getLock: mocks.getLock } }));
vi.mock("../../modules/integration-token/integration-token.service", async () => {
  const actual = await vi.importActual<typeof import("../../modules/integration-token/integration-token.service")>("../../modules/integration-token/integration-token.service");
  return { ...actual, integrationTokenService: { authenticate: mocks.authenticate } };
});

import { requireIntegrationToken } from "./require-integration-token";

function run(authorization?: string) {
  const req = { header: (name: string) => (name.toLowerCase() === "authorization" ? authorization : undefined) } as unknown as Request;
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), setHeader: vi.fn() };
  const next = vi.fn() as unknown as NextFunction;
  return requireIntegrationToken("isell_check")(req, res as unknown as Response, next).then(() => ({ req, res, next }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getLock.mockResolvedValue(null);
});

describe("requireIntegrationToken", () => {
  it("no Authorization header is a 401 with the generic body and a Bearer challenge", async () => {
    mocks.authenticate.mockRejectedValue(new AppError("Unauthorized", 401));
    const { res, next } = await run(undefined);
    expect(mocks.authenticate).toHaveBeenCalledWith(null, "isell_check");
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ success: false, message: "Unauthorized" });
    expect(res.setHeader).toHaveBeenCalledWith("WWW-Authenticate", "Bearer");
    expect(next).not.toHaveBeenCalled();
  });

  it("a malformed header (not Bearer) is the same 401", async () => {
    mocks.authenticate.mockRejectedValue(new AppError("Unauthorized", 401));
    const { res } = await run("Token abc");
    expect(mocks.authenticate).toHaveBeenCalledWith(null, "isell_check");
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it("an unknown token is the same 401 (the reply never says why)", async () => {
    mocks.authenticate.mockRejectedValue(new AppError("Unauthorized", 401));
    const { res } = await run("Bearer trv_ab12cd34_" + "0".repeat(64));
    expect(res.json).toHaveBeenCalledWith({ success: false, message: "Unauthorized" });
  });

  it("a suspended agency is handed to the error middleware as a 403", async () => {
    const err = new AppError("Your agency account has been suspended. Contact Travana support.", 403, true, "ORG_SUSPENDED");
    mocks.authenticate.mockRejectedValue(err);
    const { res, next } = await run("Bearer trv_ab12cd34_" + "0".repeat(64));
    expect(res.status).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(err);
  });

  it("a billing-locked agency's valid token is a 403 BILLING_LOCKED and the request stops", async () => {
    mocks.authenticate.mockResolvedValue({ id: "t1", orgId: "org-1" });
    mocks.getLock.mockResolvedValue({ status: "unpaid", pausedUntil: null });
    const { res, next } = await run("Bearer trv_ab12cd34_" + "0".repeat(64));
    expect(mocks.getLock).toHaveBeenCalledWith("org-1");
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false, code: "BILLING_LOCKED" }));
    expect(next).not.toHaveBeenCalled();
  });

  it("a bad token never reaches the lock lookup", async () => {
    mocks.authenticate.mockRejectedValue(new AppError("Unauthorized", 401));
    await run("Bearer nope");
    expect(mocks.getLock).not.toHaveBeenCalled();
  });

  it("a good token sets req.integrationToken and continues", async () => {
    mocks.authenticate.mockResolvedValue({ id: "t1", orgId: "org-1" });
    const { req, next, res } = await run("Bearer trv_ab12cd34_" + "0".repeat(64));
    expect(req.integrationToken).toEqual({ id: "t1", orgId: "org-1" });
    expect(next).toHaveBeenCalledWith();
    expect(res.status).not.toHaveBeenCalled();
  });
});
