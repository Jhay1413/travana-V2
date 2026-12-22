import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import type { Scope } from "../../utils/scope";

const service = vi.hoisted(() => ({ list: vi.fn(), remember: vi.fn(), remove: vi.fn() }));
vi.mock("./isell-operator-alias.service", () => ({ isellOperatorAliasService: service }));
const SCOPE: Scope = { orgId: "org-1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false };
vi.mock("../../utils/scope", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../utils/scope")>()), getScope: () => SCOPE }));

import { isellOperatorAliasController as c } from "./isell-operator-alias.controller";

function run(handler: (req: Request, res: Response, next: (e?: unknown) => void) => unknown, req: Partial<Request>) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  return new Promise<{ res: typeof res; next: typeof next }>((resolve) => {
    res.json.mockImplementation(() => {
      resolve({ res, next });
      return res;
    });
    handler(req as Request, res as unknown as Response, (e?: unknown) => {
      next(e);
      resolve({ res, next });
    });
  });
}

beforeEach(() => Object.values(service).forEach((f) => f.mockReset()));

describe("operator alias controller", () => {
  it("POST remembers with the scope and the body, 200", async () => {
    service.remember.mockResolvedValue([]);
    const body = { supplierText: "Jet2", tourOperatorId: "op-1" };
    const { res } = await run(c.remember, { body });
    expect(service.remember).toHaveBeenCalledWith(SCOPE, body);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "iSell operator remembered", data: [] });
  });
  it("GET lists, DELETE removes by id", async () => {
    service.list.mockResolvedValue([{ id: "al-1" }]);
    expect((await run(c.list, {})).res.json).toHaveBeenCalledWith({ success: true, message: "Remembered iSell operators retrieved", data: [{ id: "al-1" }] });
    service.remove.mockResolvedValue(undefined);
    await run(c.remove, { params: { id: "al-1" } });
    expect(service.remove).toHaveBeenCalledWith(SCOPE, "al-1");
  });
  it("a service error goes to the error middleware", async () => {
    const err = new Error("nope");
    service.remember.mockRejectedValue(err);
    const { next } = await run(c.remember, { body: {} });
    expect(next).toHaveBeenCalledWith(err);
  });
});
