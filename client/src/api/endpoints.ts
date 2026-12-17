/**
 * Centralized API path constants.
 *
 * Feature API modules (`features/<feature>/api/`) should build their request
 * URLs from these constants instead of hardcoding path strings. This file is
 * populated incrementally as features are migrated to the feature-based
 * structure — start with the shared base prefix.
 */
export const API_V2 = "/api/v2";

/** Social posts that have no quote ("General posts"). */
export const SOCIAL_POST_ENDPOINTS = {
  create: `${API_V2}/social-posts`,
  generalList: `${API_V2}/social-posts/general`,
  generalDetail: (id: string) => `${API_V2}/social-posts/general/${encodeURIComponent(id)}`,
  generalStatusCounts: `${API_V2}/social-posts/general/status-counts`,
  generalPresign: `${API_V2}/social-posts/general/uploads/presign`,
  remove: (id: string) => `${API_V2}/social-posts/${encodeURIComponent(id)}`,
} as const;

/** Community Posts: platform-wide scraped deals (staff board) and the Super Admin hide/unhide list. */
export const COMMUNITY_POST_ENDPOINTS = {
  list: `${API_V2}/community-posts`,
  detail: (id: string) => `${API_V2}/community-posts/${encodeURIComponent(id)}`,
  addToSocial: (id: string) => `${API_V2}/community-posts/${encodeURIComponent(id)}/add-to-social`,
  adminList: `${API_V2}/platform-admin/community-posts`,
  adminStatus: (id: string) => `${API_V2}/platform-admin/community-posts/${encodeURIComponent(id)}`,
} as const;

/** The staff endpoints the quote form uses (the deal finder form swaps them for its own, see DEAL_FINDER_ENDPOINTS). */
export const STAFF_IMPORT_PAGE_URL = `${API_V2}/scrapers/import-page`;
export const STAFF_MAP_TO_IDS_URL = `${API_V2}/json-mapper/map-to-ids`;
export const STAFF_PRESIGN_URL = `${API_V2}/quotes/images/presign`;

/** The Deal finder role (no agency): its own Community posts, the form's lookups, and the Super Admin account list. */
const DEAL_FINDER_BASE = `${API_V2}/deal-finder`;
const DEAL_FINDER_ADMIN_BASE = `${API_V2}/platform-admin/deal-finders`;
export const DEAL_FINDER_ENDPOINTS = {
  posts: `${DEAL_FINDER_BASE}/posts`,
  post: (id: string) => `${DEAL_FINDER_BASE}/posts/${encodeURIComponent(id)}`,
  presign: `${DEAL_FINDER_BASE}/images/presign`,
  airports: `${DEAL_FINDER_BASE}/airports`,
  tourOperators: `${DEAL_FINDER_BASE}/tour-operators`,
  supplierScrapers: `${DEAL_FINDER_BASE}/supplier-scrapers`,
  importPage: `${DEAL_FINDER_BASE}/import-page`,
  mapToIds: `${DEAL_FINDER_BASE}/map-to-ids`,
  adminList: DEAL_FINDER_ADMIN_BASE,
  adminDeactivate: (id: string) => `${DEAL_FINDER_ADMIN_BASE}/${encodeURIComponent(id)}/deactivate`,
  adminReactivate: (id: string) => `${DEAL_FINDER_ADMIN_BASE}/${encodeURIComponent(id)}/reactivate`,
  adminPassword: (id: string) => `${DEAL_FINDER_ADMIN_BASE}/${encodeURIComponent(id)}/password`,
} as const;

export const ORGANIZATION_OVERVIEW_ENDPOINTS = {
  stats: `${API_V2}/organization-overview/stats`,
  agentsPerformance: `${API_V2}/organization-overview/agents-performance`,
  branchesPerformance: `${API_V2}/organization-overview/branches-performance`,
  headline: `${API_V2}/organization-overview/headline`,
  teamSales: `${API_V2}/organization-overview/team-sales`,
  teamSalesExport: `${API_V2}/organization-overview/team-sales/export`,
  profitTrend: `${API_V2}/organization-overview/profit-trend`,
  teamActivity: `${API_V2}/organization-overview/team-activity`,
} as const;

