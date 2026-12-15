import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

vi.mock("./quote-share.service", () => ({ quoteShareService: {} }));
vi.mock("./quote-whatsapp.service", () => ({ quoteWhatsappService: { sendAndLog: vi.fn() } }));

vi.mock("../whatsapp-templates/whatsapp-settings.service", () => ({ whatsappSettingsService: { getQuote: vi.fn(), saveQuote: vi.fn() } }));

import { whatsappSettingsService } from "../whatsapp-templates/whatsapp-settings.service";
import { quoteShareController } from "./quote-share.controller";
import { quoteWhatsappService } from "./quote-whatsapp.service";
import { sendWhatsappValidator } from "./quote-share.validator";

const Q = "11111111-1111-4111-8111-111111111111";
const C = "22222222-2222-4222-8222-222222222222";

function mockRes() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}
const req = (over: Record<string, unknown> = {}) =>
  ({ params: { id: Q }, body: { clientId: C }, query: {}, orgId: "o1", orgRole: "agent", orgRoles: ["agent"], user: { claims: { sub: "u1" } }, ...over }) as unknown as Request;

beforeEach(() => vi.clearAllMocks());

describe("POST /quote-share/:id/send-whatsapp", () => {
  it("returns the sent result in the standard envelope", async () => {
    vi.mocked(quoteWhatsappService.sendAndLog).mockResolvedValue({ status: "sent", conversationId: "conv1" });
    const res = mockRes();
    await quoteShareController.sendWhatsapp(req(), res as unknown as Response, vi.fn());
    await vi.waitFor(() => expect(res.json).toHaveBeenCalled());
    expect(quoteWhatsappService.sendAndLog).toHaveBeenCalledWith(Q, C, "u1", expect.objectContaining({ orgId: "o1" }));
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      message: "Quote sent via WhatsApp",
      data: { status: "sent", conversationId: "conv1" },
    });
  });

  it("returns a fallback with text and quoteUrl", async () => {
    const fb = { status: "fallback" as const, reason: "window_closed" as const, text: "t", quoteUrl: "u" };
    vi.mocked(quoteWhatsappService.sendAndLog).mockResolvedValue(fb);
    const res = mockRes();
    await quoteShareController.sendWhatsapp(req(), res as unknown as Response, vi.fn());
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: fb }));
  });

  it("401s without a session", async () => {
    const res = mockRes();
    await quoteShareController.sendWhatsapp(req({ user: undefined }), res as unknown as Response, vi.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(quoteWhatsappService.sendAndLog).not.toHaveBeenCalled();
  });

  it("forwards service errors to next()", async () => {
    const err = new Error("boom");
    vi.mocked(quoteWhatsappService.sendAndLog).mockRejectedValue(err);
    const next = vi.fn();
    await quoteShareController.sendWhatsapp(req(), mockRes() as unknown as Response, next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledWith(err));
  });
});

describe("sendWhatsappValidator", () => {
  it("accepts a quote id and client id", () => {
    expect(sendWhatsappValidator.safeParse({ params: { id: Q }, body: { clientId: C } }).success).toBe(true);
  });
  it("rejects a bad quote id, missing client id, and extra keys", () => {
    expect(sendWhatsappValidator.safeParse({ params: { id: "x" }, body: { clientId: C } }).success).toBe(false);
    expect(sendWhatsappValidator.safeParse({ params: { id: Q }, body: {} }).success).toBe(false);
    expect(sendWhatsappValidator.safeParse({ params: { id: Q }, body: { clientId: C, orgId: "x" } }).success).toBe(false);
  });
});

describe("/quote-share/whatsapp-template-settings", () => {
  const settings = { templateName: "quote_ready", templateLanguage: "en_GB", channelId: null, variables: { "1": { source: "quote_link" as const } } };

  it("GET returns the org's settings for a manager", async () => {
    vi.mocked(whatsappSettingsService.getQuote).mockResolvedValue(settings);
    const res = mockRes();
    await quoteShareController.getWhatsappTemplateSettings(req({ orgRole: "org_admin", orgRoles: ["org_admin"] }), res as unknown as Response, vi.fn());
    await vi.waitFor(() => expect(res.json).toHaveBeenCalled());
    expect(whatsappSettingsService.getQuote).toHaveBeenCalledWith("o1");
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: settings }));
  });

  it("PUT saves for the scoped org and the caller", async () => {
    vi.mocked(whatsappSettingsService.saveQuote).mockResolvedValue(settings);
    const res = mockRes();
    await quoteShareController.saveWhatsappTemplateSettings(
      req({ body: settings, orgRole: "branch_manager", orgRoles: ["branch_manager"] }),
      res as unknown as Response,
      vi.fn(),
    );
    await vi.waitFor(() => expect(res.json).toHaveBeenCalled());
    expect(whatsappSettingsService.saveQuote).toHaveBeenCalledWith("o1", settings, "u1");
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: settings }));
  });

  it("400s a manager with no organisation in scope", async () => {
    const next = vi.fn();
    await quoteShareController.getWhatsappTemplateSettings(
      req({ orgId: undefined, orgRole: "platform_admin", orgRoles: ["platform_admin"] }),
      mockRes() as unknown as Response,
      next,
    );
    await vi.waitFor(() => expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 })));
  });
});
