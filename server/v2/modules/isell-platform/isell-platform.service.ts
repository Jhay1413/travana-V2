import { ISELL_ERROR_CODES } from "@shared/isell-check/isell-check.contract";
import { ISELL_PLATFORM_LIMITS, type IsellPauseReason } from "@shared/isell-check/isell-settings.contract";
import { AppError } from "../../utils/error-handler";
import { ukDateString } from "../../utils/london-dates";
import { billingLockService } from "../billing/billing-lock.service";
import { isellCheckRepository } from "../isell-check/isell-check.repository";
import { isellCheckRequestRepository } from "../isell-check/isell-check-request.repository";
import { isellCheckService } from "../isell-check/isell-check.service";
import { parseIsellCheck } from "../isell-check/isell-check.validator";
import { isellSettingsRepository } from "../isell-settings/isell-settings.repository";
import { isellSettingsService } from "../isell-settings/isell-settings.service";
import { pickPlatformJobs, type PlatformJobsResult } from "./isell-platform.jobs";
import type { PlatformProblemInput, PlatformProblemResult, PlatformSubmitItem, PlatformSubmitItemResult, PlatformToken } from "./isell-platform.types";

/** Rows read (already capped per agency in SQL, round-robin ordered) before the final fair pick of 200. */
const READ_LIMIT = 2_000;

/**
 * The platform Grok Bot's operations. The bot's token has NO agency: every job names its agency through the server
 * (job id -> request -> agency), so what the bot sends can only ever land on the agency the job belongs to, and only when
 * the HAY reference it read is the job's own. No customer data is ever returned; no iSell password exists here.
 */
