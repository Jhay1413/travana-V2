import { createHmac } from "node:crypto";
import { AppError } from "../../utils/error-handler";
import { decrypt, encrypt } from "../../utils/encryption";
import { ukDateString } from "../../utils/london-dates";
import { assertPublicHttpUrl } from "../../utils/safe-fetch-url";
import type { Scope } from "../../utils/scope";
import { activityLogService } from "../activity-log/activity-log.service";
import { isellCheckService } from "../isell-check/isell-check.service";
import { grokRoutineRepository } from "./grok-routine.repository";
import { axiosWebhookSender } from "./grok-routine.sender";
import type {
  DispatchOutcome,
  GrokDispatchPayload,
  GrokPlatformPayload,
  GrokRef,
  GrokRoutineConfigView,
  GrokRoutineSaveInput,
  GrokTestPayload,
  OutboundWebhook,
  TestOutcome,
  WebhookSender,
} from "./grok-routine.types";

// The agency's Grok routine: where Travana tells Grok which bookings to check. The body carries HAY references only (no
// names). It is signed so Grok (or a relay in front of it) can tell the call came from Travana:
//   X-Travana-Timestamp: unix seconds        X-Travana-Signature: hex HMAC-SHA256 of `${timestamp}.${exact body}`
//   X-Hub-Signature-256: `sha256=` + hex HMAC-SHA256 of the exact body (GitHub style). Grok Bot's webhook trigger checks
//   this one: set the agency's signing secret to the routine's "Webhook key" and Grok accepts the call.
//   Authorization: `Bearer <secret>` — Grok Bot's default check, sent as well so either verification passes.

const URL_MESSAGE = "Webhook URL must be an https address on the public internet";
const MAX_ERROR_LENGTH = 200;

/** Hex HMAC-SHA256 of `${timestamp}.${rawBody}` with the agency's secret. */
export function signWebhook(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

/** GitHub-style body signature (`X-Hub-Signature-256`), the form Grok Bot's webhook trigger verifies. */
export function signBodyGithubStyle(secret: string, rawBody: string): string {
  return `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}

/** Builds the signed request. `now` is injectable so tests get a fixed timestamp. */
export function buildSignedWebhook(url: string, secret: string, payload: GrokDispatchPayload | GrokPlatformPayload | GrokTestPayload, now: Date = new Date()): OutboundWebhook {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(now.getTime() / 1000));
  return {
    url,
    body,
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Travana-Grok-Routine/1.0",
      "X-Travana-Timestamp": timestamp,
      "X-Travana-Signature": signWebhook(secret, timestamp, body),
      "X-Hub-Signature-256": signBodyGithubStyle(secret, body),
      // Grok Bot's webhook trigger also accepts its key as a Bearer token (its default); sent over https to the
      // public-only, no-redirect address checked above, so the key only ever reaches the agency's own routine URL.
      Authorization: `Bearer ${secret}`,
    },
  };
}

/** https only, and the host must resolve to public addresses (the same SSRF guard the image fetch uses). */
export async function assertWebhookUrl(rawUrl: string): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError(URL_MESSAGE, 400);
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new AppError(URL_MESSAGE, 400);
  // Standard HTTPS port only (an empty port is 443): no probing other ports of a public host.
  if (parsed.port !== "" && parsed.port !== "443") throw new AppError(URL_MESSAGE, 400);
  try {
    await assertPublicHttpUrl(rawUrl);
  } catch {
    // The shared guard words its errors for image URLs (private address, or a host that does not resolve): say it our way.
    throw new AppError(URL_MESSAGE, 400);
  }
}

export function safeError(err: unknown): string {
  if (err instanceof AppError) return err.message.slice(0, MAX_ERROR_LENGTH);
  const code = typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : "";
  // Never the URL (webhook URLs often carry a secret in the path) and never the secret.
  return (code ? `Request failed (${code})` : "Request failed").slice(0, MAX_ERROR_LENGTH);
}

/** SSRF guard (https, port 443, public address), then one signed POST. Shared with the platform routine. */
export async function sendSigned(url: string, secret: string, payload: GrokDispatchPayload | GrokPlatformPayload | GrokTestPayload, sender: WebhookSender, now: Date): Promise<{ httpStatus: number }> {
  await assertWebhookUrl(url);
  const res = await sender(buildSignedWebhook(url, secret, payload, now));
  return { httpStatus: res.status };
}

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/**
 * The webhook address is stored encrypted (it often carries a secret in its path). Rows saved before that hold the plain
 * address: those are read as they are and become encrypted the next time the owner saves. Null when it cannot be read.
 */
export function readStoredUrl(stored: string | null): string | null {
  if (!stored) return null;
  if (/^https?:\/\//i.test(stored)) return stored;
  try {
    return decrypt(stored);
  } catch {
    return null;
  }
}

/** "https://hooks.example.com/…a1b2": enough to recognise it, not enough to use it. */
export function maskWebhookUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}/…${url.slice(-4)}`;
  } catch {
    return "…";
  }
}

