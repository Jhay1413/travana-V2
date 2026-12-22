import {
  ACTIVITY_ACTIONS,
  ACTIVITY_LOG_RETENTION_DAYS,
  activityActionCategory,
  activityActionLabel,
  activityActionsInCategory,
  isActivityAction,
  type ActivityAction,
  type ActivityCategory,
  type ActivityLogItem,
  type ActivityLogOptions,
  type ActivityLogPage,
} from "@shared/activity-log/activity-log.contract";
import { afterCommit } from "../../config/database";
import { AppError } from "../../utils/error-handler";
import { londonMidnight } from "../../utils/uk-time";
import { ukAddDays } from "../../utils/london-dates";
import { maskEmail } from "../../utils/mask-email";
import type { Scope } from "../../utils/scope";
import { activityLogRepository } from "./activity-log.repository";
import { currentActivityRequest } from "./activity-log.request-context";
import type {
  ActivityContext,
  ActivityEntry,
  ActivityInsert,
  ActivityListFilters,
  ActivityListQuery,
  ActivityListRow,
} from "./activity-log.types";

const MAX_TEXT = 300;
const MAX_METADATA_STRING = 200;
const MAX_NAME_CACHE = 500;

/** Keys that could carry a secret or the text of a message are dropped from metadata, whatever a caller passes. */
const FORBIDDEN_KEY = /pass|token|secret|authorization|cookie|body|html|content|^text$|^message$/i;

function clip(value: string | null | undefined, max: number): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

/** Plain JSON only (strings clipped, no secrets-looking keys, no nested depth beyond two levels). Returns null when empty. */
export function sanitizeMetadata(input: Record<string, unknown> | null | undefined, depth = 0): Record<string, unknown> | null {
  if (!input) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (FORBIDDEN_KEY.test(key) || value === undefined || typeof value === "function") continue;
    if (value === null || typeof value === "number" || typeof value === "boolean") out[key] = value;
    else if (typeof value === "string") out[key] = clip(value, MAX_METADATA_STRING);
    else if (value instanceof Date) out[key] = value.toISOString();
    else if (Array.isArray(value)) out[key] = value.slice(0, 20).map((v) => (typeof v === "string" ? clip(v, MAX_METADATA_STRING) : typeof v === "number" || typeof v === "boolean" ? v : null));
    else if (typeof value === "object" && depth < 1) out[key] = sanitizeMetadata(value as Record<string, unknown>, depth + 1);
  }
  return Object.keys(out).length > 0 ? out : null;
}

// The typed email of an unknown sign-in is never stored whole (see utils/mask-email).
export { maskEmail };

const FAILED_SIGN_IN_WINDOW_MS = 60_000;
const MAX_FAILED_SIGN_IN_KEYS = 5000;
/** IP + email -> when a failed sign-in was last logged. In memory: a restart only means one extra row. */
const lastFailedSignIn = new Map<string, number>();

/** True when this IP + email has not been logged as a failed sign-in in the last minute (and notes it now). */
function shouldLogFailedSignIn(ipAddress: string | null, email: string, now: number = Date.now()): boolean {
  const key = `${ipAddress ?? "-"}|${email.trim().toLowerCase()}`;
  const last = lastFailedSignIn.get(key);
  if (last !== undefined && now - last < FAILED_SIGN_IN_WINDOW_MS) return false;
  if (lastFailedSignIn.size >= MAX_FAILED_SIGN_IN_KEYS) {
    for (const [k, t] of lastFailedSignIn) if (now - t >= FAILED_SIGN_IN_WINDOW_MS) lastFailedSignIn.delete(k);
    if (lastFailedSignIn.size >= MAX_FAILED_SIGN_IN_KEYS) lastFailedSignIn.clear();
  }
  lastFailedSignIn.set(key, now);
  return true;
}

/** Test hook: forgets the failed sign-ins seen so far. */
export function resetFailedSignInDedupe(): void {
  lastFailedSignIn.clear();
}

const nameCache = new Map<string, string>();

async function actorNameOf(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const cached = nameCache.get(userId);
  if (cached) return cached;
  const name = await activityLogRepository.findUserName(userId);
  if (name) {
    if (nameCache.size >= MAX_NAME_CACHE) nameCache.clear();
    nameCache.set(userId, name);
  }
  return name;
}