/** Daily Brief: one payload per day and scope, plus the shared morning-meeting ticks. */
export const DAILY_BRIEF_ENDPOINTS = {
  brief: `${API_V2}/daily-brief`,
  meetingTick: (pointKey: string) => `${API_V2}/daily-brief/meeting/${encodeURIComponent(pointKey)}`,
} as const;

/** Teams & Roles: who was active, who is off today, shop cover and the change log. */
export const TEAM_ENDPOINTS = {
  overview: `${API_V2}/organizations/me/team-overview`,
  history: `${API_V2}/organizations/me/team-history`,
} as const;

/** Integrations page: the activity feed (channel events and automatic messages). */
export const CHANNEL_ACTIVITY_ENDPOINTS = {
  activity: `${API_V2}/channels/activity`,
} as const;

/** Trip Explorer: every enquiry, quote and booking at its current stage (replaced Opportunities). */
export const TRIP_EXPLORER_ENDPOINTS = {
  items: `${API_V2}/trip-explorer/items`,
  summary: `${API_V2}/trip-explorer/summary`,
  board: `${API_V2}/trip-explorer/board`,
  calendar: `${API_V2}/trip-explorer/calendar`,
  options: `${API_V2}/trip-explorer/options`,
  export: `${API_V2}/trip-explorer/export`,
  views: `${API_V2}/trip-explorer/views`,
  view: (id: string) => `${API_V2}/trip-explorer/views/${encodeURIComponent(id)}`,
  reassign: `${API_V2}/trip-explorer/reassign`,
} as const;

/** Forwards: commission paid by tour operators 8 weeks before each departure. */
export const FORWARDS_ENDPOINTS = {
  overview: `${API_V2}/forwards/overview`,
  upcoming: `${API_V2}/forwards/upcoming`,
  monthBookings: (month: string) => `${API_V2}/forwards/months/${encodeURIComponent(month)}/bookings`,
  export: `${API_V2}/forwards/export`,
} as const;

export const DEPARTURES_ENDPOINTS = {
  list: `${API_V2}/departures`,
  summary: `${API_V2}/departures/summary`,
  tickets: `${API_V2}/departures/tickets`,
  facets: `${API_V2}/departures/facets`,
  checks: (bookingId: string) => `${API_V2}/departures/${encodeURIComponent(bookingId)}/checks`,
} as const;

/** Customer balances: payments, due dates and the staff-sent reminders. */
const BALANCES_BASE = `${API_V2}/balances`;
export const BALANCES_ENDPOINTS = {
  summary: `${BALANCES_BASE}/summary`,
  list: BALANCES_BASE,
  detail: (bookingId: string) => `${BALANCES_BASE}/${encodeURIComponent(bookingId)}`,
  payments: (bookingId: string) => `${BALANCES_BASE}/${encodeURIComponent(bookingId)}/payments`,
  payment: (bookingId: string, paymentId: string) =>
    `${BALANCES_BASE}/${encodeURIComponent(bookingId)}/payments/${encodeURIComponent(paymentId)}`,
  dueDate: (bookingId: string) => `${BALANCES_BASE}/${encodeURIComponent(bookingId)}/due-date`,
  reminders: (bookingId: string) => `${BALANCES_BASE}/${encodeURIComponent(bookingId)}/reminders`,
  remindersBulk: `${BALANCES_BASE}/reminders/bulk`,
  legacyPaid: (bookingId: string) => `${BALANCES_BASE}/${encodeURIComponent(bookingId)}/legacy-paid`,
  /** Read-only payments for the booking page (any staff who can read the booking). */
  bookingPayments: (bookingId: string) => `${BALANCES_BASE}/bookings/${encodeURIComponent(bookingId)}/payments`,
} as const;

export const TOUR_OPERATOR_ENDPOINTS = {
  list: `${API_V2}/tour-operators`,
  manage: `${API_V2}/tour-operators/manage`,
  catalogue: `${API_V2}/tour-operators/catalogue`,
  export: `${API_V2}/tour-operators/export`,
  importPreview: `${API_V2}/tour-operators/import/preview`,
  import: `${API_V2}/tour-operators/import`,
  link: (id: string) => `${API_V2}/tour-operators/${encodeURIComponent(id)}`,
  password: (id: string) => `${API_V2}/tour-operators/${encodeURIComponent(id)}/password`,
} as const;

export const BRANCH_ENDPOINTS = {
  base: `${API_V2}/branches`,
  byId: (id: string) => `${API_V2}/branches/${id}`,
} as const;

