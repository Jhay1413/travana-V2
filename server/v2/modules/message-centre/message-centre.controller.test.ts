import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./message-centre.service", () => ({ messageCentreService: { overview: vi.fn() } }));

import { messageCentreController as c } from "./message-centre.controller";
import { messageCentreService } from "./message-centre.service";

const flush = () => new Promise((r) => setImmediate(r));
const req = (orgId: string | undefined) => ({ query: {}, params: {}, body: {}, orgId, orgRole: "org_admin", orgRoles: ["org_admin"], user: { authType: "password", userId: "u1" } }) as never;
function mockRes() {
  const res: Record<string, ReturnType<typeof vi.fn>> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

beforeEach(() => vi.resetAllMocks());

describe("messageCentreController.overview", () => {
  it("returns the overview for the org in scope in the success envelope", async () => {
    const data = { connection: { state: "connected", numbers: [] }, templates: null, automatic: { on: 0, total: 0, channel: "whatsapp", quietHours: false }, sentThisMonth: 0 };
    vi.mocked(messageCentreService.overview).mockResolvedValue(data as never);
    const res = mockRes();
    c.overview(req("org1"), res as never, vi.fn());
    await flush();
    expect(messageCentreService.overview).toHaveBeenCalledWith("org1", "u1");
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data }));
  });

  it("400s when there is no organisation in scope", async () => {
    const next = vi.fn();
    c.overview(req(undefined), mockRes() as never, next);
    await flush();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(messageCentreService.overview).not.toHaveBeenCalled();
  });
});