async function buildRow(ctx: ActivityContext, entry: ActivityEntry): Promise<ActivityInsert> {
  const info = currentActivityRequest();
  // A caller that only had an org id and a user id does not know about impersonation: the request it runs in does.
  const impersonating = (ctx.impersonating ?? info?.superAdminActing ?? false) && Boolean(ctx.userId);
  return {
    orgId: ctx.orgId || null,
    actorUserId: ctx.userId ?? null,
    actorName: await actorNameOf(ctx.userId ?? null),
    impersonatedBy: impersonating ? (ctx.userId ?? null) : null,
    action: entry.action,
    entityType: clip(entry.entityType, 40),
    entityId: clip(entry.entityId, 100),
    entityLabel: clip(entry.entityLabel, MAX_TEXT),
    summary: clip(entry.summary, MAX_TEXT),
    metadata: sanitizeMetadata(entry.metadata),
    ipAddress: clip(ctx.ipAddress ?? info?.ipAddress ?? null, 64),
    userAgent: clip(ctx.userAgent ?? info?.userAgent ?? null, 300),
  };
}

function toItem(row: ActivityListRow): ActivityLogItem {
  return {
    id: row.id,
    orgId: row.orgId,
    orgName: row.orgName,
    actorUserId: row.actorUserId,
    actorName: row.actorName,
    impersonated: Boolean(row.impersonatedBy),
    action: row.action,
    category: activityActionCategory(row.action),
    label: activityActionLabel(row.action),
    entityType: row.entityType,
    entityId: row.entityId,
    entityLabel: row.entityLabel,
    summary: row.summary,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
  };
}

type ReadScope = Pick<Scope, "orgId" | "orgRole" | "orgRoles" | "impersonating">;

/** A platform admin outside any agency sees every agency; everyone else is held to their own (fail-closed without one). */
function resolveReadOrg(scope: ReadScope, requestedOrgId: string | undefined): string | null {
  const isPlatform = scope.orgRole === "platform_admin" && !scope.impersonating;
  if (isPlatform) return requestedOrgId ?? null;
  const roles = scope.orgRoles?.length ? scope.orgRoles : [scope.orgRole];
  if (!roles.includes("org_admin")) throw new AppError("You do not have permission to view the audit log", 403);
  if (!scope.orgId) throw new AppError("No organisation context", 403);
  return scope.orgId;
}

function dayRange(from: string | undefined, to: string | undefined): { from: Date | null; to: Date | null } {
  return {
    from: from ? londonMidnight(from) : null,
    to: to ? ukAddDays(londonMidnight(to), 1) : null,
  };
}

function actionFilter(action: string | undefined, category: string | undefined): string[] | null {
  if (action) {
    if (!isActivityAction(action)) throw new AppError("Unknown action", 400);
    return [action];
  }
  if (category) {
    const known = new Set<string>(Object.values(ACTIVITY_ACTIONS).map((a) => a.category));
    if (!known.has(category)) throw new AppError("Unknown category", 400);
    return activityActionsInCategory(category as ActivityCategory);
  }
  return null;
}

