// iSell booking check: WHO reads iSell for an agency (the shared contract of the server, the owner's card and the Super Admin
// panels). Nothing here ever carries an iSell password: the platform vault entry is referred to by its NAME only.

// "reader": Travana reads iSell itself with the agency's own login (see isell-reader.contract).
export const ISELL_MODES = ["off", "byo_grok", "platform", "reader"] as const;
export type IsellMode = (typeof ISELL_MODES)[number];

// "awaiting_confirm": LEGACY. The old Super Admin approval step is gone (a passing Test login connects at once); rows left in this
// state count as ready once a trading name is known, and the next successful read or Test login makes them connected.
export const ISELL_PLATFORM_STATUSES = ["not_connected", "awaiting_confirm", "connected", "paused"] as const;
export type IsellPlatformStatus = (typeof ISELL_PLATFORM_STATUSES)[number];

/**
 * Why an agency's checks are paused: iSell asked for a login code, refused the login, showed a captcha or locked the account,
 * the page layout changed (site_changed) or the login belongs to another agency (wrong_agency).
 */
export const ISELL_PAUSE_REASONS = ["needs_mfa", "bad_login", "captcha", "locked", "site_changed", "wrong_agency"] as const;
export type IsellPauseReason = (typeof ISELL_PAUSE_REASONS)[number];

/** What the platform Grok Bot can report about an agency's login (wrong_agency pauses it as a bad login too). */
export const ISELL_PLATFORM_PROBLEMS = ["needs_mfa", "bad_login", "captcha", "wrong_agency"] as const;
export type IsellPlatformProblem = (typeof ISELL_PLATFORM_PROBLEMS)[number];

export const ISELL_PLATFORM_LIMITS = {
  /** Checks one agency may have read per London day. */
  defaultDailyCap: 200,
  maxDailyCap: 1000,
  vaultLabelMax: 80,
  /** Jobs one list_platform_jobs / submit_platform_checks call carries. */
  jobsMax: 200,
  /** A manual "Check iSell now" wakes the platform Grok routine at most once in this many minutes, platform wide. */
  manualWakeDebounceMinutes: 2,
} as const;

export const ISELL_MODE_LABELS: Record<IsellMode, string> = {
  off: "Off",
  byo_grok: "Own Grok Bot",
  platform: "Travana platform Grok Bot",
  reader: "Travana iSell reader",
};

export const ISELL_PAUSE_LABELS: Record<IsellPauseReason, string> = {
  needs_mfa: "iSell asked for a login code",
  bad_login: "iSell refused the login",
  captcha: "iSell showed a captcha",
  locked: "iSell locked the login",
  site_changed: "iSell's pages changed",
  wrong_agency: "The iSell login belongs to another agency",
};

/** The text of the disabled "Check iSell now" button (and of the owner's card) while the platform cannot read iSell. */
export function pausedMessage(reason: IsellPauseReason | null): string {
  if (reason === "needs_mfa") return "iSell paused: Travana needs a login code — contact support";
  if (reason === "bad_login") return "iSell paused: the iSell login was refused — contact support";
  if (reason === "captcha") return "iSell paused: iSell showed a captcha — contact support";
  if (reason === "locked") return "iSell paused: the iSell login is locked — contact support";
  if (reason === "site_changed") return "iSell paused: iSell's pages changed and Travana can't read them — contact support";
  if (reason === "wrong_agency") return "iSell paused: the iSell login belongs to another agency — contact support";
  return "iSell paused — contact support";
}

export const NOT_CONNECTED_MESSAGE = "iSell isn't connected yet — Travana support will connect it once they have your login";
export const SEND_LOGIN_MESSAGE = "Send your iSell login to Travana support privately — never by chat or email in plain text.";
export const LOGIN_NEEDED_MESSAGE = "Save your iSell login on Integrations to switch on iSell checks";
export const PLAN_DISABLED_MESSAGE = "The iSell booking check is not included in your plan";

/** plans.features.isellCheck: a missing value counts as on (every plan has it unless a Super Admin switches it off). */
export function planAllowsIsell(features: Record<string, unknown> | null | undefined): boolean {
  return features?.isellCheck !== false;
}

/** The owner's read-only view of how iSell is read for the agency. */
export interface OwnerIsellSettingsView {
  /** The mode in force (the default derived from the agency's own Grok set-up when no one has chosen one). */
  mode: IsellMode;
  /** True when a Super Admin saved a mode; false = the derived default (the owner may still set up its own Grok Bot). */
  explicit: boolean;
  /** The agency still has its own Grok tokens or routine; they are inactive while the mode is not byo_grok. */
  ownGrokSetUp: boolean;
  platform: {
    status: IsellPlatformStatus;
    connectedAt: string | null;
    pausedReason: IsellPauseReason | null;
    pausedAt: string | null;
    dailyCap: number;
    checksToday: number;
    lastCheckAt: string | null;
  } | null;
}

/** What the Super Admin's iSell tab of one agency shows. */
export interface AdminIsellPanel {
  mode: IsellMode;
  explicit: boolean;
  platformStatus: IsellPlatformStatus;
  vaultLabel: string | null;
  pausedReason: IsellPauseReason | null;
  pausedAt: string | null;
  connectedAt: string | null;
  dailyCap: number;
  planAllows: boolean;
  /** The agency's own Grok set-up exists (a live token or an enabled routine). */
  ownGrokSetUp: boolean;
  /** Requests waiting for a check, checks stored today (London) and requests given up on in the last 30 days. */
  jobs: { open: number; checksToday: number; noReply: number };
  lastCheckAt: string | null;
}

/** Platform Grok Bot page: the routine setup (write-only address and secret, like the agency's own). */
export interface PlatformRoutineView {
  hasUrl: boolean;
  urlPreview: string | null;
  enabled: boolean;
  hasSecret: boolean;
  lastTriggeredAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  /** Open jobs of platform agencies waiting for the Grok Bot. */
  pendingJobs: number;
}

/**
 * What the credentials endpoints return. WRITE-ONLY: the username and password are never in any response, only a masked hint
 * of the username and the state of the connection.
 */
export interface IsellCredentialsView {
  hasCredentials: boolean;
  usernameHint: string | null;
  setAt: string | null;
  setBy: string | null;
  status: IsellPlatformStatus;
  pausedReason: IsellPauseReason | null;
  /** The iSell trading name seen at Test login. */
  tradingNameSeen: string | null;
  /** The trading name every check must match; unconfirmed until a Super Admin confirms it. */
  tradingNameExpected: string | null;
  tradingNameConfirmedAt: string | null;
  /** Who confirmed it: the person whose passing Test login learnt the name. */
  tradingNameConfirmedBy: string | null;
}

/** POST test-login: the credentials view plus how the test went (an error code from the reader taxonomy, or null on success). */
export interface IsellTestLoginResult extends IsellCredentialsView {
  ok: boolean;
  errorCode: string | null;
}
