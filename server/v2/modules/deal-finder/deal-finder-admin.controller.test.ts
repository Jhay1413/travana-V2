import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./deal-finder-admin.service", () => ({
  dealFinderAdminService: { list: vi.fn(), create: vi.fn(), deactivate: vi.fn(), reactivate: vi.fn(), setPassword: vi.fn() },
}));
import { dealFinderAdminController } from "./deal-finder-admin.controller";
import { dealFinderAdminService as service } from "./deal-finder-admin.service";
import {
  createDealFinderValidator,
  deactivateDealFinderValidator,
  setDealFinderPasswordValidator,
} from "./deal-finder-admin.validator";

const ID = "8f14e45f-ceea-4d12-9c66-0b7a2f6a1b11";
const req = (over: Record<string, unknown>) =>
  ({ params: {}, body: {}, query: {}, ip: "1.2.3.4", headers: { "user-agent": "UA" }, session: {}, user: { authType: "password", userId: "admin-1" }, ...over }) as never;
function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}
const next = vi.fn();
const actor = { userId: "admin-1", ipAddress: "1.2.3.4", userAgent: "UA", impersonating: false };

beforeEach(() => vi.clearAllMocks());

describe("deal finder admin controller", () => {
  it("list", async () => {
    vi.mocked(service.list).mockResolvedValue([]);
    const res = mockRes();
    await dealFinderAdminController.list(req({}), res as never, next);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: expect.any(String), data: [] });
  });

  it("create answers 201 with the cleaned body (email lower-cased) and the acting admin", async () => {
    vi.mocked(service.create).mockResolvedValue({ id: ID, name: "A B", email: "a@x.test" });
    const res = mockRes();
    await dealFinderAdminController.create(req({ body: { firstName: " A ", lastName: "B", email: " A@X.test ", password: "0123456789" } }), res as never, next);
    expect(service.create).toHaveBeenCalledWith(actor, { firstName: "A", lastName: "B", email: "a@x.test", password: "0123456789" });
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("deactivate (with and without a reason), reactivate and password", async () => {
    vi.mocked(service.deactivate).mockResolvedValue({ id: ID, banned: true });
    await dealFinderAdminController.deactivate(req({ params: { id: ID }, body: { reason: "left" } }), mockRes() as never, next);
    expect(service.deactivate).toHaveBeenLastCalledWith(actor, ID, "left");
    await dealFinderAdminController.deactivate(req({ params: { id: ID }, body: undefined }), mockRes() as never, next);
    expect(service.deactivate).toHaveBeenLastCalledWith(actor, ID, undefined);

    vi.mocked(service.reactivate).mockResolvedValue({ id: ID, banned: false });
    await dealFinderAdminController.reactivate(req({ params: { id: ID } }), mockRes() as never, next);
    expect(service.reactivate).toHaveBeenCalledWith(actor, ID);

    vi.mocked(service.setPassword).mockResolvedValue({ id: ID });
    await dealFinderAdminController.setPassword(req({ params: { id: ID }, body: { password: "0123456789" } }), mockRes() as never, next);
    expect(service.setPassword).toHaveBeenCalledWith(actor, ID, "0123456789");
  });
});

describe("deal finder admin validators", () => {
  it("create needs a name, a real email and a password of at least 10 characters", () => {
    const ok = { firstName: "A", lastName: "B", email: "a@x.test", password: "0123456789" };
    expect(createDealFinderValidator.safeParse({ body: ok }).success).toBe(true);
    expect(createDealFinderValidator.safeParse({ body: { ...ok, password: "short" } }).success).toBe(false);
    expect(createDealFinderValidator.safeParse({ body: { ...ok, email: "nope" } }).success).toBe(false);
    expect(createDealFinderValidator.safeParse({ body: { ...ok, firstName: " " } }).success).toBe(false);
    expect(createDealFinderValidator.safeParse({ body: { ...ok, role: "platform_admin" } }).success).toBe(false);
  });
  it("password reset needs 10+ characters; ids must be uuids; deactivate's body is optional", () => {
    expect(setDealFinderPasswordValidator.safeParse({ params: { id: ID }, body: { password: "short" } }).success).toBe(false);
    expect(setDealFinderPasswordValidator.safeParse({ params: { id: "x" }, body: { password: "0123456789" } }).success).toBe(false);
    // bcrypt reads 72 bytes only: a longer password (also counted in bytes, not characters) is refused
    expect(setDealFinderPasswordValidator.safeParse({ params: { id: ID }, body: { password: "a".repeat(72) } }).success).toBe(true);
    expect(setDealFinderPasswordValidator.safeParse({ params: { id: ID }, body: { password: "a".repeat(73) } }).success).toBe(false);
    expect(setDealFinderPasswordValidator.safeParse({ params: { id: ID }, body: { password: "é".repeat(37) } }).success).toBe(false);
    expect(createDealFinderValidator.safeParse({ body: { firstName: "A", lastName: "B", email: "a@x.test", password: "a".repeat(73) } }).success).toBe(false);
    expect(deactivateDealFinderValidator.safeParse({ params: { id: ID } }).success).toBe(true);
  });
});
