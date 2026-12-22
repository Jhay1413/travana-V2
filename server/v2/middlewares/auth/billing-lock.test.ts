import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../modules/billing/billing-lock.service", () => ({ billingLockService: { getLock: vi.fn() } }));

import { appPathOf, enforceBillingLock, isOwnerAllowedWhileLocked } from "./billing-lock";
import { billingLockService } from "../../modules/billing/billing-lock.service";

const LOCK = { status: "unpaid", pausedUntil: null } as const;

function mockRes() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}

function req(over: Record<string, unknown> = {}) {
  return { orgId: "o1", orgRole: "agent", orgRoles: ["agent"], method: "GET", originalUrl: "/api/v2/clients", ...over } as never;
}

beforeEach(() => vi.resetAllMocks());

describe("appPathOf", () => {
  it("drops the query string and the /api or /api/v2 prefix", () => {
    expect(appPathOf("/api/v2/billing/overview?x=1")).toBe("/billing/overview");
    expect(appPathOf("/api/billing/overview")).toBe("/billing/overview");
    expect(appPathOf("/api/v2/billing/")).toBe("/billing");
    expect(appPathOf("/api/v2")).toBe("");
  });

  it("does not treat /apiary as the api prefix", () => {
    expect(appPathOf("/apiary/x")).toBe("/apiary/x");
  });
});

describe("isOwnerAllowedWhileLocked", () => {
  it("allows everything under /billing for any method", () => {
    expect(isOwnerAllowedWhileLocked("GET", "/billing")).toBe(true);
    expect(isOwnerAllowedWhileLocked("POST", "/billing/checkout")).toBe(true);
    expect(isOwnerAllowedWhileLocked("POST", "/billing/plan")).toBe(true);
  });

  it("allows only the two boot reads, and only as GET", () => {
    expect(isOwnerAllowedWhileLocked("GET", "/organizations/me")).toBe(true);
    expect(isOwnerAllowedWhileLocked("GET", "/onboarding/state")).toBe(true);
    expect(isOwnerAllowedWhileLocked("PATCH", "/organizations/me")).toBe(false);
    expect(isOwnerAllowedWhileLocked("GET", "/organizations/me/members")).toBe(false);
  });

  it("refuses everything else, including look-alike prefixes", () => {
    expect(isOwnerAllowedWhileLocked("GET", "/clients")).toBe(false);
    expect(isOwnerAllowedWhileLocked("GET", "/billingx")).toBe(false);
    expect(isOwnerAllowedWhileLocked("GET", "/platform-admin/billing")).toBe(false);
  });
});

describe("enforceBillingLock", () => {
  it("lets everyone through when the agency is not locked", async () => {
    vi.mocked(billingLockService.getLock).mockResolvedValue(null);
    const res = mockRes();
    expect(await enforceBillingLock(req(), res as never)).toBe(true);
    expect(res.status).not.toHaveBeenCalled();
  });

  it("refuses a non-owner with 403 BILLING_LOCKED and the status, whatever the path", async () => {
    vi.mocked(billingLockService.getLock).mockResolvedValue(LOCK);
    const res = mockRes();
    expect(await enforceBillingLock(req(), res as never)).toBe(false);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      message: expect.stringContaining("Contact your agency owner"),
      code: "BILLING_LOCKED",
      billing: { status: "unpaid", pausedUntil: null, owner: false },
    });
  });

  it("refuses a non-owner even on /billing paths", async () => {
    vi.mocked(billingLockService.getLock).mockResolvedValue(LOCK);
    const res = mockRes();
    expect(await enforceBillingLock(req({ originalUrl: "/api/v2/billing/overview" }), res as never)).toBe(false);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("lets an owner reach /billing (any method) and the boot reads", async () => {
    vi.mocked(billingLockService.getLock).mockResolvedValue(LOCK);
    const owner = { orgRole: "org_admin", orgRoles: ["org_admin"] };
    for (const [method, url] of [
      ["GET", "/api/v2/billing/overview"],
      ["POST", "/api/v2/billing/checkout"],
      ["GET", "/api/v2/organizations/me"],
      ["GET", "/api/v2/onboarding/state"],
    ] as const) {
      const res = mockRes();
      expect(await enforceBillingLock(req({ ...owner, method, originalUrl: url }), res as never)).toBe(true);
      expect(res.status).not.toHaveBeenCalled();
    }
  });

  it("refuses an owner everywhere else, telling them they can open Billing", async () => {
    vi.mocked(billingLockService.getLock).mockResolvedValue({ status: "paused", pausedUntil: "2027-01-05T00:00:00.000Z" });
    const res = mockRes();
    const owner = req({ orgRole: "org_admin", orgRoles: ["org_admin"], originalUrl: "/api/v2/clients?search=a" });
    expect(await enforceBillingLock(owner, res as never)).toBe(false);
    expect(res.json).toHaveBeenCalledWith({
      message: expect.stringContaining("Open Billing"),
      code: "BILLING_LOCKED",
      billing: { status: "paused", pausedUntil: "2027-01-05T00:00:00.000Z", owner: true },
    });
  });

  it("counts an org_admin who also holds another role as the owner", async () => {
    vi.mocked(billingLockService.getLock).mockResolvedValue(LOCK);
    const res = mockRes();
    const both = req({ orgRole: "branch_manager", orgRoles: ["branch_manager", "org_admin"], originalUrl: "/api/v2/billing/plans" });
    expect(await enforceBillingLock(both, res as never)).toBe(true);
  });

  it("does nothing without an agency on the request", async () => {
    const res = mockRes();
    expect(await enforceBillingLock(req({ orgId: undefined }), res as never)).toBe(true);
    expect(billingLockService.getLock).not.toHaveBeenCalled();
  });

  it("fails open (and logs) when the lookup breaks", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(billingLockService.getLock).mockRejectedValue(new Error("db down"));
    const res = mockRes();
    expect(await enforceBillingLock(req(), res as never)).toBe(true);
    expect(res.status).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
