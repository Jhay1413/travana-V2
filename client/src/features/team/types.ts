export interface MemberWorkload {
  openDeals: number;
  openTasks: number;
  openTickets: number;
  clients: number;
}

export interface RemoveMemberInput {
  newOwnerId?: string;
  confirm: "REMOVE";
}

export interface RemoveMemberResult {
  userId: string;
  moved: MemberWorkload;
}

export interface MemberProfilePatch {
  firstName?: string;
  lastName?: string;
  phoneNumber?: string;
}

export interface MemberProfileResult {
  userId: string;
  firstName: string | null;
  lastName: string | null;
  phoneNumber: string | null;
  name: string;
}

export type { AuthBlockCode } from "@/lib/auth-notice";

export type MemberStatus = "active" | "suspended";
export type StatusTab = MemberStatus;

export type DrawerTab = "details" | "permissions";

/** GET /organizations/me/team-overview. */
export interface TeamOverviewMember {
  userId: string;
  lastActiveAt: string | null;
  /** Last day of the approved leave they are on today; null when they are not on leave. */
  leaveUntil: string | null;
}

export interface TeamOverviewPerson {
  userId: string;
  name: string;
  offToday: boolean;
  otherShops: string[];
}

export interface TeamOverviewShop {
  branchId: string;
  name: string;
  covered: boolean;
  people: TeamOverviewPerson[];
}

export interface TeamOverview {
  today: string;
  members: TeamOverviewMember[];
  shops: TeamOverviewShop[];
}

/** GET /organizations/me/team-history. */
export interface TeamHistoryDetail {
  fromRole?: string;
  toRole?: string;
  role?: string;
  branchName?: string;
  email?: string;
  fromSharePercent?: number | null;
  toSharePercent?: number | null;
  fields?: string[];
}

export interface TeamHistoryItem {
  id: string;
  at: string;
  actorName: string;
  action: string;
  subjectName: string | null;
  detail: TeamHistoryDetail | null;
}

export interface TeamHistory {
  items: TeamHistoryItem[];
}

/** What the Status column and the dot show. */
/** "unknown": a branch manager looking at someone outside their shop, where there is no data. */
export type TeamStatus = "active" | "off" | "invited" | "paused" | "unknown";

export interface TeamRow {
  /** User id (members and pending invites share the user table). */
  id: string;
  kind: "member" | "invite";
  name: string;
  email: string;
  /** Primary role first, then any extra roles (for example "agent" on an admin who also sells). */
  roles: string[];
  /** Active shop branch ids this person works from (homeworkers have none). */
  shopIds: string[];
  /** Text for the Works from column. */
  worksFrom: string;
  homeworker: boolean;
  status: TeamStatus;
  /** The line under the name; empty when nothing is known yet. */
  seen: string;
  /** False when a branch manager has no overview data for this person (outside their shop). Always true for admins. */
  inScope: boolean;
}
