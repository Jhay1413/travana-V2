import { z } from "zod";
import { alertSettingsBodySchema, usageMonthQuerySchema } from "@shared/usage/usage.contract";

export const usageHistoryQuerySchema = z.object({
  query: z.object({
    months: z.coerce.number().int().min(1).max(24).default(6),
  }),
});

export const usageMonthSchema = z.object({ query: usageMonthQuerySchema });

export const usageMonthsSchema = z.object({
  query: z.object({ months: z.coerce.number().int().min(1).max(12).optional() }),
});

export const usageAlertSettingsSchema = z.object({ body: alertSettingsBodySchema });
