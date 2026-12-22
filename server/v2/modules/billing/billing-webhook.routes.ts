import { Router } from "express";
import { billingWebhookController } from "./billing-webhook.controller";

// PUBLIC receiver — Stripe is unauthenticated to us; the signature over the raw body is the auth.
// Mounted OUTSIDE the app's auth chain (server/v2/routes/index.ts), beside the SendSeven webhook.
// There is no Zod body schema on purpose: the body is Stripe's, verified byte for byte, then re-fetched from Stripe.
const router = Router();

router.post("/stripe-webhook", billingWebhookController.receive);

export default router;
