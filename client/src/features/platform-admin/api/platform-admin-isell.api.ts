import axiosClient from "@/api/client/axios-client";
import { ADMIN_ISELL_ENDPOINTS } from "@/api/endpoints";
import type {
  AdminIsellPanel,
  CreatedIntegrationToken,
  GrokRoutineInput,
  GrokRoutineTestResult,
  IntegrationTokenSummary,
  IsellCredentialsView,
  IsellLoginInput,
  IsellMode,
  IsellPauseReason,
  IsellTestLoginResult,
  PlatformRoutineView,
} from "@/features/isell-check";

/** What a Super Admin may change on an agency besides the mode: the vault entry NAME and the daily cap. Never a password. */
export interface AdminIsellUpdate {
  vaultLabel?: string | null;
  dailyCap?: number;
}

// The axios response interceptor unwraps the `{ success, data }` envelope, so `response.data` IS the payload.
export const platformAdminIsellApi = {
  get: async (orgId: string): Promise<AdminIsellPanel> => {
    const { data } = await axiosClient.get<AdminIsellPanel>(ADMIN_ISELL_ENDPOINTS.org(orgId));
    return data;
  },
  setMode: async (orgId: string, mode: IsellMode): Promise<AdminIsellPanel> => {
    const { data } = await axiosClient.put<AdminIsellPanel>(ADMIN_ISELL_ENDPOINTS.mode(orgId), { mode });
    return data;
  },
  update: async (orgId: string, input: AdminIsellUpdate): Promise<AdminIsellPanel> => {
    const { data } = await axiosClient.patch<AdminIsellPanel>(ADMIN_ISELL_ENDPOINTS.org(orgId), input);
    return data;
  },
  connect: async (orgId: string): Promise<AdminIsellPanel> => {
    const { data } = await axiosClient.post<AdminIsellPanel>(ADMIN_ISELL_ENDPOINTS.connect(orgId), {});
    return data;
  },
  pause: async (orgId: string, reason: IsellPauseReason): Promise<AdminIsellPanel> => {
    const { data } = await axiosClient.post<AdminIsellPanel>(ADMIN_ISELL_ENDPOINTS.pause(orgId), { reason });
    return data;
  },
  resume: async (orgId: string): Promise<AdminIsellPanel> => {
    const { data } = await axiosClient.post<AdminIsellPanel>(ADMIN_ISELL_ENDPOINTS.resume(orgId), {});
    return data;
  },

  credentials: async (orgId: string): Promise<IsellCredentialsView> => {
    const { data } = await axiosClient.get<IsellCredentialsView>(ADMIN_ISELL_ENDPOINTS.credentials(orgId));
    return data;
  },
  saveCredentials: async (orgId: string, input: IsellLoginInput): Promise<IsellCredentialsView> => {
    const { data } = await axiosClient.put<IsellCredentialsView>(ADMIN_ISELL_ENDPOINTS.credentials(orgId), input);
    return data;
  },
  removeCredentials: async (orgId: string): Promise<IsellCredentialsView> => {
    const { data } = await axiosClient.delete<IsellCredentialsView>(ADMIN_ISELL_ENDPOINTS.credentials(orgId));
    return data;
  },
  testLogin: async (orgId: string): Promise<IsellTestLoginResult> => {
    const { data } = await axiosClient.post<IsellTestLoginResult>(ADMIN_ISELL_ENDPOINTS.testLogin(orgId), {});
    return data;
  },
  confirmTradingName: async (orgId: string): Promise<IsellCredentialsView> => {
    const { data } = await axiosClient.post<IsellCredentialsView>(ADMIN_ISELL_ENDPOINTS.confirmTradingName(orgId), {});
    return data;
  },
  resetTradingName: async (orgId: string): Promise<IsellCredentialsView> => {
    const { data } = await axiosClient.post<IsellCredentialsView>(ADMIN_ISELL_ENDPOINTS.resetTradingName(orgId), {});
    return data;
  },

  tokens: async (): Promise<IntegrationTokenSummary[]> => {
    const { data } = await axiosClient.get<IntegrationTokenSummary[]>(ADMIN_ISELL_ENDPOINTS.tokens);
    return data;
  },
  createToken: async (name: string): Promise<CreatedIntegrationToken> => {
    const { data } = await axiosClient.post<CreatedIntegrationToken>(ADMIN_ISELL_ENDPOINTS.tokens, { name });
    return data;
  },
  revokeToken: async (id: string): Promise<IntegrationTokenSummary> => {
    const { data } = await axiosClient.delete<IntegrationTokenSummary>(ADMIN_ISELL_ENDPOINTS.token(id));
    return data;
  },
  routine: async (): Promise<PlatformRoutineView> => {
    const { data } = await axiosClient.get<PlatformRoutineView>(ADMIN_ISELL_ENDPOINTS.routine);
    return data;
  },
  saveRoutine: async (input: GrokRoutineInput): Promise<PlatformRoutineView> => {
    const { data } = await axiosClient.put<PlatformRoutineView>(ADMIN_ISELL_ENDPOINTS.routine, input);
    return data;
  },
  testRoutine: async (): Promise<GrokRoutineTestResult> => {
    const { data } = await axiosClient.post<GrokRoutineTestResult>(ADMIN_ISELL_ENDPOINTS.routineTest, {});
    return data;
  },
};
