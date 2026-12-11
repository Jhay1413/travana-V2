import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

const svc = vi.hoisted(() => ({ list: vi.fn(), update: vi.fn(), setSwitch: vi.fn(), setQuietHours: vi.fn(), upcoming: vi.fn(), testSend: vi.fn() }));
vi.mock("./auto-messages.service", () => ({ autoMessagesService: svc }));
vi.mock("../../utils/scope", () => ({ getScope: (req: { scope?: { orgId: string } }) => req.scope ?? { orgId: "" } }));
vi.mock("../../utils/get-user-id", () => ({ getUserId: () => "u1" }));

import { autoMessagesController as c } from "./auto-messages.controller";

function call(handler: (req: Request, res: Response, next: (e?: unknown) => void) => unknown, req: object) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  return new Promise<{ res: typeof res; err?: unknown }>((resolve) => {
    const done = (err?: unknown) => resolve({ res, err });
    Promise.resolve(handler(req as Request, res as unknown as Response, done)).then(() => done());
  });
}

beforeEach(() => vi.resetAllMocks());

describe("auto-messages controller", () => {
  it("uses the org from scope, never from the request", async () => {
    svc.list.mockResolvedValue({ items: [] });
    const { res } = await call(c.list, { scope: { orgId: "o1" }, query: { orgId: "evil" }, body: { orgId: "evil" } });
    expect(svc.list).toHaveBeenCalledWith("o1");
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("fails with no organisation in scope", async () => {
    const { err } = await call(c.list, { scope: { orgId: "" } });
    expect(err).toMatchObject({ statusCode: 400 });
    expect(svc.list).not.toHaveBeenCalled();
  });

  it("passes the key, body and caller to update and switch", async () => {
    svc.update.mockResolvedValue({});
    svc.setSwitch.mockResolvedValue({});
    await call(c.update, { scope: { orgId: "o1" }, params: { key: "birthday" }, body: { days: 2 } });
    expect(svc.update).toHaveBeenCalledWith("o1", "birthday", { days: 2 }, "u1");
    await call(c.setSwitch, { scope: { orgId: "o1" }, params: { key: "birthday" }, body: { on: true } });
    expect(svc.setSwitch).toHaveBeenCalledWith("o1", "birthday", true, "u1");
  });

  it("the test send takes no recipient from the request: only org, caller and key", async () => {
    svc.testSend.mockResolvedValue({ status: "sent" });
    await call(c.test, { scope: { orgId: "o1" }, params: { key: "birthday" }, body: { phone: "07700900999", to: "x" } });
    expect(svc.testSend).toHaveBeenCalledWith("o1", "u1", "birthday");
  });

  it("quiet hours and upcoming", async () => {
    svc.setQuietHours.mockResolvedValue({ on: true });
    svc.upcoming.mockResolvedValue({ kind: "event" });
    await call(c.setQuietHours, { scope: { orgId: "o1" }, body: { on: true } });
    expect(svc.setQuietHours).toHaveBeenCalledWith("o1", true, "u1");
    await call(c.upcoming, { scope: { orgId: "o1" }, params: { key: "birthday" } });
    expect(svc.upcoming).toHaveBeenCalledWith("o1", "birthday");
  });
});
