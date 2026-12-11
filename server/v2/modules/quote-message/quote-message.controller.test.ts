import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

vi.mock("./quote-message.service", () => ({
  quoteMessageService: { get: vi.fn(), save: vi.fn(), render: vi.fn(), testSend: vi.fn() },
}));

import { quoteMessageController } from "./quote-message.controller";
import { quoteMessageService } from "./quote-message.service";

function mockRes() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}
const req = (over: Record<string, unknown> = {}) =>
  ({ params: {}, body: {}, query: {}, orgId: "o1", orgRole: "org_admin", orgRoles: ["org_admin"], user: { claims: { sub: "u1" } }, ...over }) as unknown as Request;

async function run(handler: typeof quoteMessageController.get, r: Request) {
  const res = mockRes();
  const next = vi.fn();
  await handler(r, res as unknown as Response, next);
  await vi.waitFor(() => expect(res.json.mock.calls.length + next.mock.calls.length).toBeGreaterThan(0));
  return { res, next };
}

beforeEach(() => vi.clearAllMocks());

describe("quote-message controller", () => {
  it("GET answers the settings of the caller's own agency", async () => {
    const data = { body: "b", isDefault: true, signOffWithAgentName: false, linkDays: 7, whatsappTemplate: null };
    vi.mocked(quoteMessageService.get).mockResolvedValue(data);
    const { res } = await run(quoteMessageController.get, req({ query: { orgId: "someone-else" } }));
    expect(quoteMessageService.get).toHaveBeenCalledWith("o1");
    expect(res.json).toHaveBeenCalledWith({ success: true, message: "Quote message retrieved", data });
  });

  it("PUT saves for the scope's agency, never one from the body", async () => {
    const input = { body: "Hi {{quote_link}}", signOffWithAgentName: true, linkDays: 5 };
    vi.mocked(quoteMessageService.save).mockResolvedValue({ ...input, isDefault: false, whatsappTemplate: null });
    await run(quoteMessageController.save, req({ body: { ...input, orgId: "other" } }));
    expect(quoteMessageService.save).toHaveBeenCalledWith("o1", expect.objectContaining({ linkDays: 5 }), "u1");
  });

  it("GET /render passes the quote and client and the caller's scope", async () => {
    vi.mocked(quoteMessageService.render).mockResolvedValue({ text: "t", quoteUrl: "u" });
    const { res } = await run(quoteMessageController.render, req({ query: { quoteId: "q1", clientId: "c1" } }));
    expect(quoteMessageService.render).toHaveBeenCalledWith("o1", "u1", expect.objectContaining({ orgId: "o1" }), "q1", "c1");
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: { text: "t", quoteUrl: "u" } }));
  });

  it("POST /test sends only for the caller and ignores anything in the body", async () => {
    vi.mocked(quoteMessageService.testSend).mockResolvedValue({ status: "not_sent", channel: "sms", message: "No number" });
    const { res } = await run(quoteMessageController.test, req({ body: { to: "07999999999", phone: "07999999999" } }));
    expect(quoteMessageService.testSend).toHaveBeenCalledWith("o1", "u1");
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "not_sent", channel: "sms", message: "No number" } }));
  });

  it("refuses a request with no agency in scope", async () => {
    const { next } = await run(quoteMessageController.get, req({ orgId: undefined }));
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });
});
