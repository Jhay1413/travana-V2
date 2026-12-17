import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./deal-finder.service", () => ({
  dealFinderService: {
    list: vi.fn(), getOwn: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), presignUploads: vi.fn(),
    listAirports: vi.fn(), listTourOperators: vi.fn(), listSuppliers: vi.fn(), importPage: vi.fn(), mapToIds: vi.fn(),
  },
}));
import { dealFinderController } from "./deal-finder.controller";
import { dealFinderService as service } from "./deal-finder.service";

const req = (over: Record<string, unknown>) => ({ params: {}, body: {}, query: {}, user: { authType: "password", userId: "df-1" }, ...over }) as never;
function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}
const next = vi.fn();
const ID = "8f14e45f-ceea-4d12-9c66-0b7a2f6a1b11";
const body = { deal: { title: " <b>Costa</b> ", price: 499 }, images: [], formValues: { a: 1 } };

beforeEach(() => vi.clearAllMocks());

describe("deal finder controller", () => {
  it("GET /posts parses the query and wraps the page in the envelope", async () => {
    const page = { items: [], total: 0, page: 1, pageSize: 24 };
    vi.mocked(service.list).mockResolvedValue(page);
    const res = mockRes();
    await dealFinderController.list(req({ query: { owner: "mine", page: "2" } }), res as never, next);
    expect(service.list).toHaveBeenCalledWith("df-1", {
      page: 2, pageSize: 24, when: "all", sort: "new", regions: [], dests: [], price: [], board: [], who: [], from: [], q: undefined, destination: undefined, owner: "mine",
    });
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: page });
  });

  it("GET /posts/:id", async () => {
    vi.mocked(service.getOwn).mockResolvedValue({ id: ID } as never);
    const res = mockRes();
    await dealFinderController.getById(req({ params: { id: ID } }), res as never, next);
    expect(service.getOwn).toHaveBeenCalledWith("df-1", ID);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: { id: ID } });
  });

  it("POST /posts answers 201 and passes the CLEANED body (HTML stripped, price to 2 places)", async () => {
    vi.mocked(service.create).mockResolvedValue({ id: ID } as never);
    const res = mockRes();
    await dealFinderController.create(req({ body }), res as never, next);
    expect(service.create).toHaveBeenCalledWith("df-1", expect.objectContaining({ deal: expect.objectContaining({ title: "Costa", price: "499.00" }) }));
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("PUT /posts/:id returns { post, contentChanged }", async () => {
    const result = { post: { id: ID }, contentChanged: false };
    vi.mocked(service.update).mockResolvedValue(result as never);
    const res = mockRes();
    await dealFinderController.update(req({ params: { id: ID }, body }), res as never, next);
    expect(service.update).toHaveBeenCalledWith("df-1", ID, expect.anything());
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: result });
  });

  it("DELETE /posts/:id", async () => {
    const data = { id: ID, status: "withdrawn", withdrawnAt: "2026-12-02T09:00:00.000Z" };
    vi.mocked(service.remove).mockResolvedValue(data as never);
    const res = mockRes();
    await dealFinderController.remove(req({ params: { id: ID } }), res as never, next);
    expect(service.remove).toHaveBeenCalledWith("df-1", ID);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data });
  });

  it("presign, pickers, import and mapper hand off to the service for this user", async () => {
    vi.mocked(service.presignUploads).mockResolvedValue([]);
    await dealFinderController.presign(req({ body: { files: [{ filename: "a.jpg", contentType: "image/jpeg", size: 5 }] } }), mockRes() as never, next);
    expect(service.presignUploads).toHaveBeenCalledWith("df-1", [{ filename: "a.jpg", contentType: "image/jpeg", size: 5 }]);

    vi.mocked(service.listAirports).mockResolvedValue([]);
    vi.mocked(service.listTourOperators).mockResolvedValue([]);
    vi.mocked(service.listSuppliers).mockResolvedValue([]);
    await dealFinderController.airports(req({}), mockRes() as never, next);
    await dealFinderController.tourOperators(req({}), mockRes() as never, next);
    await dealFinderController.supplierScrapers(req({}), mockRes() as never, next);
    expect(service.listAirports).toHaveBeenCalled();
    expect(service.listTourOperators).toHaveBeenCalled();
    expect(service.listSuppliers).toHaveBeenCalled();

    vi.mocked(service.importPage).mockResolvedValue({ data: { hotel: "x" }, message: "Imported deal from TUI" });
    const imp = mockRes();
    await dealFinderController.importPage(req({ body: { url: "https://x.test", text: "t" } }), imp as never, next);
    expect(service.importPage).toHaveBeenCalledWith("df-1", { url: "https://x.test", text: "t" });
    expect(imp.json).toHaveBeenCalledWith({ success: true, message: "Imported deal from TUI", data: { hotel: "x" } });

    vi.mocked(service.mapToIds).mockResolvedValue({ tourOperatorId: "op1" } as never);
    const map = mockRes();
    await dealFinderController.mapToIds(req({ body: { tourOperator: "TUI" } }), map as never, next);
    expect(service.mapToIds).toHaveBeenCalledWith("df-1", { tourOperator: "TUI" });
    expect(map.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: { tourOperatorId: "op1" } });
  });

  it("401 without a user, and a service error goes to the error middleware", async () => {
    await dealFinderController.list(req({ user: undefined }), mockRes() as never, next);
    await new Promise((r) => setTimeout(r, 0));
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
    const err = new Error("404");
    vi.mocked(service.remove).mockRejectedValue(err);
    await dealFinderController.remove(req({ params: { id: ID } }), mockRes() as never, next);
    await new Promise((r) => setTimeout(r, 0));
    expect(next).toHaveBeenCalledWith(err);
  });
});
