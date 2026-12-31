import axiosClient from "@/api/client/axios-client";
import { ISELL_CHECK_ENDPOINTS } from "@/api/endpoints";
import type {
  BookingIsellChecksView,
  CreatedIntegrationToken,
  GrokRoutineConfig,
  GrokRoutineInput,
  GrokRoutineTestResult,
  IsellCheckRequestResult,
  IsellCredentialsView,
  IsellLoginInput,
  IsellOverrideResult,
  IsellTestLoginResult,
  IntegrationTokenSummary,
  OwnerIsellSettingsView,
} from "../types";

// The shared axios client's response interceptor already unwraps the server's { data: X } envelope, so every call here
// types the response as the payload itself and returns it as is (see api/client/interceptors.ts). Do not unwrap twice.
export const isellCheckApi = {
  tokens: async (): Promise<IntegrationTokenSummary[]> => {
    const { data } = await axiosClient.get<IntegrationTokenSummary[]>(ISELL_CHECK_ENDPOINTS.tokens);
    return data;
  },
  createToken: async (name: string): Promise<CreatedIntegrationToken> => {
    const { data } = await axiosClient.post<CreatedIntegrationToken>(ISELL_CHECK_ENDPOINTS.tokens, { name });
    return data;
  },
  revokeToken: async (id: string): Promise<IntegrationTokenSummary> => {
    const { data } = await axiosClient.delete<IntegrationTokenSummary>(ISELL_CHECK_ENDPOINTS.token(id));
    return data;
  },
  routine: async (): Promise<GrokRoutineConfig> => {
    const { data } = await axiosClient.get<GrokRoutineConfig>(ISELL_CHECK_ENDPOINTS.routine);
    return data;
  },
  saveRoutine: async (input: GrokRoutineInput): Promise<GrokRoutineConfig> => {
    const { data } = await axiosClient.put<GrokRoutineConfig>(ISELL_CHECK_ENDPOINTS.routine, input);
    return data;
  },
  testRoutine: async (): Promise<GrokRoutineTestResult> => {
    const { data } = await axiosClient.post<GrokRoutineTestResult>(ISELL_CHECK_ENDPOINTS.routineTest, {});
    return data;
  },
  settings: async (): Promise<OwnerIsellSettingsView> => {
    const { data } = await axiosClient.get<OwnerIsellSettingsView>(ISELL_CHECK_ENDPOINTS.settings);
    return data;
  },
  credentials: async (): Promise<IsellCredentialsView> => {
    const { data } = await axiosClient.get<IsellCredentialsView>(ISELL_CHECK_ENDPOINTS.credentials);
    return data;
  },
  saveCredentials: async (input: IsellLoginInput): Promise<IsellCredentialsView> => {
    const { data } = await axiosClient.put<IsellCredentialsView>(ISELL_CHECK_ENDPOINTS.credentials, input);
    return data;
  },
  removeCredentials: async (): Promise<IsellCredentialsView> => {
    const { data } = await axiosClient.delete<IsellCredentialsView>(ISELL_CHECK_ENDPOINTS.credentials);
    return data;
  },
  testLogin: async (): Promise<IsellTestLoginResult> => {
    const { data } = await axiosClient.post<IsellTestLoginResult>(ISELL_CHECK_ENDPOINTS.testLogin, {});
    return data;
  },
  requestCheck: async (bookingId: string): Promise<IsellCheckRequestResult> => {
    const { data } = await axiosClient.post<IsellCheckRequestResult>(ISELL_CHECK_ENDPOINTS.bookingCheckRequest(bookingId), {});
    return data;
  },
  applyOverride: async (bookingId: string, checkId: string): Promise<IsellOverrideResult> => {
    const { data } = await axiosClient.post<IsellOverrideResult>(ISELL_CHECK_ENDPOINTS.bookingOverride(bookingId), { checkId });
    return data;
  },
  bookingChecks: async (bookingId: string): Promise<BookingIsellChecksView> => {
    const { data } = await axiosClient.get<BookingIsellChecksView>(ISELL_CHECK_ENDPOINTS.bookingChecks(bookingId));
    return data;
  },
};
