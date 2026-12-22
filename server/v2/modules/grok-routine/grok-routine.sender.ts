import axios from "axios";
import { createPublicOnlyAgents } from "../../utils/safe-fetch-url";
import type { WebhookSender } from "./grok-routine.types";

export const WEBHOOK_TIMEOUT_MS = 10_000;

/**
 * The real outbound POST. Only public addresses are connected to (the host is resolved once, checked, and that address is
 * used: no DNS rebinding), redirects are refused (a redirect could hop to an internal host) and the wait is 10 seconds.
 * Every HTTP status is returned, never thrown, so the caller decides what counts as a failure.
 */
export const axiosWebhookSender: WebhookSender = async ({ url, body, headers }) => {
  const res = await axios.post(url, body, {
    headers,
    timeout: WEBHOOK_TIMEOUT_MS,
    maxRedirects: 0,
    validateStatus: () => true,
    maxContentLength: 64 * 1024,
    maxBodyLength: 4 * 1024 * 1024,
    ...createPublicOnlyAgents(),
  });
  return { status: res.status };
};