export const grokRoutineService = {
  async getConfig(scope: Scope): Promise<GrokRoutineConfigView> {
    if (!scope.orgId) throw new AppError("Select an organisation first", 403);
    const [row, counts] = await Promise.all([grokRoutineRepository.findByOrg(scope.orgId), isellCheckService.requestCounts(scope.orgId)]);
    const url = readStoredUrl(row?.webhookUrl ?? null);
    return {
      // The address is write-only like the secret: a masked preview only, never the address itself.
      hasUrl: url !== null,
      urlPreview: url ? maskWebhookUrl(url) : null,
      enabled: row?.enabled ?? false,
      hasSecret: Boolean(row?.encryptedSecret),
      lastTriggeredAt: iso(row?.lastTriggeredAt ?? null),
      lastStatus: row?.lastStatus ?? null,
      lastError: row?.lastError ?? null,
      pendingRequests: counts.pending,
      noReplyRequests: counts.noReply,
    };
  },

  /**
   * Saves the routine setup. The address and the secret are write-only: undefined keeps the stored one, null (address only)
   * clears it, and neither is ever returned. Both are stored encrypted.
   */
  async saveConfig(scope: Scope, input: GrokRoutineSaveInput): Promise<GrokRoutineConfigView> {
    if (!scope.orgId) throw new AppError("Select an organisation first", 403);
    const existing = await grokRoutineRepository.findByOrg(scope.orgId);
    if (input.webhookUrl) await assertWebhookUrl(input.webhookUrl);
    const existingUrl = readStoredUrl(existing?.webhookUrl ?? null);
    const url = input.webhookUrl === undefined ? existingUrl : input.webhookUrl;
    const encryptedSecret = input.secret ? encrypt(input.secret) : (existing?.encryptedSecret ?? null);
    if (input.enabled && !url) throw new AppError("Add the webhook URL before switching the routine on", 400);
    if (input.enabled && !encryptedSecret) throw new AppError("Add a signing secret before switching the routine on", 400);
    await grokRoutineRepository.upsert(scope.orgId, { webhookUrl: url ? encrypt(url) : null, encryptedSecret, enabled: input.enabled });
    // What changed, never the address or the secret themselves.
    activityLogService.recordEntity(
      scope,
      "isell.routine.update",
      { type: "grok-routine", id: scope.orgId, label: "Grok routine" },
      { metadata: { addressChanged: input.webhookUrl !== undefined && input.webhookUrl !== existingUrl, signingKeyChanged: Boolean(input.secret), enabled: input.enabled } },
    );
    return this.getConfig(scope);
  },

  /** Sends a signed {test:true, date} so the owner can check Grok receives it. Never throws on a delivery problem. */
  async sendTest(scope: Scope, sender: WebhookSender = axiosWebhookSender, now: Date = new Date()): Promise<TestOutcome> {
    if (!scope.orgId) throw new AppError("Select an organisation first", 403);
    const row = await grokRoutineRepository.findByOrg(scope.orgId);
    const url = readStoredUrl(row?.webhookUrl ?? null);
    if (!row || !url || !row.encryptedSecret) throw new AppError("Save a webhook URL and secret first", 400);
    const payload: GrokTestPayload = { test: true, date: ukDateString(now) };
    try {
      const { httpStatus } = await sendSigned(url, decrypt(row.encryptedSecret), payload, sender, now);
      const ok = httpStatus >= 200 && httpStatus < 300;
      const error = ok ? null : `Grok answered HTTP ${httpStatus}`;
      await grokRoutineRepository.recordTrigger(scope.orgId, ok ? "sent" : "failed", error);
      return { ok, status: ok ? "sent" : "failed", httpStatus, error };
    } catch (err) {
      const error = safeError(err);
      await grokRoutineRepository.recordTrigger(scope.orgId, "failed", error);
      return { ok: false, status: "failed", httpStatus: null, error };
    }
  },

  /**
   * The daily trigger for one agency: one signed POST with the HAY references to check. No setup (or switched off) is
   * "not_configured": Grok can still pull the same list from pending-checks. Never throws.
   */
  async dispatch(orgId: string, refs: GrokRef[], sender: WebhookSender = axiosWebhookSender, now: Date = new Date()): Promise<DispatchOutcome> {
    try {
      const row = await grokRoutineRepository.findByOrg(orgId);
      const url = readStoredUrl(row?.webhookUrl ?? null);
      if (!row || !row.enabled || !url || !row.encryptedSecret) return { status: "not_configured", error: null };
      const payload: GrokDispatchPayload = { date: ukDateString(now), refs };
      const { httpStatus } = await sendSigned(url, decrypt(row.encryptedSecret), payload, sender, now);
      const ok = httpStatus >= 200 && httpStatus < 300;
      const error = ok ? null : `Grok answered HTTP ${httpStatus}`;
      await grokRoutineRepository.recordTrigger(orgId, ok ? "sent" : "failed", error);
      return { status: ok ? "sent" : "failed", error };
    } catch (err) {
      const error = safeError(err);
      try {
        await grokRoutineRepository.recordTrigger(orgId, "failed", error);
      } catch (recordErr) {
        console.error("[grok-routine] could not record the failure:", recordErr instanceof Error ? recordErr.message : "unknown error");
      }
      return { status: "failed", error };
    }
  },
};
