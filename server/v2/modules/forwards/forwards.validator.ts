import { z } from "zod";

const month = z
  .string({ required_error: "month is required", invalid_type_error: "month must be a string" })
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "month must be YYYY-MM");

export const upcomingQueryValidator = z.object({
  query: z.object({
    days: z.coerce
      .number({ invalid_type_error: "days must be a number" })
      .int("days must be a whole number")
      .min(1, "days must be between 1 and 60")
      .max(60, "days must be between 1 and 60")
      .optional(),
  }),
});

export const monthParamValidator = z.object({
  params: z.object({ month }),
});

export type UpcomingQuery = { days?: string | number };