export const isellPlatformService = {
  /**
   * The open jobs of every platform-mode agency that is connected, not paused, not billing-locked, on a plan with the
   * feature and under its daily cap (live, upcoming bookings only). Grouped by agency (so the bot logs in once per agency),
   * at most 200 jobs, chosen by fair round robin across agencies.
   */
  async listJobs(now: Date = new Date()): Promise<PlatformJobsResult> {
    const today = ukDateString(now);
    // The per-agency cap and the daily cap are applied in SQL (row_number per agency), so the rows read are fair across agencies.
    const rows = await isellCheckRequestRepository.listPlatformOpen(today, READ_LIMIT, ISELL_PLATFORM_LIMITS.jobsMax);
    const orgIds = Array.from(new Set(rows.map((r) => r.orgId)));
    const checksToday = await isellCheckRepository.countReceivedOnDay(orgIds, today);
    return pickPlatformJobs(rows, checksToday, ISELL_PLATFORM_LIMITS.jobsMax);
  },

  /**
   * Stores the checks the bot read, one per job. For each: the job must exist and be open, its agency must be on the
   * platform mode and ready (connected, not paused, plan, not billing-locked), and the HAY reference in the payload must
   * equal the job's own. Then the agency's normal pipeline runs unchanged (validation, personal data dropped, stale guard,
   * payments top-up). One bad job never fails the others.
   */
  async submitChecks(token: PlatformToken, items: PlatformSubmitItem[], now: Date = new Date()): Promise<PlatformSubmitItemResult[]> {
    if (items.length === 0 || items.length > ISELL_PLATFORM_LIMITS.jobsMax) {
      throw new AppError(`Send 1 to ${ISELL_PLATFORM_LIMITS.jobsMax} checks per call`, 400, true, ISELL_ERROR_CODES.invalid);
    }
    const results: PlatformSubmitItemResult[] = [];
    for (const item of items) {
      // Sequential on purpose: two items for one booking must meet the stale guard in order.
      results.push(await this.submitOne(token, item, now));
    }
    return results;
  },

  async submitOne(token: PlatformToken, item: PlatformSubmitItem, now: Date): Promise<PlatformSubmitItemResult> {
    const jobId = item.job_id;
    const job = typeof jobId === "string" && jobId.length > 0 && jobId.length <= 64 ? await findJobSafely(jobId) : null;
    if (!job) return { job_id: String(jobId ?? ""), isell_reference: null, status: "unknown_job" };
    if (job.fulfilledAt || job.expiredAt) return { job_id: jobId, isell_reference: job.haysRef, status: "job_closed" };

    const parsed = parseIsellCheck(item.booking);
    const sentRef = parsed.ok ? parsed.data.haysRef : parsed.ref;
    // The HAY reference the bot read must be the one this job asked for: a job is never a licence to write another booking.
    if (sentRef !== null && sentRef !== job.haysRef) return { job_id: jobId, isell_reference: sentRef, status: "hay_mismatch" };
    if (!parsed.ok) return { job_id: jobId, isell_reference: job.haysRef, status: "invalid", errors: parsed.errors };

    const notReady = await this.notReadyReason(job.orgId);
    if (notReady) return { job_id: jobId, isell_reference: job.haysRef, status: "agency_not_ready", reason: notReady };
    // The daily cap holds for writes too, not only for the list: a bot that ignores its list cannot exceed it.
    if (await this.overDailyCap(job.orgId, now)) return { job_id: jobId, isell_reference: job.haysRef, status: "agency_not_ready", reason: "daily_cap" };

    try {
      const stored = await isellCheckService.submit(job.orgId, token.id, parsed.data);
      return { job_id: jobId, isell_reference: job.haysRef, status: stored.status, flags: stored.serverFlags };
    } catch (err) {
      if (err instanceof AppError) {
        if (err.code === ISELL_ERROR_CODES.stale) return { job_id: jobId, isell_reference: job.haysRef, status: "stale" };
        if (err.code === ISELL_ERROR_CODES.unmatched) return { job_id: jobId, isell_reference: job.haysRef, status: "unmatched" };
        if (err.code === ISELL_ERROR_CODES.ambiguous) return { job_id: jobId, isell_reference: job.haysRef, status: "ambiguous" };
      }
      console.error("[isell-platform] a check could not be stored:", err instanceof Error ? err.message : "unknown error");
      return { job_id: jobId, isell_reference: job.haysRef, status: "error" };
    }
  },

  /** The agency already had its daily cap of checks stored today (London). */
  async overDailyCap(orgId: string, now: Date): Promise<boolean> {
    const [settings, counts] = await Promise.all([isellSettingsRepository.findByOrg(orgId), isellCheckRepository.countReceivedOnDay([orgId], ukDateString(now))]);
    return (counts.get(orgId) ?? 0) >= (settings?.dailyCap ?? ISELL_PLATFORM_LIMITS.defaultDailyCap);
  },

  /** Why the platform bot may not store a check for this agency now, or null when it may. */
  async notReadyReason(orgId: string): Promise<string | null> {
    const readiness = await isellSettingsService.platformReadiness(orgId);
    if (readiness !== "ready") return readiness;
    return (await billingLockService.getLock(orgId)) ? "billing_locked" : null;
  },

  /**
   * The bot could not read an agency (login code asked, login refused, captcha, or the wrong agency's account opened).
   * Pauses that agency, tells its owners and the Super Admins, and for "wrong_agency" also gives up on the job. The agency
   * is named by job id or by vault label.
   */
  async reportProblem(token: PlatformToken, input: PlatformProblemInput, now: Date = new Date()): Promise<PlatformProblemResult> {
    if (!input.job_id === !input.vault_label) throw new AppError("Send either job_id or vault_label", 400, true, ISELL_ERROR_CODES.invalid);
    let orgId: string | null = null;
    let jobId: string | null = null;
    if (input.job_id) {
      const job = await findJobSafely(input.job_id);
      if (job) {
        orgId = job.orgId;
        jobId = job.id;
      }
    } else if (input.vault_label) {
      orgId = await isellSettingsService.findOrgByVaultLabel(input.vault_label);
    }
    if (!orgId) throw new AppError("No agency found for this job or vault label", 404, true, ISELL_ERROR_CODES.unmatched);

    // A wrong-agency login is a bad login as far as the agency's status goes (its entry opens someone else's account).
    const reason: IsellPauseReason = input.problem === "wrong_agency" ? "bad_login" : input.problem;
    await isellSettingsService.pause(orgId, reason, { kind: "bot", tokenId: token.id }, now, { problem: input.problem });
    // The job whose login opened the wrong account is failed: the bot never read it.
    const jobClosed = input.problem === "wrong_agency" && jobId ? await isellCheckRequestRepository.expireOpenById(jobId) : false;

    const settings = await isellSettingsRepository.findByOrg(orgId);
    const org = await isellSettingsRepository.findOrgName(orgId);
    return { status: "paused", agency: { name: org?.name ?? "", vault_label: settings?.vaultLabel ?? null }, reason: input.problem, job_closed: jobClosed };
  },
};

/** A job id that is not even a UUID is simply "unknown": the lookup never sees a malformed value. */
async function findJobSafely(id: string): ReturnType<typeof isellCheckRequestRepository.findJobById> {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? isellCheckRequestRepository.findJobById(id) : null;
}