export const HOMEWORKER_ENDPOINTS = {
  base: `${API_V2}/homeworkers`,
  me: `${API_V2}/homeworkers/me`,
  meStatement: `${API_V2}/homeworkers/me/statement`,
  statement: (branchId: string) => `${API_V2}/homeworkers/${branchId}/statement`,
  finalise: (branchId: string) => `${API_V2}/homeworkers/${branchId}/statement/finalise`,
  byId: (branchId: string) => `${API_V2}/homeworkers/${branchId}`,
  archive: (branchId: string) => `${API_V2}/homeworkers/${branchId}/archive`,
} as const;

export const ONBOARDING_ENDPOINTS = {
  signup: `${API_V2}/onboarding/signup`,
  state: `${API_V2}/onboarding/state`,
  business: `${API_V2}/onboarding/business`,
  shops: `${API_V2}/onboarding/shops`,
  homeworkerCommission: `${API_V2}/onboarding/homeworker-commission`,
  complete: `${API_V2}/onboarding/complete`,
} as const;

export const TARGETS_ENDPOINTS = {
  year: `${API_V2}/targets/year`,
  mine: `${API_V2}/targets/mine`,
  allocation: `${API_V2}/targets/allocation`,
  grid: `${API_V2}/targets/grid`,
  gridRow: `${API_V2}/targets/grid/row`,
  history: `${API_V2}/targets/history`,
  clearHandSet: (userId: string) => `${API_V2}/targets/agents/${encodeURIComponent(userId)}/hand-set`,
  homeworkerOverride: (userId: string) => `${API_V2}/targets/homeworkers/${encodeURIComponent(userId)}/override`,
} as const;

export const NEON_CLIENT_ENDPOINTS = {
  portalPin: (clientId: string) => `${API_V2}/neon-clients/${clientId}/portal-pin`,
  passengers: (clientId: string) => `${API_V2}/neon-clients/${clientId}/passengers`,
  passengerLead: (clientId: string) => `${API_V2}/neon-clients/${clientId}/passengers/lead`,
  passenger: (clientId: string, passengerId: string) => `${API_V2}/neon-clients/${clientId}/passengers/${passengerId}`,
  /** Staff scan: a passport photo (multipart, field "photo") is read and answered; nothing is saved. */
  passengerPassportRead: (clientId: string) => `${API_V2}/neon-clients/${clientId}/passengers/passport-read`,
  /** The client page "Bookings" tab: one card per live booking. */
  bookingChecklists: (clientId: string) => `${API_V2}/neon-clients/${clientId}/booking-checklists`,
} as const;

/** Per-booking checklist writes: who is travelling, and the step buttons. */
export const BOOKING_CHECKLIST_ENDPOINTS = {
  passengers: (bookingId: string) => `${API_V2}/booking-checklists/${encodeURIComponent(bookingId)}/passengers`,
  steps: (bookingId: string) => `${API_V2}/booking-checklists/${encodeURIComponent(bookingId)}/steps`,
} as const;

export const CLIENT_FILE_ENDPOINTS = {
  byClient: (clientId: string) => `${API_V2}/client-files/client/${clientId}`,
  byId: (id: string) => `${API_V2}/client-files/${id}`,
  /** Booking paperwork upload: multipart `files` (up to 10) + `section`. */
  bookingUpload: (clientId: string, bookingId: string) => `${API_V2}/client-files/client/${clientId}/booking/${encodeURIComponent(bookingId)}`,
  download: (id: string) => `${API_V2}/client-files/${id}/download`,
  preview: (id: string) => `${API_V2}/client-files/${id}/download?inline=1`,
} as const;

export const AGENT_PROFILE_ENDPOINTS = {
  header: (userId: string) => `${API_V2}/agent-profile/${encodeURIComponent(userId)}`,
  performance: (userId: string) => `${API_V2}/agent-profile/${encodeURIComponent(userId)}/performance`,
  week: (userId: string) => `${API_V2}/agent-profile/${encodeURIComponent(userId)}/week`,
  monthly: (userId: string) => `${API_V2}/agent-profile/${encodeURIComponent(userId)}/monthly`,
  biggestDeals: (userId: string) => `${API_V2}/agent-profile/${encodeURIComponent(userId)}/biggest-deals`,
  training: (userId: string) => `${API_V2}/agent-profile/${encodeURIComponent(userId)}/training`,
  payouts: (userId: string) => `${API_V2}/agent-profile/${encodeURIComponent(userId)}/payouts`,
} as const;

