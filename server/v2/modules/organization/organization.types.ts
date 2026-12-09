export interface Organization {
  id:           string;
  name:         string;
  slug:         string;
  plan:         'starter' | 'growth' | 'enterprise' | null;
  isActive:     boolean;
  seatLimit:    number | null;
  brandColor:   string | null;
  logoUrl:      string | null;
  settings:     Record<string, unknown>;
  createdAt:    Date;
  trialEndsAt:  Date | null;
}

/** Seats in use for an org. `limit` and `available` are null when the plan is unlimited. */
export interface SeatUsage {
  limit:          number | null;
  activeMembers:  number;
  pendingInvites: number;
  used:           number;
  available:      number | null;
}

/** Open work that Remove hands over to a new owner. */
export interface MemberWorkload {
  openDeals:   number;
  openTasks:   number;
  openTickets: number;
  clients:     number;
}

export interface RemoveMemberResult {
  userId: string;
  moved:  MemberWorkload;
}

export interface MemberProfilePatch {
  firstName?:   string;
  lastName?:    string;
  phoneNumber?: string;
}

/** One person on the team list, with the facts the Teams page cannot get from the members list. */
export interface TeamOverviewMember {
  userId:       string;
  /** ISO timestamp, null if the person has not made a request since last-seen tracking began. */
  lastActiveAt: string | null;
  /** Last day (YYYY-MM-DD) of the approved leave covering today, null when not on leave today. */
  leaveUntil:   string | null;
}

export interface TeamOverviewShopPerson {
  userId:     string;
  name:       string;
  offToday:   boolean;
  otherShops: string[];
}

export interface TeamOverviewShop {
  branchId: string;
  name:     string;
  covered:  boolean;
  people:   TeamOverviewShopPerson[];
}

export interface TeamOverview {
  /** London calendar date, YYYY-MM-DD. */
  today:   string;
  members: TeamOverviewMember[];
  shops:   TeamOverviewShop[];
}

export interface TeamHistoryDetail {
  fromRole?:           string;
  toRole?:             string;
  role?:               string;
  branchName?:         string;
  email?:              string;
  fromSharePercent?:   number | null;
  toSharePercent?:     number | null;
  fields?:             string[];
}

export interface TeamHistoryItem {
  id:          string;
  at:          string;
  actorName:   string;
  action:      string;
  subjectName: string | null;
  detail:      TeamHistoryDetail;
}

export interface TeamHistory {
  items: TeamHistoryItem[];
}

/** Request scope the team overview needs. */
export interface TeamViewer {
  orgId:    string;
  orgRole:  string;
  branchId: string | null;
  /** 'shop' | 'homeworker' | null, from the request scope. */
  branchType: 'shop' | 'homeworker' | null;
}
