import { ISELL_PLATFORM_LIMITS, type PlatformRoutineView } from "@shared/isell-check/isell-settings.contract";
import { AppError } from "../../utils/error-handler";
import { decrypt, encrypt } from "../../utils/encryption";
import { ukDateString } from "../../utils/london-dates";
import type { RequestActor } from "../../utils/request-actor";
import { isellCheckRequestRepository } from "../isell-check/isell-check-request.repository";
import { recordPlatformAudit } from "../platform-admin/platform-admin-audit.service";
import { assertWebhookUrl, maskWebhookUrl, readStoredUrl, safeError, sendSigned } from "./grok-routine.service";
import { axiosWebhookSender } from "./grok-routine.sender";
import { grokRoutinePlatformRepository } from "./grok-routine-platform.repository";
import type { DispatchOutcome, GrokPlatformPayload, GrokRoutineSaveInput, GrokTestPayload, TestOutcome, WebhookSender } from "./grok-routine.types";

// The platform Grok Bot's routine: ONE signed webhook for the whole platform (the same SSRF guard, port 443, Bearer key and
// X-Hub-Signature-256 signing as an agency's own routine). Its body is {date, pending}: a count only. The bot then calls
// list_platform_jobs on the MCP connector to learn which agencies and HAY references to check. Write-only address and key.

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export const grokRoutinePlatformService = {
  /**
   * The trailing edge of the 2-minute debounce: a request pressed inside the window was queued, so nothing woke the bot for
   * it. When the routine is on and an open platform request was created or refreshed after the bot was last woken, wake it
   * now (the same claim as a manual press, so two servers never both send). Never throws. Returns what was done.
   */
  async wakeIfWaiting(sender: WebhookSender = axiosWebhookSender, now: Date = new Date()): Promise<"idle" | "not_configured" | "queued" | "sent" | "failed" | "reader"> {
    try {
      const row = await grokRoutinePlatformRepository.find();
      if (!row || !row.enabled) return "not_configured";
      const waiting = await isellCheckRequestRepository.countPlatformOpenSince(ukDateString(now), row.lastTriggeredAt);
      if (waiting === 0) return "idle";
      const pending = await isellCheckRequestRepository.countPlatformOpen(ukDateString(now));
      return (await this.dispatch(pending, { manual: true }, sender, now)).status;
    } catch (err) {
      console.error("[isell-check] platform wake failed:", err instanceof Error ? err.message : "unknown error");
      return "failed";
    }
  },

  async getConfig(now: Date = new Date()): Promise<PlatformRoutineView> {
    const [row, pending] = await Promise.all([grokRoutinePlatformRepository.find(), isellCheckRequestRepository.countPlatformOpen(ukDateString(now))]);
    const url = readStoredUrl(row?.webhookUrl ?? null);
    return {
      hasUrl: url !== null,
      urlPreview: url ? maskWebhookUrl(url) : null,
      enabled: row?.enabled ?? false,
      hasSecret: Boolean(row?.encryptedSecret),
      lastTriggeredAt: iso(row?.lastTriggeredAt ?? null),
      lastStatus: row?.lastStatus ?? null,
      lastError: row?.lastError ?? null,
      pendingJobs: pending,
    };
  },

  /** Saves the routine. The address and the key are write-only (undefined keeps, null clears the address) and stored encrypted. */
  async saveConfig(input: GrokRoutineSaveInput, actor: RequestActor): Promise<PlatformRoutineView> {
    const existing = await grokRoutinePlatformRepository.find();
    if (input.webhookUrl) await assertWebhookUrl(input.webhookUrl);
    const existingUrl = readStoredUrl(existing?.webhookUrl ?? null);
    const url = input.webhookUrl === undefined ? existingUrl : input.webhookUrl;
    const encryptedSecret = input.secret ? encrypt(input.secret) : (existing?.encryptedSecret ?? null);
    if (input.enabled && !url) throw new AppError("Add the webhook URL before switching the routine on", 400);
    if (input.enabled && !encryptedSecret) throw new AppError("Add the webhook key before switching the routine on", 400);
    await grokRoutinePlatformRepository.upsert({ webhookUrl: url ? encrypt(url) : null, encryptedSecret, enabled: input.enabled });
    // What changed, never the address or the key themselves.
    await recordPlatformAudit(actor, "isell.platform_routine.update", null, {
      addressChanged: input.webhookUrl !== undefined && input.webhookUrl !== existingUrl,
      signingKeyChanged: Boolean(input.secret),
      enabled: input.enabled,
    });
    return this.getConfig();
  },

  /** Sends a signed {test:true, date}. Never throws on a delivery problem. */
  async sendTest(actor: RequestActor, sender: WebhookSender = axiosWebhookSender, now: Date = new Date()): Promise<TestOutcome> {
    const row = await grokRoutinePlatformRepository.find();
    const url = readStoredUrl(row?.webhookUrl ?? null);
    if (!row || !url || !row.encryptedSecret) throw new AppError("Save a webhook URL and key first", 400);
    const payload: GrokTestPayload = { test: true, date: ukDateString(now) };
    let outcome: TestOutcome;
    try {
      const { httpStatus } = await sendSigned(url, decrypt(row.encryptedSecret), payload, sender, now);
      const ok = httpStatus >= 200 && httpStatus < 300;
      outcome = { ok, status: ok ? "sent" : "failed", httpStatus, error: ok ? null : `Grok answered HTTP ${httpStatus}` };
    } catch (err) {
      outcome = { ok: false, status: "failed", httpStatus: null, error: safeError(err) };
    }
    // Status only: a test is not a wake, so it must not hide checks that are still waiting from the wake sweeper.
    await grokRoutinePlatformRepository.recordTestOutcome(outcome.status, outcome.error);
    await recordPlatformAudit(actor, "isell.platform_routine.test", null, { ok: outcome.ok });
    return outcome;
  },

  /**
   * Wakes the platform Grok Bot with the number of requests waiting. Not configured (or switched off) is "not_configured":
   * the bot can still pull the list. `manual` (a staff member pressed "Check iSell now") is debounced to once every 2 minutes
   * platform wide: a press inside the window sends nothing and the request waits to be pulled. With `immediateWhenAlone`
   * (a staff press) the window is skipped when the pressed request is the only one waiting (`pending <= 1`): the bot has
   * nothing else in hand, so there is no run to fold it into. The daily run is not debounced. Never throws.
   */
  async dispatch(
    pending: number,
    options: { manual: boolean; immediateWhenAlone?: boolean },
    sender: WebhookSender = axiosWebhookSender,
    now: Date = new Date(),
  ): Promise<DispatchOutcome> {
    try {
      const row = await grokRoutinePlatformRepository.find();
      const url = readStoredUrl(row?.webhookUrl ?? null);
      if (!row || !row.enabled || !url || !row.encryptedSecret) return { status: "not_configured", error: null };
      const alone = options.immediateWhenAlone === true && pending <= 1;
      if (options.manual && !alone) {
        const window = ISELL_PLATFORM_LIMITS.manualWakeDebounceMinutes * 60_000;
        // Inside the window: nothing is sent and NOTHING is counted against the request. It is "queued": the wake sweeper
        // sends it as soon as the window is over.
        if (!(await grokRoutinePlatformRepository.claimWake(now, new Date(now.getTime() - window)))) return { status: "queued", error: null };
      }
      const payload: GrokPlatformPayload = { date: ukDateString(now), pending };
      const { httpStatus } = await sendSigned(url, decrypt(row.encryptedSecret), payload, sender, now);
      const ok = httpStatus >= 200 && httpStatus < 300;
      const error = ok ? null : `Grok answered HTTP ${httpStatus}`;
      await grokRoutinePlatformRepository.recordTrigger(ok ? "sent" : "failed", error, now);
      return { status: ok ? "sent" : "failed", error };
    } catch (err) {
      const error = safeError(err);
      try {
        await grokRoutinePlatformRepository.recordTrigger("failed", error, now);
      } catch (recordErr) {
        console.error("[grok-routine] could not record the platform failure:", recordErr instanceof Error ? recordErr.message : "unknown error");
      }
      return { status: "failed", error };
    }
  },
};
