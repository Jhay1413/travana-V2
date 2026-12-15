import { z } from "zod";

const SCOPE = /^(agency|homeworkers|branch:[0-9a-fA-F-]{36})$/;

export const getBriefValidator = z.object({
  query: z.object({
    day: z.enum(["today", "yesterday"]).default("today"),
    scope: z.string().regex(SCOPE, "Invalid scope").default("agency"),
  }),
});

export const tickPointValidator = z.object({
  params: z.object({
    pointKey: z.string().regex(/^[A-Za-z0-9:_-]{1,100}$/, "Invalid point key"),
  }),
  body: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
    ticked: z.boolean(),
  }),
});

export type GetBriefQuery = z.infer<typeof getBriefValidator>["query"];
export type TickPointBody = z.infer<typeof tickPointValidator>["body"];
