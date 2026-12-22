import axiosClient from "@/api/client/axios-client";
import { ISELL_IMPORT_ENDPOINTS } from "@/api/endpoints";
import type { IsellImportAvailability, IsellImportPreview, IsellOperatorAliasView, RememberIsellOperatorInput } from "../types";

// The shared axios client's response interceptor already unwraps the server's { data: X } envelope (see api/client/interceptors.ts).
export const isellImportApi = {
  /** Reads one HAY from iSell (5 to 10 seconds). Read only: nothing is saved. A POST, so no cache ever answers for it. */
  preview: async (haysRef: string): Promise<IsellImportPreview> => {
    const { data } = await axiosClient.post<IsellImportPreview>(ISELL_IMPORT_ENDPOINTS.preview, { hays_ref: haysRef });
    return data;
  },
  operatorAliases: async (): Promise<IsellOperatorAliasView[]> => {
    const { data } = await axiosClient.get<IsellOperatorAliasView[]>(ISELL_IMPORT_ENDPOINTS.operatorAliases);
    return data;
  },
  /** Remembers the operator staff picked for an iSell supplier name; answers with the agency's list. */
  rememberOperator: async (input: RememberIsellOperatorInput): Promise<IsellOperatorAliasView[]> => {
    const { data } = await axiosClient.post<IsellOperatorAliasView[]>(ISELL_IMPORT_ENDPOINTS.operatorAliases, input);
    return data;
  },
  removeOperatorAlias: async (id: string): Promise<void> => {
    await axiosClient.delete(ISELL_IMPORT_ENDPOINTS.operatorAlias(id));
  },
  availability: async (): Promise<IsellImportAvailability> => {
    const { data } = await axiosClient.get<IsellImportAvailability>(ISELL_IMPORT_ENDPOINTS.availability);
    return data;
  },
};
