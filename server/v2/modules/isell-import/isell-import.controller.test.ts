import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import type { Scope } from "../../utils/scope";
import { AppError } from "../../utils/error-handler";

const service = vi.hoisted(() => ({ preview: vi.fn(), availability: vi.fn(), start: vi.fn(), list: vi.fn(), get: vi.fn(), resolve: vi.fn(), cancel: vi.fn() }));
vi.mock("./isell-import.service", () => ({ isellImportService: service }));

const SCOPE: Scope = { orgId: "org-1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false };
vi.mock("../../utils/scope", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../utils/scope")>()), getScope: () => SCOPE }));

import { isellImportController as c } from "./isell-import.controller";

function run(handler: (req: Request, res: Response, next: (e?: unknown) => void) => unknown, req: Partial<Request>) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  return new Promise<{ res: typeof res; next: typeof next }>((resolve) => {
    const done = () => resolve({ res, next });
    const wrappedNext = (e?: unknown) => {
      next(e);
      done();
    };
    res.json.mockImplementation(() => {
      done();
      return res;
    });
    handler(req as Request, res as unknown as Response, wrappedNext);
  });
}

const DETAIL = { id: "imp-1", status: "created" };

beforeEach(() => {
  for (const fn of Object.values(service)) fn.mockReset();
});

describe("POST /isell-imports", () => {
  it("201 with the import for a new one, passing the scope and the typed HAY", async () => {
    service.start.mockResolvedValue({ detail: DETAIL, isNew: true });
    const { res } = await run(c.create, { body: { hays_ref: "hay 1000001" } });
    expect(service.start).toHaveBeenCalledWith(SCOPE, "hay 1000001");
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "iSell import", data: DETAIL });
  });
  it("200 when an open import of the same HAY is returned", async () => {
    service.start.mockResolvedValue({ detail: DETAIL, isNew: false });
    const { res } = await run(c.create, { body: { hays_ref: "HAY-1000001" } });
    expect(res.status).toHaveBeenCalledWith(200);
  });
  it("a service error goes to the error middleware untouched (the 409 keeps its code and details)", async () => {
    const err = new AppError("Already in Travana (Shop Two)", 409, true, "HAY_ALREADY_IN_TRAVANA", { shopName: "Shop Two" });
    service.start.mockRejectedValue(err);
    const { next, res } = await run(c.create, { body: { hays_ref: "HAY-1000001" } });
    expect(next).toHaveBeenCalledWith(err);
    expect(res.json).not.toHaveBeenCalled();
  });
});

describe("the other routes", () => {
  it("GET list and GET one", async () => {
    service.list.mockResolvedValue([DETAIL]);
    service.get.mockResolvedValue(DETAIL);
    expect((await run(c.list, {})).res.json).toHaveBeenCalledWith({ success: true, message: "iSell imports retrieved", data: [DETAIL] });
    await run(c.get, { params: { id: "imp-1" } });
    expect(service.get).toHaveBeenCalledWith(SCOPE, "imp-1");
  });
  it("POST resolve passes the body as the staff's choices", async () => {
    service.resolve.mockResolvedValue(DETAIL);
    const { res } = await run(c.resolve, { params: { id: "imp-1" }, body: { clientId: "client-1" } });
    expect(service.resolve).toHaveBeenCalledWith(SCOPE, "imp-1", { clientId: "client-1" });
    expect(res.status).toHaveBeenCalledWith(200);
  });
  it("POST cancel", async () => {
    service.cancel.mockResolvedValue(DETAIL);
    await run(c.cancel, { params: { id: "imp-1" } });
    expect(service.cancel).toHaveBeenCalledWith(SCOPE, "imp-1");
  });
});

describe("POST /isell-imports/preview", () => {
  it("200 with the preview, passing the scope and the typed HAY (read only: never a 201)", async () => {
    const preview = { hayRef: "HAY-1000001", form: {} };
    service.preview.mockResolvedValue(preview);
    const { res } = await run(c.preview, { body: { hays_ref: "hay 1000001" } });
    expect(service.preview).toHaveBeenCalledWith(SCOPE, "hay 1000001");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "iSell booking read", data: preview });
  });
  it("a refusal goes to the error middleware untouched", async () => {
    const err = new AppError("iSell checks are paused", 409, true, "ISELL_IMPORT_READER_NOT_READY");
    service.preview.mockRejectedValue(err);
    const { next, res } = await run(c.preview, { body: { hays_ref: "HAY-1000001" } });
    expect(next).toHaveBeenCalledWith(err);
    expect(res.json).not.toHaveBeenCalled();
  });
});

describe("GET /isell-imports/availability", () => {
  it("returns whether the button may be offered", async () => {
    service.availability.mockResolvedValue({ visible: true, block: null });
    const { res } = await run(c.availability, {});
    expect(service.availability).toHaveBeenCalledWith(SCOPE);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "iSell availability retrieved", data: { visible: true, block: null } });
  });
});
