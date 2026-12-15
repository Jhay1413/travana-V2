// The Daily Brief payload is defined once in shared/ and used by the server and this feature.
export type {
  BriefAgentRow,
  BriefAgents,
  BriefCount,
  BriefCountKey,
  BriefDay,
  BriefDepartureDay,
  BriefFeedItem,
  BriefFeedKind,
  BriefKpis,
  BriefLateItem,
  BriefMeeting,
  BriefMeetingKind,
  BriefMeetingPoint,
  BriefMissing,
  BriefPaymentRow,
  BriefPayments,
  BriefScopeKey,
  BriefScopeOption,
  BriefTarget,
  BriefTickResult,
  BriefTrip,
  DailyBrief,
} from "@shared/daily-brief/daily-brief.contract";

export type AgentSortKey = "name" | "enquiries" | "quotes" | "bookings" | "lost" | "tasks" | "tickets";
export type SortDirection = "asc" | "desc";
