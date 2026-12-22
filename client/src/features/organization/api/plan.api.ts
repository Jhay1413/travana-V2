import axiosClient from "@/api/client/axios-client";
import { PLAN_ENDPOINTS } from "@/api/endpoints";
import type { PublicPlan } from "@shared/billing/plan.contract";

/** Plan codes come from the plans table (Super Admin edits them), so a code is just a string. */
export type PlanCode = string;

/** The plan as an agency sees it (no Stripe ids). */
export type Plan = PublicPlan;

export const planApi = {
  list: async (): Promise<Plan[]> => {
    const { data } = await axiosClient.get<{ data: Plan[] }>(PLAN_ENDPOINTS.publicList);
    return data?.data ?? (data as unknown as Plan[]);
  },
};
