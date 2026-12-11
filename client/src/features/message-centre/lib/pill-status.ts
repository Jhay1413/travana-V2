import type { TemplateStatus } from "../types";

/** Everything a status pill can show: the template statuses plus an approved template with an unsent edit. */
export type PillStatus = TemplateStatus | "changes_not_sent";

export interface PillInfo {
  label: string;
  bg: string;
  fg: string;
}

export const PILL_INFO: Record<PillStatus, PillInfo> = {
  approved: { label: "Approved", bg: "#D1FAE5", fg: "#047857" },
  pending: { label: "Waiting for Meta", bg: "#E0E7FF", fg: "#1E3A8A" },
  rejected: { label: "Rejected", bg: "#FEE2E2", fg: "#B91C1C" },
  draft: { label: "Draft", bg: "#F1F4F8", fg: "#4B5563" },
  paused: { label: "Paused", bg: "#FEF3C7", fg: "#B45309" },
  disabled: { label: "Disabled", bg: "#E5E7EB", fg: "#4B5563" },
  changes_not_sent: { label: "Changes not sent", bg: "#FEF3C7", fg: "#92400E" },
};

export function pillLabel(status: PillStatus): string {
  return PILL_INFO[status].label;
}
