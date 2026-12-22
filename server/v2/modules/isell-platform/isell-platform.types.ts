import type { IsellFieldError } from "@shared/isell-check/isell-check.contract";
import type { IsellPlatformProblem } from "@shared/isell-check/isell-settings.contract";

/** The platform bot's token as the tools see it: the token id only. It carries no agency. */
export interface PlatformToken {
  id: string;
}

/**
 * Per job result of submit_platform_checks. created / updated / stale / unmatched / ambiguous / invalid are the batch
 * statuses; the others say why a job was not accepted at all.
 */
export type PlatformSubmitStatus =
  | "created"
  | "updated"
  | "stale"
  | "unmatched"
  | "ambiguous"
  | "invalid"
  | "unknown_job"
  | "job_closed"
  | "hay_mismatch"
  | "agency_not_ready"
  | "error";

export interface PlatformSubmitItemResult {
  job_id: string;
  isell_reference: string | null;
  status: PlatformSubmitStatus;
  /** Server flags of a stored check (codes only). */
  flags?: string[];
  errors?: IsellFieldError[];
  /** Only for agency_not_ready: not_platform | not_connected | paused | plan_disabled | billing_locked. */
  reason?: string;
}

export interface PlatformSubmitItem {
  job_id: string;
  booking: unknown;
}

export interface PlatformProblemInput {
  job_id?: string;
  vault_label?: string;
  problem: IsellPlatformProblem;
}

export interface PlatformProblemResult {
  status: "paused";
  agency: { name: string; vault_label: string | null };
  reason: string;
  job_closed: boolean;
}
