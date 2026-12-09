import axiosClient from "@/api/client/axios-client";
import { TARGETS_ENDPOINTS } from "@/api/endpoints";
import type { AllocationInput, GridRow, MonthsInput, SaveGridRowInput, TargetsGrid, TargetsHistory, TargetsYear } from "../types";

/** The response interceptor unwraps the `{ data }` envelope, so these return the payload directly. */
export const targetsYearApi = {
  getYear: async (year: number): Promise<TargetsYear> => {
    const { data } = await axiosClient.get<TargetsYear>(TARGETS_ENDPOINTS.year, { params: { year } });
    return data;
  },

  saveMine: async (input: MonthsInput): Promise<unknown> => {
    const { data } = await axiosClient.put<unknown>(TARGETS_ENDPOINTS.mine, input);
    return data;
  },

  saveAllocation: async (input: AllocationInput): Promise<TargetsYear> => {
    const { data } = await axiosClient.post<TargetsYear>(TARGETS_ENDPOINTS.allocation, input);
    return data;
  },

  getGrid: async (year: number): Promise<TargetsGrid> => {
    const { data } = await axiosClient.get<TargetsGrid>(TARGETS_ENDPOINTS.grid, { params: { year } });
    return data;
  },

  saveGridRow: async (input: SaveGridRowInput): Promise<GridRow> => {
    const { data } = await axiosClient.put<GridRow>(TARGETS_ENDPOINTS.gridRow, input);
    return data;
  },

  revertHomeworkerOverride: async (userId: string, year: number): Promise<unknown> => {
    const { data } = await axiosClient.delete<unknown>(TARGETS_ENDPOINTS.homeworkerOverride(userId), { params: { year } });
    return data;
  },

  clearHandSet: async (userId: string, branchId: string, year: number): Promise<GridRow> => {
    const { data } = await axiosClient.delete<GridRow>(TARGETS_ENDPOINTS.clearHandSet(userId), { params: { year, branchId } });
    return data;
  },

  getHistory: async (limit: number): Promise<TargetsHistory> => {
    const { data } = await axiosClient.get<TargetsHistory>(TARGETS_ENDPOINTS.history, { params: { limit } });
    return data;
  },
};