/** Staff-facing customer messaging: the "Send by" choice, the send, and the per-client message history. */
export const CUSTOMER_MESSAGING_STAFF_ENDPOINTS = {
  availability: `${API_V2}/customer-messaging/availability`,
  send: `${API_V2}/customer-messaging/send`,
  log: `${API_V2}/customer-messaging/log`,
} as const;

export const QUOTE_ENDPOINTS = {
  accepted: (quoteId: string) => `${API_V2}/quotes/${quoteId}/accepted`,
  /** One social (free) quote as its Social Posts board card row. */
  freeById: (quoteId: string) => `${API_V2}/quotes/free/${encodeURIComponent(quoteId)}`,
} as const;

export const QUOTE_SHARE_ENDPOINTS = {
  generateToken: (quoteId: string) => `${API_V2}/quote-share/${quoteId}/generate-token`,
  views: (quoteId: string) => `${API_V2}/quote-share/${quoteId}/views`,
  clientViews: (clientId: string) => `${API_V2}/quote-share/client/${clientId}/views`,
  customerActions: (quoteId: string) => `${API_V2}/quote-share/${quoteId}/customer-actions`,
  sent: (quoteId: string) => `${API_V2}/quote-share/${quoteId}/sent`,
  sendWhatsapp: (quoteId: string) => `${API_V2}/quote-share/${quoteId}/send-whatsapp`,
} as const;

/** Public "I'm interested" on a shared quote link (no sign-in; records the customer's accepted action once). */
export const PUBLIC_QUOTE_INTERESTED_ENDPOINT = (token: string) => `/api/public/quote/${encodeURIComponent(token)}/interested`;

/** Staff-only preview of the public quote page for a share token (any state, never records a view). */
export const QUOTE_PREVIEW_ENDPOINT = (token: string) => `${API_V2}/quotes/preview/${encodeURIComponent(token)}`;

/**
 * Customer-portal chats as a "Portal" channel in the staff Inbox. The conversation id is "portal:<clientId>" and is
 * percent-encoded in the path. These never go through the SendSeven-backed /conversations or /messages endpoints.
 */
const PORTAL_CONVERSATIONS_BASE = `${API_V2}/portal-conversations`;
export const PORTAL_CONVERSATION_ENDPOINTS = {
  list: PORTAL_CONVERSATIONS_BASE,
  badgeCounts: `${PORTAL_CONVERSATIONS_BASE}/badge-counts`,
  byId: (id: string) => `${PORTAL_CONVERSATIONS_BASE}/${encodeURIComponent(id)}`,
  messages: (id: string) => `${PORTAL_CONVERSATIONS_BASE}/${encodeURIComponent(id)}/messages`,
  read: (id: string) => `${PORTAL_CONVERSATIONS_BASE}/${encodeURIComponent(id)}/read`,
  unread: (id: string) => `${PORTAL_CONVERSATIONS_BASE}/${encodeURIComponent(id)}/unread`,
  assign: (id: string, userId: string) => `${PORTAL_CONVERSATIONS_BASE}/${encodeURIComponent(id)}/assign/${encodeURIComponent(userId)}`,
  assignment: (id: string) => `${PORTAL_CONVERSATIONS_BASE}/${encodeURIComponent(id)}/assign`,
  snooze: (id: string) => `${PORTAL_CONVERSATIONS_BASE}/${encodeURIComponent(id)}/snooze`,
  close: (id: string) => `${PORTAL_CONVERSATIONS_BASE}/${encodeURIComponent(id)}/close`,
  reopen: (id: string) => `${PORTAL_CONVERSATIONS_BASE}/${encodeURIComponent(id)}/reopen`,
  type: (id: string) => `${PORTAL_CONVERSATIONS_BASE}/${encodeURIComponent(id)}/type`,
} as const;

