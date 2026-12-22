import Stripe from "stripe";
import { BASE_URL, E2E_STRIPE_WEBHOOK_SECRET } from "./env";

/** A minimal Stripe event: the server re-fetches the object from the (fake) Stripe, so only the ids matter. */
export interface StripeEventInput {
  id: string;
  type: string;
  /** The event's `data.object`, e.g. { id: "sub_x", object: "subscription", customer: "cus_x" }. */
  object: Record<string, unknown>;
  previousAttributes?: Record<string, unknown>;
}

export function buildStripeEventPayload(input: StripeEventInput, createdSeconds: number = Math.floor(Date.now() / 1000)): string {
  return JSON.stringify({
    id: input.id,
    object: "event",
    api_version: "2026-12-16.endive",
    created: createdSeconds,
    type: input.type,
    livemode: false,
    data: { object: input.object, ...(input.previousAttributes ? { previous_attributes: input.previousAttributes } : {}) },
  });
}

/** The `Stripe-Signature` header for a payload, signed with the test server's webhook secret. */
export function signStripePayload(payload: string, secret: string = E2E_STRIPE_WEBHOOK_SECRET): string {
  return Stripe.webhooks.generateTestHeaderString({ payload, secret });
}

export interface PostedWebhook {
  status: number;
  body: unknown;
}

/**
 * Posts a correctly signed event to the test server's Stripe webhook, the way Stripe would. `signature: "bad"` sends a
 * wrong signature (the server must answer 400).
 */
export async function postSignedStripeEvent(input: StripeEventInput, opts: { baseUrl?: string; signature?: "valid" | "bad" } = {}): Promise<PostedWebhook> {
  const payload = buildStripeEventPayload(input);
  const header = opts.signature === "bad" ? signStripePayload(payload, "whsec_wrong_secret") : signStripePayload(payload);
  const res = await fetch(`${opts.baseUrl ?? BASE_URL}/api/v2/billing/stripe-webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Stripe-Signature": header },
    body: payload,
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON: keep the text */
  }
  return { status: res.status, body };
}