export const activityLogService = {
  /**
   * Writes one row and waits for it. Never throws: a failed log write is reported on the console and the caller carries on,
   * because the action it describes has already happened.
   */
  async write(ctx: ActivityContext, entry: ActivityEntry): Promise<void> {
    try {
      await activityLogRepository.insert(await buildRow(ctx, entry));
    } catch (err) {
      console.error("[activity-log] write failed:", err);
    }
  },

  /** Fire-and-forget: queues the write and returns at once, so the request never waits on the log. Never throws. */
  record(ctx: ActivityContext, entry: ActivityEntry): void {
    // Inside a database transaction the row is written after it commits (never joins it, never describes undone work).
    afterCommit(() => void activityLogService.write(ctx, entry));
  },

  /**
   * The one-liner for service hooks: an action on a named thing. Summary is "<action label>: <entity label>".
   * Does nothing when nobody is acting (an internal call with a trusted scope), so system work is never logged as a person.
   */
  recordEntity(
    ctx: ActivityContext,
    action: ActivityAction,
    entity: { type: string; id?: string | null; label?: string | null },
    extra: { summary?: string; metadata?: Record<string, unknown> | null } = {},
  ): void {
    if (!ctx.userId) return;
    const label = clip(entity.label, 120);
    activityLogService.record(ctx, {
      action,
      entityType: entity.type,
      entityId: entity.id ?? null,
      entityLabel: label,
      summary: extra.summary ?? (label ? `${activityActionLabel(action)}: ${label}` : activityActionLabel(action)),
      metadata: extra.metadata ?? null,
    });
  },

  /**
   * For services that were never handed a scope: takes who is acting, the agency, the IP and the browser from the request
   * being served. `orgId` overrides the agency (a platform admin editing another agency). Does nothing outside a request.
   */
  recordFromRequest(entry: ActivityEntry, overrides: { orgId?: string | null } = {}): void {
    const ambient = currentActivityRequest();
    if (!ambient?.userId) return;
    activityLogService.record(
      { orgId: overrides.orgId !== undefined ? overrides.orgId : ambient.orgId, userId: ambient.userId, impersonating: ambient.superAdminActing },
      entry,
    );
  },

  /** Several rows from one request (a bulk reassign), written in one insert. Fire-and-forget. Never throws. */
  recordMany(ctx: ActivityContext, entries: ActivityEntry[]): void {
    if (entries.length === 0) return;
    void (async () => {
      try {
        const rows = await Promise.all(entries.map((e) => buildRow(ctx, e)));
        await activityLogRepository.insertMany(rows);
      } catch (err) {
        console.error("[activity-log] write failed:", err);
      }
    })();
  },

  /**
   * Wrong password or unknown email. A known user is logged against each of their agencies; an unknown email once, with no agency and a masked address.
   * At most one entry per IP + email per minute (a password-guessing run would otherwise flood the log).
   * `knownUserId`: the sign-in handler already looked the account up, so pass its id (null = no such account) to skip a second lookup;
   * leave it undefined and the user is looked up by email.
   */
  async recordFailedSignIn(
    email: string,
    info: { ipAddress: string | null; userAgent: string | null },
    knownUserId?: string | null,
  ): Promise<void> {
    try {
      if (!shouldLogFailedSignIn(info.ipAddress, email)) return;
      const userId = knownUserId !== undefined ? knownUserId : await activityLogRepository.findUserIdByEmail(email);
      const orgIds = userId ? await activityLogRepository.findUserOrgIds(userId) : [];
      const masked = maskEmail(email);
      const base: ActivityEntry = {
        action: "auth.sign_in_failed",
        entityType: "user",
        entityId: userId,
        entityLabel: masked,
        summary: userId ? "Wrong password" : "Sign-in with an email that has no account",
        metadata: { email: masked },
      };
      const targets: (string | null)[] = orgIds.length > 0 ? orgIds : [null];
      await Promise.all(targets.map((orgId) => activityLogService.write({ orgId, userId, ipAddress: info.ipAddress, userAgent: info.userAgent }, base)));
    } catch (err) {
      console.error("[activity-log] failed sign-in log failed:", err);
    }
  },

  /** Sign-out of a user whose agency is not on hand: looks up their home agency. */
  async recordSignOut(userId: string, info: { ipAddress: string | null; userAgent: string | null }): Promise<void> {
    try {
      const [orgId] = await activityLogRepository.findUserOrgIds(userId);
      await activityLogService.write({ orgId: orgId ?? null, userId, ...info }, { action: "auth.sign_out", entityType: "user", entityId: userId, summary: "Signed out" });
    } catch (err) {
      console.error("[activity-log] sign-out log failed:", err);
    }
  },

  async list(scope: ReadScope, query: ActivityListQuery): Promise<ActivityLogPage> {
    const orgId = resolveReadOrg(scope, query.orgId);
    const range = dayRange(query.from, query.to);
    const filters: ActivityListFilters = {
      orgId,
      from: range.from,
      to: range.to,
      actions: actionFilter(query.action, query.category),
      actorId: query.actorId ?? null,
      entityType: query.entityType ?? null,
      q: query.q?.trim() || null,
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
    };
    const [rows, total] = await Promise.all([activityLogRepository.list(filters), activityLogRepository.count(filters)]);
    return { items: rows.map(toItem), total, page: query.page, pageSize: query.pageSize };
  },

  async options(scope: ReadScope, requestedOrgId?: string): Promise<ActivityLogOptions> {
    const orgId = resolveReadOrg(scope, requestedOrgId);
    const [actors, entityTypes] = await Promise.all([activityLogRepository.distinctActors(orgId), activityLogRepository.distinctEntityTypes(orgId)]);
    return { actors, entityTypes };
  },

  /** Deletes everything older than the retention window (counted from `now`); returns how many rows went. */
  async purgeOlderThan(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - ACTIVITY_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    return activityLogRepository.deleteOlderThan(cutoff);
  },
};
