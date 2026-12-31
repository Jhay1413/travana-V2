import axiosClient from "@/api/client/axios-client";

export type InviteOrgRole = "branch_manager" | "agent" | "homeworker" | "referral_agent" | "social_media_manager";

/**
 * Invite body for the given role(s). Homeworkers get their own branch on invite,
 * so they carry no branchId; every other role needs one. Single source of truth
 * for HR dialogs, the Teams & Roles invite forms and the homeworkers feature.
 */
export type InviteBodyFor<R extends InviteOrgRole> = R extends "homeworker"
  ? { email: string; orgRole: "homeworker"; profitSharePercent?: string; displayName?: string }
  : { email: string; orgRole: R; branchId: string; firstName?: string; lastName?: string; alsoSells?: boolean };

export type SendInvitePayload = InviteBodyFor<InviteOrgRole>;

export interface AcceptInvitePayload {
  token:       string;
  firstName:   string;
  lastName:    string;
  phoneNumber: string;
  password:    string;
}

export interface PendingInvite {
  userId:            string;
  email:             string;
  /** Set when the inviter gave a name; null or absent on older invites. */
  firstName?:        string | null;
  lastName?:         string | null;
  orgRole:           string | null;
  invitedAt:         string | null;
  inviteTokenExpiry: string | null;
  invitedBy:         string | null;
  branchId:          string | null;
  branchName:        string | null;
  /** A pending Branch Manager who also holds the Agent role. */
  alsoSells?:        boolean;
}

export interface InviteInfo {
  email:     string;
  orgRole:   string | null;
  orgName:   string | null;
  expiresAt: string;
}

export const inviteApi = {
  send: async (payload: SendInvitePayload) => {
    const { data } = await axiosClient.post("/api/v2/invites", payload);
    return data;
  },
  resend: async (userId: string) => {
    const { data } = await axiosClient.post(`/api/v2/invites/${userId}/resend`);
    return data;
  },
  list: async (): Promise<PendingInvite[]> => {
    const { data } = await axiosClient.get<PendingInvite[]>("/api/v2/invites");
    return data;
  },
  revoke: async (userId: string): Promise<void> => {
    await axiosClient.delete(`/api/v2/invites/${userId}`);
  },
  // Public — invitee uses these
  getByToken: async (token: string): Promise<InviteInfo> => {
    const { data } = await axiosClient.get<InviteInfo>("/api/v2/invites/accept", { params: { token } });
    return data;
  },
  accept: async (payload: AcceptInvitePayload) => {
    const { data } = await axiosClient.post("/api/v2/invites/accept", payload);
    return data;
  },
};
