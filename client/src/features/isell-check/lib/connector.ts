// What the owner needs to put into Grok Bot (pure, so the wording is tested).

export const MCP_PATH = "/api/v2/isell/mcp";
export const REST_BASE_PATH = "/api/v2/isell";

/** The connector address: Grok adds it as a Remote HTTPS connector. */
export function mcpUrl(origin: string): string {
  return `${origin.replace(/\/+$/, "")}${MCP_PATH}`;
}

/** The plain REST base (POST /checks, POST /checks/batch, GET /checks/:ref, GET /pending-checks). */
export function restBaseUrl(origin: string): string {
  return `${origin.replace(/\/+$/, "")}${REST_BASE_PATH}`;
}

export const AUTH_HEADER_NAME = "Authorization";
/** The header value pattern with a placeholder, never a real token. */
export const AUTH_HEADER_VALUE = "Bearer <token>";

/** Short setup steps shown on the card. */
export function setupSteps(origin: string): string[] {
  return [
    "Create a token below and copy it. It is shown once.",
    `In Grok Bot, add a Remote HTTPS connector with the MCP address ${mcpUrl(origin)} and the header ${AUTH_HEADER_NAME}: ${AUTH_HEADER_VALUE}.`,
    "Create a routine triggered by the webhook below. It calls list_pending_checks, reads only the Overview tab of each booking in iSell (read only, no other tabs), then calls submit_booking_checks_batch.",
    "If the trigger cannot carry data, schedule the same routine daily instead. list_pending_checks always has the current list.",
    "Tell Grok that flags and the deposit method must never include names, dates of birth, email addresses or phone numbers.",
  ];
}

/** Client-side hint only (the server decides): the webhook must be an https address. */
export function webhookUrlProblem(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith("https://")) return "The webhook URL must start with https://";
  try {
    new URL(trimmed);
  } catch {
    return "That is not a valid URL";
  }
  return null;
}

/** A short line for the routine's last send: "Last sent 18 Dec, ok" / "failed: ...". */
export function routineStatusText(config: { lastStatus: string | null; lastError: string | null; lastTriggeredAt: string | null }, formatStamp: (iso: string) => string): string {
  if (!config.lastTriggeredAt || !config.lastStatus) return "Not sent yet";
  const when = formatStamp(config.lastTriggeredAt);
  if (config.lastStatus === "sent") return when ? `Last sent ${when}` : "Last sent";
  return `Last attempt ${when || "recently"} failed${config.lastError ? `: ${config.lastError}` : ""}`;
}

/** Revoked tokens last in the list, then newest first. */
export function sortTokens<T extends { revokedAt: string | null; createdAt: string }>(tokens: T[]): T[] {
  return [...tokens].sort((a, b) => {
    if ((a.revokedAt === null) !== (b.revokedAt === null)) return a.revokedAt === null ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
}
