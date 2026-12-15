import { describe, it, expect } from "vitest";
import type { Request } from "express";
import { activityRequestContext, currentActivityRequest, requestInfoOf } from "./activity-log.request-context";

const fakeReq = (over: Record<string, unknown> = {}) =>
  ({ ip: "1.2.3.4", headers: { "user-agent": "ua" }, socket: { remoteAddress: "9.9.9.9" }, orgId: "o1", user: { authType: "password", userId: "u1" }, ...over }) as unknown as Request;

describe("activity request context", () => {
  it("reads the IP and browser of a request", () => {
    expect(requestInfoOf(fakeReq())).toEqual({ ipAddress: "1.2.3.4", userAgent: "ua" });
    expect(requestInfoOf(fakeReq({ ip: undefined }))).toMatchObject({ ipAddress: "9.9.9.9" });
  });
  it("is empty outside a request", () => {
    expect(currentActivityRequest()).toBeNull();
  });
  it("inside a request it reads who is acting when asked (after the auth middleware has run)", () => {
    const req = fakeReq({ orgId: "" });
    let seen: ReturnType<typeof currentActivityRequest> = null;
    activityRequestContext(req, {} as never, () => {
      Object.assign(req, { orgId: "o2", impersonating: true });
      seen = currentActivityRequest();
    });
    expect(seen).toMatchObject({ userId: "u1", orgId: "o2", impersonating: true, ipAddress: "1.2.3.4" });
  });
});

describe("activity request context - Super Admin marker", () => {
  const read = (over: Record<string, unknown>) => {
    let seen: ReturnType<typeof currentActivityRequest> = null;
    activityRequestContext(fakeReq(over), {} as never, () => { seen = currentActivityRequest(); });
    return seen as unknown as NonNullable<ReturnType<typeof currentActivityRequest>>;
  };
  it("a Super Admin outside any agency is marked, even though they are not impersonating", () => {
    expect(read({ orgRole: "platform_admin", orgId: "" })).toMatchObject({ impersonating: false, platformAdmin: true, superAdminActing: true });
  });
  it("an impersonating Super Admin (org_admin in scope) is marked too", () => {
    expect(read({ orgRole: "org_admin", impersonating: true })).toMatchObject({ impersonating: true, platformAdmin: false, superAdminActing: true });
  });
  it("an agency user is not marked", () => {
    expect(read({ orgRole: "org_admin" })).toMatchObject({ platformAdmin: false, superAdminActing: false });
  });
});
