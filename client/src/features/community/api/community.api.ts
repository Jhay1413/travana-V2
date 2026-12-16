import axiosClient from "@/api/client/axios-client";
import { COMMUNITY_POST_ENDPOINTS } from "@/api/endpoints";
import type {
  AddToSocialResult,
  AdminCommunityListParams,
  AdminCommunityPostPage,
  AdminStatusResult,
  CommunityListParams,
  CommunityPost,
  CommunityPostPage,
  CommunitySettableStatus,
} from "../types";

/** Query params with the empty ones left out ("all" is the server default for `added`). */
export function buildListQuery(params: CommunityListParams): Record<string, string | number> {
  const query: Record<string, string | number> = { page: params.page, pageSize: params.pageSize };
  if (params.search?.trim()) query.search = params.search.trim();
  if (params.destination?.trim()) query.destination = params.destination.trim();
  if (params.added && params.added !== "all") query.added = params.added;
  return query;
}

// The axios response interceptor unwraps the `{ success, data }` envelope, so `response.data` IS the payload.
export const communityApi = {
  list: async (params: CommunityListParams): Promise<CommunityPostPage> => {
    const { data } = await axiosClient.get<CommunityPostPage>(COMMUNITY_POST_ENDPOINTS.list, { params: buildListQuery(params) });
    return data;
  },

  get: async (id: string): Promise<CommunityPost> => {
    const { data } = await axiosClient.get<CommunityPost>(COMMUNITY_POST_ENDPOINTS.detail(id));
    return data;
  },

  addToSocial: async (id: string): Promise<AddToSocialResult> => {
    const { data } = await axiosClient.post<AddToSocialResult>(COMMUNITY_POST_ENDPOINTS.addToSocial(id));
    return data;
  },

  adminList: async (params: AdminCommunityListParams): Promise<AdminCommunityPostPage> => {
    const query: Record<string, string | number> = { page: params.page, pageSize: params.pageSize };
    if (params.search?.trim()) query.search = params.search.trim();
    if (params.status) query.status = params.status;
    const { data } = await axiosClient.get<AdminCommunityPostPage>(COMMUNITY_POST_ENDPOINTS.adminList, { params: query });
    return data;
  },

  adminSetStatus: async (id: string, status: CommunitySettableStatus): Promise<AdminStatusResult> => {
    const { data } = await axiosClient.patch<AdminStatusResult>(COMMUNITY_POST_ENDPOINTS.adminStatus(id), { status });
    return data;
  },
};
