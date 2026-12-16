import type { CommunityAdminStatus, CommunitySettableStatus } from "../types";

export function adminStatusLabel(status: CommunityAdminStatus): string {
  if (status === "hidden") return "Hidden";
  if (status === "withdrawn") return "Withdrawn";
  return "Active";
}

/** What the Hide / Unhide button sets: active -> hidden, hidden -> active, withdrawn -> nothing (the scraper withdrew it). */
export function nextAdminStatus(status: CommunityAdminStatus): CommunitySettableStatus | null {
  if (status === "active") return "hidden";
  if (status === "hidden") return "active";
  return null;
}
