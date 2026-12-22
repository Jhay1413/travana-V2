import { AppError } from "../../utils/error-handler";
import { planRepository } from "./plan.repository";
import { toPublicPlan } from "./plan.mapper";
import { branchRepository } from "../branch/branch.repository";
import type { Tx } from "../branch/branch.repository";
import type { Plan } from "@shared/schema";
import type { PublicPlan } from "@shared/billing/plan.contract";

const FALLBACK_PLAN_CODE = "starter";

export const planService = {
  /**
   * The plans an agency can pick from: active and public, in sort order. The caller's own plan is always
   * included (even when archived or private) so a page can still show what they are on.
   */
  async list(orgId?: string): Promise<PublicPlan[]> {
    const rows = await planRepository.findActivePublic();
    if (orgId) {
      const own = await planRepository.findByOrg(orgId);
      if (own && !rows.some((p) => p.code === own.code)) {
        rows.push(own);
        rows.sort((a, b) => a.sortOrder - b.sortOrder || a.priceCents - b.priceCents || a.code.localeCompare(b.code));
      }
    }
    return rows.map(toPublicPlan);
  },

  async getOrgPlan(orgId: string): Promise<Plan> {
    const plan = await planRepository.findByOrg(orgId);
    if (plan) return plan;

    const fallback = await planRepository.findByCode(FALLBACK_PLAN_CODE);
    if (!fallback) {
      throw new AppError(
        `No plan resolved for organization and fallback "${FALLBACK_PLAN_CODE}" is missing. Run scripts/seed-plans.ts.`,
        500,
      );
    }
    return fallback;
  },

  /** Pass `tx` to count inside a caller-held transaction (e.g. under an org lock). */
  async assertCanAddBranch(orgId: string, tx?: Tx): Promise<void> {
    const plan = await this.getOrgPlan(orgId);
    if (plan.branchLimit === null) return;

    const count = tx ? await branchRepository.countByOrg(orgId, tx) : await branchRepository.countByOrg(orgId);
    if (count >= plan.branchLimit) {
      throw new AppError(
        `Plan "${plan.code}" allows ${plan.branchLimit} branch(es). Upgrade to add more.`,
        403,
        true,
        "BRANCH_LIMIT_REACHED",
      );
    }
  },
};
