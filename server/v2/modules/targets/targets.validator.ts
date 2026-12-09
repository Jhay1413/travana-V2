import { z } from "zod";

const branchId = z.string().min(1, "Invalid branchId").optional();

const shopTargetItem = z.object({
  year: z.number({ invalid_type_error: "year must be a number" }),
  month: z.number({ invalid_type_error: "month must be a number" }),
  targetAmount: z.string({ invalid_type_error: "targetAmount must be a string" }),
});

const agentTargetItem = shopTargetItem.extend({
  userId: z.string().min(1, "User ID is required for agent targets."),
});

const targetsList = <T extends z.ZodTypeAny>(item: T) =>
  z
    .array(item, { required_error: "targets is required", invalid_type_error: "targets must be an array" })
    .min(1, "Targets array cannot be empty");

export const branchQueryValidator = z.object({
  query: z.object({ branchId }),
});

export const upsertShopTargetsValidator = z.object({
  query: z.object({ branchId }),
  body: z.object({ targets: targetsList(shopTargetItem), branchId }),
});

export const upsertAgentTargetsValidator = z.object({
  query: z.object({ branchId }),
  body: z.object({ targets: targetsList(agentTargetItem), branchId }),
});

// ─── Year view and redesign writes ───────────────────────────────────────

const MAX_MONTH_AMOUNT = 50_000_000;

const year = z.number({ invalid_type_error: "year must be a number" }).int().min(2000, "Invalid year").max(2100, "Invalid year");

const months = z
  .array(
    z.number({ invalid_type_error: "months must be numbers" }).int("Targets must be whole pounds").min(0, "Targets cannot be negative").max(MAX_MONTH_AMOUNT, "Target is too large"),
    { required_error: "months is required", invalid_type_error: "months must be an array" },
  )
  .length(12, "months must have 12 entries (January to December)");

export const yearQueryValidator = z.object({
  query: z.object({
    year: z.coerce.number({ invalid_type_error: "year must be a number" }).int().min(2000, "Invalid year").max(2100, "Invalid year"),
  }),
});

export const monthsBodyValidator = z.object({
  body: z.object({ year, months }),
});

export const overrideBodyValidator = z.object({
  params: z.object({ userId: z.string().min(1, "User ID is required") }),
  body: z.object({ year, months, note: z.string().max(500).nullable().optional() }),
});

export const revertOverrideValidator = z.object({
  params: z.object({ userId: z.string().min(1, "User ID is required") }),
  query: yearQueryValidator.shape.query,
});

export const allocationValidator = z.object({
  body: z
    .object({
      year,
      business: z.object({ months }).optional(),
      shops: z.array(z.object({ branchId: z.string().uuid("Invalid branchId"), months })).optional(),
      agents: z
        .array(z.object({ branchId: z.string().uuid("Invalid branchId"), userId: z.string().min(1), months }))
        .optional(),
    })
    .refine((b) => b.business || (b.shops && b.shops.length > 0) || (b.agents && b.agents.length > 0), {
      message: "Nothing to save",
    }),
});

// ─── Targets grid ────────────────────────────────────────────────────────

const MAX_PROFIT_MONTH = 50_000_000;

export const gridQueryValidator = z.object({
  query: yearQueryValidator.shape.query,
});

export const clearHandSetValidator = z.object({
  params: z.object({ userId: z.string().min(1, "User ID is required") }),
  query: z.object({
    year: yearQueryValidator.shape.query.shape.year,
    branchId: z.string().uuid("Invalid branchId"),
  }),
});

export const historyQueryValidator = z.object({
  query: z.object({
    limit: z.coerce.number({ invalid_type_error: "limit must be a number" }).int().min(1, "limit must be at least 1").max(50, "limit must be at most 50").default(6),
  }),
});

const bonusPercent = z
  .number({ invalid_type_error: "Bonus must be a number" })
  .min(0, "Bonus cannot be negative")
  .max(100, "Bonus cannot exceed 100")
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, "Bonus can have at most 2 decimals")
  .nullable()
  .optional();

export const gridRowBodyValidator = z.object({
  body: z
    .object({
      year,
      // Bookings targets are worked out from the profit target and cannot be saved.
      metric: z.literal("profit", { errorMap: () => ({ message: "Only profit targets can be set: the bookings target is worked out from the profit target" }) }),
      kind: z.enum(["shop", "agent", "homeworker"]),
      branchId: z.string().uuid("Invalid branchId"),
      userId: z.string().min(1, "User ID is required").optional(),
      months: z
        .array(
          z.number({ invalid_type_error: "months must be numbers" }).int("Targets must be whole numbers").min(0, "Targets cannot be negative"),
          { required_error: "months is required", invalid_type_error: "months must be an array" },
        )
        .length(12, "months must have 12 entries (January to December)"),
      stretchPercent: z
        .number({ required_error: "stretchPercent is required", invalid_type_error: "stretchPercent must be a number" })
        .int("Stretch must be a whole number")
        .min(0, "Stretch cannot be negative")
        .max(200, "Stretch cannot exceed 200"),
      bonusAtTarget: bonusPercent,
      bonusAtStretch: bonusPercent,
      note: z.string().trim().max(500, "Note must be 500 characters or fewer").nullable().optional(),
      // Shop rows only; omitted = unchanged.
      breakEven: z
        .array(
          z.number({ invalid_type_error: "breakEven must be numbers" }).int("Break-even must be whole pounds").min(0, "Break-even cannot be negative"),
          { invalid_type_error: "breakEven must be an array" },
        )
        .length(12, "breakEven must have 12 entries (January to December)")
        .optional(),
    })
    .superRefine((b, ctx) => {
      b.months.forEach((m, i) => {
        if (m > MAX_PROFIT_MONTH) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["months", i], message: "Target is too large" });
      });
      if (b.breakEven !== undefined) {
        b.breakEven.forEach((m, i) => {
          if (m > MAX_PROFIT_MONTH) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["breakEven", i], message: "Break-even is too large" });
        });
        if (b.kind !== "shop") ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["breakEven"], message: "Break-even applies to shops only" });
      }
      if (b.kind === "shop" && b.userId !== undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["userId"], message: "userId is not allowed for a shop row" });
      }
      if (b.kind !== "shop" && b.userId === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["userId"], message: "userId is required for this row" });
      }
      if (b.kind !== "homeworker" && (b.bonusAtTarget !== undefined || b.bonusAtStretch !== undefined)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["bonusAtTarget"], message: "Bonus applies to homeworker rows only" });
      }
      if (b.note !== undefined && b.kind !== "homeworker") {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["note"], message: "A note applies to homeworker profit targets only" });
      }
    }),
});
