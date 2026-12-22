import axiosClient from "@/api/client/axios-client";
import { PLAN_ENDPOINTS } from "@/api/endpoints";
import type { CreatePlanInput, PlanCatalogueEntry, UpdatePlanInput } from "@shared/billing/plan.contract";

// The axios response interceptor unwraps the `{ success, data }` envelope, so `response.data` IS the payload.
export const platformAdminPlansApi = {
  list: async (): Promise<PlanCatalogueEntry[]> => {
    const { data } = await axiosClient.get<PlanCatalogueEntry[]>(PLAN_ENDPOINTS.adminList);
    return data ?? [];
  },
  create: async (input: CreatePlanInput): Promise<PlanCatalogueEntry> => {
    const { data } = await axiosClient.post<PlanCatalogueEntry>(PLAN_ENDPOINTS.adminList, input);
    return data;
  },
  update: async (code: string, input: UpdatePlanInput): Promise<PlanCatalogueEntry> => {
    const { data } = await axiosClient.patch<PlanCatalogueEntry>(PLAN_ENDPOINTS.adminDetail(code), input);
    return data;
  },
  archive: async (code: string): Promise<PlanCatalogueEntry> => {
    const { data } = await axiosClient.post<PlanCatalogueEntry>(PLAN_ENDPOINTS.adminArchive(code));
    return data;
  },
  stripeStatus: async (): Promise<{ configured: boolean }> => {
    const { data } = await axiosClient.get<{ configured: boolean }>(PLAN_ENDPOINTS.adminStripeStatus);
    return data ?? { configured: false };
  },
  syncStripe: async (code: string): Promise<PlanCatalogueEntry> => {
    const { data } = await axiosClient.post<PlanCatalogueEntry>(PLAN_ENDPOINTS.adminSyncStripe(code));
    return data;
  },
};
