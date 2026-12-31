import axiosClient from "@/api/client/axios-client";
import { TEAM_ENDPOINTS } from "@/api/endpoints";
import type {
  MemberProfilePatch,
  MemberProfileResult,
  MemberWorkload,
  RemoveMemberInput,
  RemoveMemberResult,
  TeamHistory,
  TeamOverview,
} from "../types";

const members = (userId: string) => `/api/v2/organizations/me/members/${encodeURIComponent(userId)}`;

/** The response interceptor unwraps the `{ data }` envelope, so these return the payload directly. */
export const teamApi = {
  getWorkload: async (userId: string): Promise<MemberWorkload> => {
    const { data } = await axiosClient.get<MemberWorkload>(`${members(userId)}/workload`);
    return data;
  },

  removeMember: async (userId: string, input: RemoveMemberInput): Promise<RemoveMemberResult> => {
    const { data } = await axiosClient.post<RemoveMemberResult>(`${members(userId)}/remove`, input);
    return data;
  },

  updateMemberProfile: async (userId: string, patch: MemberProfilePatch): Promise<MemberProfileResult> => {
    const { data } = await axiosClient.patch<MemberProfileResult>(`${members(userId)}/profile`, patch);
    return data;
  },

  setMemberSells: async (userId: string, sells: boolean): Promise<void> => {
    await axiosClient.put(TEAM_ENDPOINTS.memberSells(userId), { sells });
  },

  getOverview: async (): Promise<TeamOverview> => {
    const { data } = await axiosClient.get<TeamOverview>(TEAM_ENDPOINTS.overview);
    return data;
  },

  getHistory: async (limit: number): Promise<TeamHistory> => {
    const { data } = await axiosClient.get<TeamHistory>(TEAM_ENDPOINTS.history, { params: { limit } });
    return data;
  },
};
