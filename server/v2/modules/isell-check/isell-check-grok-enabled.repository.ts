import { and, eq, exists, inArray, isNotNull, isNull, notExists, or, sql, type SQL } from "drizzle-orm";
import { db } from "../../config/database";
import { INTEGRATION_TOKEN_KIND_ISELL_CHECK, orgBillingAccount, orgGrokRoutine, orgIntegrationTokens, orgIsellSettings, organization, plans } from "@shared/schema";
import type { IsellPlatformStatus } from "@shared/isell-check/isell-settings.contract";
import type { PgColumn } from "drizzle-orm/pg-core";

// SQL conditions (database access, so they live in a repository) that decide WHO reads an agency's iSell and whether the
// agency may be asked at all. They are spliced into the selection and the request queries; `orgIdColumn` is the outer
// query's agency.

/**
 * Not billing-locked: no org_billing_account row that is Stripe-managed with a lock mark (the same rule as the billing
 * lock itself: a manual-mode agency is never locked). Checks pause while locked and resume on unlock; nothing expires.
 */
export function orgNotBillingLockedCond(orgIdColumn: PgColumn): SQL {
  return notExists(
    db
      .select({ one: orgBillingAccount.id })
      .from(orgBillingAccount)
      .where(and(eq(orgBillingAccount.orgId, orgIdColumn), eq(orgBillingAccount.billingMode, "stripe"), isNotNull(orgBillingAccount.lockedAt))),
  );
}

/** "This agency has set up Grok": at least one unrevoked iSell token, or an enabled routine. */
export function orgUsesGrokCond(orgIdColumn: PgColumn): SQL {
  return or(
    exists(
      db
        .select({ one: orgIntegrationTokens.id })
        .from(orgIntegrationTokens)
        .where(and(eq(orgIntegrationTokens.orgId, orgIdColumn), eq(orgIntegrationTokens.kind, INTEGRATION_TOKEN_KIND_ISELL_CHECK), isNull(orgIntegrationTokens.revokedAt))),
    ),
    exists(db.select({ one: orgGrokRoutine.orgId }).from(orgGrokRoutine).where(and(eq(orgGrokRoutine.orgId, orgIdColumn), eq(orgGrokRoutine.enabled, true)))),
  ) as SQL;
}

/**
 * The agency's own Grok Bot reads its iSell: it has set Grok up AND its mode is "byo_grok" (no saved mode counts as byo_grok,
 * the default for an agency that set Grok up before modes existed; a saved "off" or "platform" does not).
 */
export function orgByoGrokCond(orgIdColumn: PgColumn): SQL {
  return and(
    orgUsesGrokCond(orgIdColumn),
    or(
      notExists(db.select({ one: orgIsellSettings.orgId }).from(orgIsellSettings).where(eq(orgIsellSettings.orgId, orgIdColumn))),
      exists(db.select({ one: orgIsellSettings.orgId }).from(orgIsellSettings).where(and(eq(orgIsellSettings.orgId, orgIdColumn), eq(orgIsellSettings.mode, "byo_grok")))),
    ),
  ) as SQL;
}

/**
 * The agency's mode is "platform" and its platform status is one of `statuses` (connected = ready, paused = jobs wait).
 * `requireLabel` also demands the vault entry name: the platform bot cannot log in without it.
 */
export function orgPlatformCond(orgIdColumn: PgColumn, statuses: IsellPlatformStatus[], requireLabel = false): SQL {
  return exists(
    db
      .select({ one: orgIsellSettings.orgId })
      .from(orgIsellSettings)
      .where(
        and(
          eq(orgIsellSettings.orgId, orgIdColumn),
          eq(orgIsellSettings.mode, "platform"),
          inArray(orgIsellSettings.platformStatus, statuses),
          requireLabel ? isNotNull(orgIsellSettings.vaultLabel) : undefined,
        ),
      ),
  );
}

/**
 * Someone reads this agency's iSell for it: its own Grok Bot, or the platform bot once the agency is connected (a paused
 * agency still counts: its requests wait, they do not vanish).
 */
export function orgIsellActiveCond(orgIdColumn: PgColumn): SQL {
  return or(orgByoGrokCond(orgIdColumn), orgPlatformCond(orgIdColumn, ["connected", "paused"])) as SQL;
}

/** The agency's plan does not switch the iSell check off (plans.features.isellCheck = false). A missing key counts as on. */
export function orgPlanAllowsIsellCond(orgIdColumn: PgColumn): SQL {
  return notExists(
    db
      .select({ one: organization.id })
      .from(organization)
      .innerJoin(plans, eq(plans.code, organization.plan))
      .where(and(eq(organization.id, orgIdColumn), sql`${plans.features} ->> 'isellCheck' = 'false'`)),
  );
}

/**
 * The agency's mode is "reader" and its connection status is one of `statuses` (connected = ready, paused = requests wait).
 * `ready` also demands what a read needs: a saved login and the trading name a passing Test login learnt.
 */
export function orgReaderCond(orgIdColumn: PgColumn, statuses: IsellPlatformStatus[], ready = false): SQL {
  return exists(
    db
      .select({ one: orgIsellSettings.orgId })
      .from(orgIsellSettings)
      .where(
        and(
          eq(orgIsellSettings.orgId, orgIdColumn),
          eq(orgIsellSettings.mode, "reader"),
          inArray(orgIsellSettings.platformStatus, statuses),
          ready ? isNotNull(orgIsellSettings.usernameEnc) : undefined,
          ready ? isNotNull(orgIsellSettings.passwordEnc) : undefined,
          // A trading name learnt by a passing Test login (no Super Admin approval step).
          ready ? isNotNull(orgIsellSettings.tradingNameExpected) : undefined,
        ),
      ),
  );
}
