import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { billingWebhookService } from "./billing-webhook.service";

export const billingWebhookController = {
  // POST /api/v2/billing/stripe-webhook  (public — called by Stripe; the signature is the authentication)
  receive: asyncHandler(async (req: Request, res: Response) => {
    const outcome = await billingWebhookService.receive(req.rawBody as Buffer | undefined, req.header("Stripe-Signature"));
    // A broken handler answers 500 so Stripe redelivers the event (the event store lets a failed one be claimed again).
    if (outcome === "failed") {
      res.status(500).json({ received: false, outcome });
      return;
    }
    res.status(200).json({ received: true, outcome });
  }),
};
