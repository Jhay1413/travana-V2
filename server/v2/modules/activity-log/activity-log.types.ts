import type { ActivityAction } from "@shared/activity-log/activity-log.contract";

/** Who did it and where: the parts of a request scope the log needs. `Scope` fits this shape. */
export interface ActivityContext {
  /** The agency the action belongs to; null or "" means none (a platform admin outside any agency, an unknown sign-in). */
  orgId: string | null;
  userId?: string | null;
  /** True when a platform admin acted inside the agency through impersonation. */
  impersonating?: boolean;
  /** Overrides taken from the request (sign-in/out run outside the v2 routes, so they pass these explicitly). */
  ipAddress?: string | null;
  userAgent?: string | null;
}

/** What happened. Ids, labels, channel names and counts only: never a password, token or message body. */
export interface ActivityEntry {
  action: ActivityAction;
  entityType?: string | null;
  entityId?: string | null;
  entityLabel?: string | null;
  /** One short human sentence, e.g. "Created the client Jane Smith". */
  summary?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface ActivityInsert {
  orgId: string | null;
  actorUserId: string | null;
  actorName: string | null;
  impersonatedBy: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  entityLabel: string | null;
  summary: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
}

/** Filters as the repository applies them (days already turned into UTC instants). */
export interface ActivityListFilters {
  /** null = every agency (platform admin); a string = that agency only. */
  orgId: string | null;
  from: Date | null;
  /** Exclusive. */
  to: Date | null;
  actions: string[] | null;
  actorId: string | null;
  entityType: string | null;
  q: string | null;
  limit: number;
  offset: number;
}

export interface ActivityListRow {
  id: string;
  orgId: string | null;
  orgName: string | null;
  actorUserId: string | null;
  actorName: string | null;
  impersonatedBy: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  entityLabel: string | null;
  summary: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
}

/** The parsed list query from the validator. */
export interface ActivityListQuery {
  orgId?: string;
  from?: string;
  to?: string;
  action?: string;
  category?: string;
  actorId?: string;
  entityType?: string;
  q?: string;
  page: number;
  pageSize: number;
}
