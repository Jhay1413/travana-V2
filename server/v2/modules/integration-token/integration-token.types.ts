import type { IntegrationTokenKind } from "@shared/schema";

/** A token as the owner sees it in the list: never the secret, never the hash. */
export interface IntegrationTokenSummary {
  id: string;
  kind: IntegrationTokenKind;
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

/** Who a Bearer token belongs to, as the middleware needs it. orgId is null for the platform token only. */
export interface AuthenticatedIntegrationToken {
  id: string;
  orgId: string | null;
  kind: IntegrationTokenKind;
}

/** A token row joined with its agency's active flag (null for the platform token: it has no agency). */
export interface IntegrationTokenLookup {
  id: string;
  orgId: string | null;
  kind: string;
  tokenHash: string;
  revokedAt: Date | null;
  orgIsActive: boolean | null;
}
