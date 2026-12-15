import { z } from "zod";
import { ACTIVITY_CATEGORIES, ACTIVITY_MAX_PAGE_SIZE, ACTIVITY_PAGE_SIZE } from "@shared/activity-log/activity-log.contract";
import type { ActivityListQuery } from "./activity-log.types";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Dates must look like 2026-12-15");

const queryShape = z.object({
  orgId: z.string().uuid("Unknown agency").optional(),
  from: day.optional(),
  to: day.optional(),
  action: z.string().min(1).max(60).optional(),
  category: z.enum(ACTIVITY_CATEGORIES, { errorMap: () => ({ message: "Unknown category" }) }).optional(),
  actorId: z.string().min(1).max(100).optional(),
  entityType: z.string().min(1).max(40).optional(),
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(ACTIVITY_MAX_PAGE_SIZE).default(ACTIVITY_PAGE_SIZE),
});

export const listActivityValidator = z.object({ query: queryShape });

export const optionsActivityValidator = z.object({ query: z.object({ orgId: z.string().uuid("Unknown agency").optional() }) });

/** validate() accepts or refuses but does not write parsed values back, so the controller parses again with this. */
export function parseListQuery(query: unknown): ActivityListQuery {
  return queryShape.parse(query);
}
