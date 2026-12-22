// Links to the Agent brief. Dependency-free on purpose, so any feature (the Daily Brief, the admin dashboard) can use them
// without importing another feature.

export const AGENT_BRIEF_BASE_PATH = "/agency/daily-brief/agents";

/** The brief page of a person, with the day in the query string (today is the default and is left out). */
export function agentBriefPath(userId: string, day: "today" | "yesterday" = "today"): string {
  return `${AGENT_BRIEF_BASE_PATH}/${encodeURIComponent(userId)}${day === "yesterday" ? "?day=yesterday" : ""}`;
}
