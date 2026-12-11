import type { SsWebhookEvent } from "../../sendseven-webhook/sendseven-webhook.types";
import "./out-of-hours.register";
import { outOfHoursService } from "./out-of-hours.service";

// The two one-line entry points the inbound paths call. They NEVER throw and never block the caller's own work on
// anything but the (guarded) decision: a failure is logged and the webhook / portal message carries on.

/** Called from the SendSeven webhook when a customer message arrives (message.received, inbound). */
export async function onSendSevenInbound(orgId: string, event: SsWebhookEvent): Promise<void> {
  try {
    const result = await outOfHoursService.handleSendSevenMessage(orgId, event);
    if (result.status === "sent") console.log(`[out-of-hours] replied on conversation ${event.data?.message?.conversation_id ?? "?"} (org ${orgId})`);
  } catch (err) {
    console.error("[out-of-hours] inbound check failed; nothing was sent:", err);
  }
}

/** Called from the portal once a customer's Customer Hub message is saved. */
export async function onPortalInbound(clientId: string): Promise<void> {
  try {
    const result = await outOfHoursService.handlePortalMessage(clientId);
    if (result.status === "sent") console.log(`[out-of-hours] replied in the Customer Hub to client ${clientId}`);
  } catch (err) {
    console.error("[out-of-hours] portal check failed; nothing was sent:", err);
  }
}
