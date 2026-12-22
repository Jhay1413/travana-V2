import { AppError } from "../../utils/error-handler";
import { planRepository } from "./plan.repository";
import type { Plan } from "@shared/schema";

/**
 * The plans table is the source of truth for plan codes (no static enum).
 * 400 for a code that does not exist, 422 for an archived plan (it keeps its subscribers but takes no new ones).
 */
export async function requireAssignablePlan(code: string): Promise<Plan> {
  const plan = await planRepository.findByCode(code);
  if (!plan) throw new AppError(`Unknown plan "${code}"`, 400);
  if (!plan.isActive) throw new AppError(`Plan "${code}" is archived and cannot be assigned`, 422);
  return plan;
}
