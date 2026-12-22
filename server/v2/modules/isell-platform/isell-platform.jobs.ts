import type { IsellRequestReason } from "@shared/schema";
import type { PlatformJob } from "../isell-check/isell-check.types";

/** What the platform bot sees of one job: an id and a HAY reference. No customer data. */
export interface PlatformJobView {
  job_id: string;
  hays_ref: string;
  reason: IsellRequestReason;
  target_date: string;
}

/** One agency's jobs, grouped so the bot logs in once per agency. */
export interface PlatformAgencyJobs {
  agency: { name: string; vault_label: string };
  jobs: PlatformJobView[];
}

export interface PlatformJobsResult {
  total: number;
  agencies: PlatformAgencyJobs[];
}

/**
 * Chooses the jobs one list_platform_jobs call returns.
 *  1. The same (agency, HAY ref, reason, date) is asked once (two bookings sharing a ref are one job).
 *  2. An agency gets at most what is left of its daily cap (`dailyCap` minus the checks it already had today).
 *  3. Fair round robin: one job from each agency in turn (the agency that has waited longest first) until `max` jobs are
 *     chosen, so one big agency can never crowd the others out of a call.
 * The result is grouped by agency, agencies in the order their first job was chosen.
 */
export function pickPlatformJobs(rows: PlatformJob[], checksToday: ReadonlyMap<string, number>, max: number): PlatformJobsResult {
  const seen = new Set<string>();
  const queues = new Map<string, { name: string; vaultLabel: string; oldest: string; jobs: PlatformJob[] }>();
  for (const r of rows) {
    const key = `${r.orgId}|${r.haysRef}|${r.reason}|${r.targetDate}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const remaining = r.dailyCap - (checksToday.get(r.orgId) ?? 0);
    const q = queues.get(r.orgId) ?? { name: r.orgName, vaultLabel: r.vaultLabel, oldest: r.firstRequestedOn, jobs: [] };
    if (r.firstRequestedOn < q.oldest) q.oldest = r.firstRequestedOn;
    if (q.jobs.length < remaining) q.jobs.push(r);
    queues.set(r.orgId, q);
  }

  const order = Array.from(queues.entries())
    .filter(([, q]) => q.jobs.length > 0)
    .sort((a, b) => (a[1].oldest === b[1].oldest ? a[0].localeCompare(b[0]) : a[1].oldest.localeCompare(b[1].oldest)));

  const grouped = new Map<string, PlatformAgencyJobs>();
  let total = 0;
  for (let round = 0; total < max; round += 1) {
    let tookAny = false;
    for (const [orgId, q] of order) {
      if (total >= max) break;
      const job = q.jobs[round];
      if (!job) continue;
      tookAny = true;
      total += 1;
      let group = grouped.get(orgId);
      if (!group) {
        group = { agency: { name: q.name, vault_label: q.vaultLabel }, jobs: [] };
        grouped.set(orgId, group);
      }
      group.jobs.push({ job_id: job.id, hays_ref: job.haysRef, reason: job.reason, target_date: job.targetDate });
    }
    if (!tookAny) break;
  }
  return { total, agencies: Array.from(grouped.values()) };
}
