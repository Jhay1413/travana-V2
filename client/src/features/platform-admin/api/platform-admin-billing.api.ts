import axiosClient from "@/api/client/axios-client";
import { ADMIN_ORG_BILLING_ENDPOINTS } from "@/api/endpoints";
import type { BillingMode } from "@shared/billing/billing-account.contract";
import type {
  PlatformBillingModeResult,
  PlatformCreditInput,
  PlatformCreditResult,
  PlatformOrgBilling,
  PlatformResyncResult,
} from "@shared/billing/platform-admin-billing.contract";

// The axios response interceptor unwraps the `{ success, data }` envelope, so `response.data` IS the payload.
export const platformAdminBillingApi = {
  get: async (orgId: string): Promise<PlatformOrgBilling> => {
    const { data } = await axiosClient.get<PlatformOrgBilling>(ADMIN_ORG_BILLING_ENDPOINTS.detail(orgId));
    return data;
  },
  setMode: async (orgId: string, mode: BillingMode): Promise<PlatformBillingModeResult> => {
    const { data } = await axiosClient.post<PlatformBillingModeResult>(ADMIN_ORG_BILLING_ENDPOINTS.mode(orgId), { mode });
    return data;
  },
  resync: async (orgId: string): Promise<PlatformResyncResult> => {
    const { data } = await axiosClient.post<PlatformResyncResult>(ADMIN_ORG_BILLING_ENDPOINTS.resync(orgId));
    return data;
  },
  grantCredit: async (orgId: string, input: PlatformCreditInput): Promise<PlatformCreditResult> => {
    const { data } = await axiosClient.post<PlatformCreditResult>(ADMIN_ORG_BILLING_ENDPOINTS.credit(orgId), input);
    return data;
  },
};
