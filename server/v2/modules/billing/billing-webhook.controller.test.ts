import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./billing-webhook.service", () => ({ billingWebhookService: { receive: vi.fn() } }));

import { billingWebhookController } from "./billing-webhook.controller";
import { billingWebhookService } from "./billing-webhook.service";
import { AppError } from "../../utils/error-handler";

function mockRes() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}
const req = (rawBody: unknown, signature?: string) => ({ rawBody, header: (n: string) => (n === "Stripe-Signature" ? signature : undefined) }) as never;

beforeEach(() => vi.resetAllMocks());

describe("billingWebhookController.receive (the HTTP contract with Stripe)", () => {
  it("hands the raw body and the Stripe-Signature header to the service and answers 200", async () => {
    vi.mocked(billingWebhookService.receive).mockResolvedValue("processed");
    const raw = Buffer.from("{}");
    const res = mockRes();
    const next = vi.fn();
    await billingWebhookController.receive(req(raw, "t=1,v1=x"), res as never, next);
    expect(billingWebhookService.receive).toHaveBeenCalledWith(raw, "t=1,v1=x");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ received: true, outcome: "processed" });
    expect(next).not.toHaveBeenCalled();
  });

  it("answers 500 when the handler failed, so Stripe redelivers the event", async () => {
    vi.mocked(billingWebhookService.receive).mockResolvedValue("failed");
    const res = mockRes();
    await billingWebhookController.receive(req(Buffer.from("{}"), "sig"), res as never, vi.fn());
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ received: false, outcome: "failed" });
  });

  it.each(["duplicate", "ignored"] as const)("answers 200 for a %s event so Stripe stops retrying", async (outcome) => {
    vi.mocked(billingWebhookService.receive).mockResolvedValue(outcome);
    const res = mockRes();
    await billingWebhookController.receive(req(Buffer.from("{}"), "sig"), res as never, vi.fn());
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ received: true, outcome });
  });

  it("passes a signature failure (400) to the error middleware instead of answering 200", async () => {
    const err = new AppError("Invalid webhook signature", 400, true, "INVALID_SIGNATURE");
    vi.mocked(billingWebhookService.receive).mockRejectedValue(err);
    const res = mockRes();
    const next = vi.fn();
    await billingWebhookController.receive(req(Buffer.from("{}"), "bad"), res as never, next);
    await Promise.resolve();
    expect(next).toHaveBeenCalledWith(err);
    expect(res.status).not.toHaveBeenCalled();
  });

  it("passes the not-configured 503 through the same way", async () => {
    const err = new AppError("Online billing is not available yet.", 503, true, "BILLING_NOT_CONFIGURED");
    vi.mocked(billingWebhookService.receive).mockRejectedValue(err);
    const next = vi.fn();
    await billingWebhookController.receive(req(Buffer.from("{}"), "sig"), mockRes() as never, next);
    await Promise.resolve();
    expect(next).toHaveBeenCalledWith(err);
  });
});
