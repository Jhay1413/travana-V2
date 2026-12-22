import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./plan.service", () => ({ planService: { list: vi.fn() } }));

import { planController } from "./plan.controller";
import { planService } from "./plan.service";

function mockRes() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}

beforeEach(() => vi.resetAllMocks());

describe("planController.list", () => {
  it("passes the caller's org to the service and wraps the result in the success envelope", async () => {
    vi.mocked(planService.list).mockResolvedValue([{ code: "starter" }] as never);
    const res = mockRes();
    const next = vi.fn();
    await planController.list({ orgId: "o1" } as never, res as never, next);
    expect(planService.list).toHaveBeenCalledWith("o1");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "Success", data: [{ code: "starter" }] });
  });
});
