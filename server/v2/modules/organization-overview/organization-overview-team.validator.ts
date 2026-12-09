import { z } from "zod";
import { getStatsValidator } from "./organization-overview.validator";

const branchIdQuery = z.string().uuid("Invalid branchId").optional();

export const headlineValidator = getStatsValidator;
export const teamSalesValidator = getStatsValidator;
export const teamSalesExportValidator = getStatsValidator;

export const profitTrendValidator = z.object({
  query: z.object({
    branchId: branchIdQuery,
    months: z
      .string()
      .regex(/^\d{1,2}$/, "months must be a whole number")
      .refine((v) => Number(v) >= 1 && Number(v) <= 12, "months must be between 1 and 12")
      .optional(),
  }),
});

export const teamActivityValidator = z.object({
  query: z.object({
    branchId: branchIdQuery,
    period: z.enum(["today", "week", "month"]),
  }),
});

export type ProfitTrendQuery = z.infer<typeof profitTrendValidator>["query"];
export type TeamActivityQuery = z.infer<typeof teamActivityValidator>["query"];