/** Messages page (message centre): templates, quote message, ready-made updates, automatic messages. */
const MESSAGE_CENTRE_BASE = `${API_V2}/message-centre`;
const MESSAGE_TEMPLATES_BASE = `${API_V2}/message-templates`;
const QUICK_REPLIES_BASE = `${API_V2}/quick-replies`;
const QUOTE_MESSAGE_BASE = `${API_V2}/quote-message`;
const AUTO_MESSAGES_BASE = `${API_V2}/auto-messages`;
export const MESSAGE_CENTRE_ENDPOINTS = {
  overview: `${MESSAGE_CENTRE_BASE}/overview`,
  templates: {
    list: MESSAGE_TEMPLATES_BASE,
    drafts: `${MESSAGE_TEMPLATES_BASE}/drafts`,
    draft: (draftId: string) => `${MESSAGE_TEMPLATES_BASE}/drafts/${encodeURIComponent(draftId)}`,
    submit: (draftId: string) => `${MESSAGE_TEMPLATES_BASE}/drafts/${encodeURIComponent(draftId)}/submit`,
    sync: `${MESSAGE_TEMPLATES_BASE}/sync`,
    liveDetails: (templateId: string) => `${MESSAGE_TEMPLATES_BASE}/live/${encodeURIComponent(templateId)}/details`,
    live: (templateId: string) => `${MESSAGE_TEMPLATES_BASE}/live/${encodeURIComponent(templateId)}`,
  },
  quickReplies: {
    list: QUICK_REPLIES_BASE,
    available: `${QUICK_REPLIES_BASE}/available`,
    byId: (id: string) => `${QUICK_REPLIES_BASE}/${encodeURIComponent(id)}`,
    render: (id: string) => `${QUICK_REPLIES_BASE}/${encodeURIComponent(id)}/render`,
  },
  quoteMessage: {
    settings: QUOTE_MESSAGE_BASE,
    test: `${QUOTE_MESSAGE_BASE}/test`,
    render: `${QUOTE_MESSAGE_BASE}/render`,
  },
  autoMessages: {
    list: AUTO_MESSAGES_BASE,
    byKey: (key: string) => `${AUTO_MESSAGES_BASE}/${encodeURIComponent(key)}`,
    switch: (key: string) => `${AUTO_MESSAGES_BASE}/${encodeURIComponent(key)}/switch`,
    quietHours: `${AUTO_MESSAGES_BASE}/quiet-hours`,
    upcoming: (key: string) => `${AUTO_MESSAGES_BASE}/${encodeURIComponent(key)}/upcoming`,
    test: (key: string) => `${AUTO_MESSAGES_BASE}/${encodeURIComponent(key)}/test`,
  },
} as const;

/** The agency-side bot-config routes that stay open to the agency owner (status + the live-message webhook switch). */
export const BOT_CONFIG_ENDPOINTS = {
  status: `${API_V2}/bot-config`,
  webhook: `${API_V2}/bot-config/webhook`,
} as const;

/** The AI Assistant of one agency, edited by the Super Admin only. */
export const PLATFORM_ORG_AI_ENDPOINTS = {
  botConfig: (orgId: string) => `${API_V2}/platform-admin/organizations/${encodeURIComponent(orgId)}/bot-config`,
  botEnable: (orgId: string) => `${API_V2}/platform-admin/organizations/${encodeURIComponent(orgId)}/bot-config/enable`,
  botDisable: (orgId: string) => `${API_V2}/platform-admin/organizations/${encodeURIComponent(orgId)}/bot-config/disable`,
  botMode: (orgId: string) => `${API_V2}/platform-admin/organizations/${encodeURIComponent(orgId)}/bot-config/mode`,
  knowledge: (orgId: string) => `${API_V2}/platform-admin/organizations/${encodeURIComponent(orgId)}/knowledge-base`,
  knowledgeEntry: (orgId: string, entryId: string) =>
    `${API_V2}/platform-admin/organizations/${encodeURIComponent(orgId)}/knowledge-base/${encodeURIComponent(entryId)}`,
} as const;

/** Catalogue changes: who added, edited or deleted a shared Data Management entry (Super Admin only). */
export const CATALOGUE_CHANGES_ENDPOINTS = {
  list: `${API_V2}/settings/changes`,
  tables: `${API_V2}/settings/changes/tables`,
  stamps: `${API_V2}/settings/changes/stamps`,
} as const;

/** Audit log: what people did in an agency (agency owner: own agency; Super Admin: every agency, optional orgId filter). */
export const ACTIVITY_LOG_ENDPOINTS = {
  list: `${API_V2}/activity-log`,
  options: `${API_V2}/activity-log/options`,
} as const;
