// The iSell check wire types. The booking panel's payload is the server's contract itself (money in whole pence).
export type {
  BookingIsellChecksView,
  IsellCheckRequestResult,
  IsellBalanceStatus,
  IsellCheckView,
  IsellComparisonLine,
  IsellOverrideResult,
  IsellOverrideView,
  IsellRequestView,
} from "@shared/isell-check/isell-check.contract";

export type { IsellCredentialsView, IsellTestLoginResult } from "@shared/isell-check/isell-settings.contract";
export type { IsellReaderErrorCode } from "@shared/isell-check/isell-reader.contract";

/** What the owner or a Super Admin types. Sent once; never shown again. */
export interface IsellLoginInput {
  username: string;
  password: string;
}

/** One iSell receipt as the booking panel gets it (money in whole pence). Client-local until the shared contract carries it. */
export interface IsellReceiptView {
  id: string;
  date: string;
  method: string;
  totalPence: number;
  cardFeePence: number;
  unapportionedPence: number;
}

export interface IsellRefundView {
  id: string | null;
  date: string | null;
  method: string | null;
  amountPence: number | null;
}

/** The extra fields a "receipts" check carries beside the usual check fields. All optional: older checks have none. */
export interface IsellReceiptsExtras {
  source?: string;
  receipts?: IsellReceiptView[];
  refunds?: IsellRefundView[];
}

export type {
  AdminIsellPanel,
  IsellMode,
  IsellPauseReason,
  IsellPlatformStatus,
  OwnerIsellSettingsView,
  PlatformRoutineView,
} from "@shared/isell-check/isell-settings.contract";

/** A token as the owner sees it: never the secret, never the hash. */
export interface IntegrationTokenSummary {
  id: string;
  kind: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

/** The one reply that carries the full token (shown once, at creation). */
export interface CreatedIntegrationToken extends IntegrationTokenSummary {
  token: string;
}

export interface GrokRoutineConfig {
  /** The address is write-only like the secret: whether one is saved and a masked preview (host and last 4 characters). */
  hasUrl: boolean;
  urlPreview: string | null;
  enabled: boolean;
  /** Only whether a secret is stored: the secret itself is never sent to the browser. */
  hasSecret: boolean;
  lastTriggeredAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  pendingRequests: number;
  noReplyRequests: number;
}

/** What the owner types. `secret` and `webhook_url` are write-only: omit either to keep the stored one; null clears the address. */
export interface GrokRoutineInput {
  webhook_url?: string | null;
  secret?: string;
  enabled: boolean;
}

export interface GrokRoutineTestResult {
  ok: boolean;
  status: "not_configured" | "sent" | "failed" | "queued" | "reader";
  httpStatus: number | null;
  error: string | null;
}
