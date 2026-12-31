// Per-agency activity log: the contract between server/v2/modules/activity-log and client/src/features/activity-log.
// The log keeps ids, labels, channel names and counts only. It never holds passwords, tokens or message bodies.

/** Rows older than this many days are deleted by the daily retention job. One number, used by the job and the page text. */
export const ACTIVITY_LOG_RETENTION_DAYS = 7;

export const ACTIVITY_CATEGORIES = ["Sign-in", "Deals", "Quotes", "Bookings", "Clients", "Team", "Settings", "Messages", "Exports"] as const;
export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];

interface ActionDef {
  label: string;
  category: ActivityCategory;
}

/** Every action key the log can hold, with the label shown on the page and its category. */
export const ACTIVITY_ACTIONS = {
  // Sign-in
  "auth.sign_in": { label: "Signed in", category: "Sign-in" },
  "auth.sign_in_failed": { label: "Failed sign-in", category: "Sign-in" },
  "auth.sign_out": { label: "Signed out", category: "Sign-in" },
  "auth.impersonate_start": { label: "Super Admin opened the agency", category: "Sign-in" },
  "auth.impersonate_stop": { label: "Super Admin left the agency", category: "Sign-in" },
  // Deals (deals, enquiries, tasks, tickets)
  "deal.create": { label: "Deal created", category: "Deals" },
  "deal.update": { label: "Deal edited", category: "Deals" },
  "deal.delete": { label: "Deal deleted", category: "Deals" },
  "deal.reassign": { label: "Deal reassigned", category: "Deals" },
  "deal.lost": { label: "Deal marked lost", category: "Deals" },
  "community_post.added": { label: "Community post added to social posts", category: "Deals" },
  "community_post.created": { label: "Community deal created", category: "Deals" },
  "community_post.edited": { label: "Community deal edited", category: "Deals" },
  "community_post.removed": { label: "Community deal removed", category: "Deals" },
  "enquiry.create": { label: "Enquiry created", category: "Deals" },
  "enquiry.update": { label: "Enquiry edited", category: "Deals" },
  "enquiry.delete": { label: "Enquiry deleted", category: "Deals" },
  "task.reassign": { label: "Task reassigned", category: "Deals" },
  "ticket.reassign": { label: "Ticket reassigned", category: "Deals" },
  // Quotes
  "quote.create": { label: "Quote created", category: "Quotes" },
  "quote.update": { label: "Quote edited", category: "Quotes" },
  "quote.delete": { label: "Quote deleted", category: "Quotes" },
  // Bookings
  "booking.create": { label: "Booking created", category: "Bookings" },
  "booking.update": { label: "Booking edited", category: "Bookings" },
  "booking.delete": { label: "Booking deleted", category: "Bookings" },
  "isell.check.requested": { label: "iSell check requested", category: "Bookings" },
  "isell.import.created": { label: "Booking created from iSell", category: "Bookings" },
  "isell.import.review": { label: "iSell import needs a check", category: "Bookings" },
  "isell.import.cancelled": { label: "iSell import cancelled", category: "Bookings" },
  "catalogue.added_from_isell": { label: "Hotel or resort added from iSell", category: "Bookings" },
  "isell.operator_alias.saved": { label: "iSell operator remembered", category: "Bookings" },
  "isell.operator_alias.removed": { label: "iSell operator forgotten", category: "Bookings" },
  "isell.booking.updated": { label: "Booking updated from iSell", category: "Bookings" },
  "isell.payment.recorded": { label: "Payment recorded from iSell", category: "Bookings" },
  "isell.payment.moved": { label: "Payment moved to a re-imported booking", category: "Bookings" },
  "isell.payment.linked": { label: "Payment matched to an iSell receipt", category: "Bookings" },
  "isell.payment.replaced": { label: "iSell top-up replaced by receipts", category: "Bookings" },
  "departure.paid": { label: "Booking marked fully paid", category: "Bookings" },
  "balance.payment_recorded": { label: "Payment recorded", category: "Bookings" },
  "balance.payment_edited": { label: "Payment edited", category: "Bookings" },
  "balance.payment_deleted": { label: "Payment deleted", category: "Bookings" },
  "balance.due_moved": { label: "Balance due date moved", category: "Bookings" },
  "balance.reminder_sent": { label: "Balance reminder sent", category: "Bookings" },
  "balance.reminders_bulk": { label: "Balance reminders sent in bulk", category: "Bookings" },
  "balance.legacy_paid_undone": { label: "Paid mark undone", category: "Bookings" },
  // Clients
  "client.create": { label: "Client created", category: "Clients" },
  "client.update": { label: "Client edited", category: "Clients" },
  "client.delete": { label: "Client deleted", category: "Clients" },
  "client.merge": { label: "Clients merged", category: "Clients" },
  "client.reassign": { label: "Client reassigned", category: "Clients" },
  // Team (mirrors the team change history)
  "member.role.change": { label: "Role changed", category: "Team" },
  "member.suspend": { label: "Member suspended", category: "Team" },
  "member.reactivate": { label: "Member reactivated", category: "Team" },
  "member.remove": { label: "Member removed", category: "Team" },
  "member.branch.assign": { label: "Member moved to a branch", category: "Team" },
  "member.branch.unassign": { label: "Member removed from a branch", category: "Team" },
  "member.profile.update": { label: "Member profile edited", category: "Team" },
  "invite.send": { label: "Invite sent", category: "Team" },
  "invite.resend": { label: "Invite re-sent", category: "Team" },
  "invite.revoke": { label: "Invite cancelled", category: "Team" },
  "homeworker.share.change": { label: "Homeworker share changed", category: "Team" },
  "homeworker.archive": { label: "Homeworker archived", category: "Team" },
  // Agent brief 1-to-1 notes: who saved a note about whom, never the text.
  "agent_brief.note_update": { label: "Agent brief notes saved", category: "Team" },
  // Settings
  "targets.business.set": { label: "Business target set", category: "Settings" },
  "targets.shop.set": { label: "Shop target set", category: "Settings" },
  "targets.agent.set": { label: "Agent target set", category: "Settings" },
  "targets.homeworker.self": { label: "Homeworker target set by the homeworker", category: "Settings" },
  "targets.homeworker.override": { label: "Homeworker target overridden", category: "Settings" },
  "targets.homeworker.revert": { label: "Homeworker target reverted", category: "Settings" },
  "targets.bookings.set": { label: "Bookings target set", category: "Settings" },
  "targets.breakeven.set": { label: "Break-even set", category: "Settings" },
  "settings.agency.update": { label: "Agency profile edited", category: "Settings" },
  "settings.branch.create": { label: "Branch created", category: "Settings" },
  "settings.branch.update": { label: "Branch edited", category: "Settings" },
  "settings.branch.delete": { label: "Branch deleted", category: "Settings" },
  "settings.template.change": { label: "Template or text changed", category: "Settings" },
  "settings.messages.change": { label: "Message settings changed", category: "Settings" },
  "settings.integration.change": { label: "Integration changed", category: "Settings" },
  "settings.ai.change": { label: "AI assistant settings changed", category: "Settings" },
  // iSell booking check (Grok Bot). Never carries a token, a secret or the webhook address.
  "isell.token.create": { label: "iSell access token created", category: "Settings" },
  "isell.token.revoke": { label: "iSell access token revoked", category: "Settings" },
  "isell.routine.update": { label: "Grok routine changed", category: "Settings" },
  // iSell run by the platform Grok Bot: Travana staff change the agency's mode or connection; the bot reports a problem.
  "isell.platform.mode": { label: "iSell checks mode changed by Travana", category: "Settings" },
  "isell.platform.connected": { label: "iSell connected by Travana", category: "Settings" },
  "isell.platform.paused": { label: "iSell checks paused", category: "Settings" },
  "isell.platform.resumed": { label: "iSell checks resumed", category: "Settings" },
  // iSell reader: the agency's own iSell login (never carries the username or password).
  "isell.login.set": { label: "iSell login saved", category: "Settings" },
  "isell.login.removed": { label: "iSell login removed", category: "Settings" },
  "isell.login.tested": { label: "iSell login tested", category: "Settings" },
  "isell.trading_name.confirmed": { label: "iSell trading name confirmed", category: "Settings" },
  "isell.trading_name.reset": { label: "iSell trading name reset", category: "Settings" },
  // Billing actions by the agency owner (a person acts)
  "billing.checkout.started": { label: "Checkout started", category: "Settings" },
  "billing.plan.changed": { label: "Plan changed", category: "Settings" },
  "billing.plan.scheduled": { label: "Plan change scheduled", category: "Settings" },
  "billing.plan.schedule_canceled": { label: "Scheduled plan change canceled", category: "Settings" },
  "billing.payment_method.setup_started": { label: "Payment method setup started", category: "Settings" },
  "billing.promo.applied": { label: "Promo code applied", category: "Settings" },
  "billing.subscription.paused": { label: "Plan paused", category: "Settings" },
  "billing.subscription.resumed": { label: "Plan resumed", category: "Settings" },
  "billing.subscription.cancel_scheduled": { label: "Plan cancellation scheduled", category: "Settings" },
  "billing.subscription.cancel_undone": { label: "Plan cancellation undone", category: "Settings" },
  "billing.invoice.emailed": { label: "Invoice emailed", category: "Settings" },
  // Billing events reported by Stripe (no person acts: the actor is blank)
  "billing.checkout.completed": { label: "Checkout completed", category: "Settings" },
  "billing.subscription.changed": { label: "Subscription updated", category: "Settings" },
  "billing.subscription.canceled": { label: "Subscription ended", category: "Settings" },
  "billing.invoice.updated": { label: "Invoice updated", category: "Settings" },
  "billing.invoice.paid": { label: "Invoice paid", category: "Settings" },
  "billing.payment.failed": { label: "Payment failed", category: "Settings" },
  "billing.payment.action_required": { label: "Payment needs confirmation", category: "Settings" },
  "billing.payment_method.changed": { label: "Payment method changed", category: "Settings" },
  "billing.details.updated": { label: "Billing details updated", category: "Settings" },
  "billing.seats.over_limit": { label: "More people than the plan's seats", category: "Settings" },
  // Messages sent by staff (channel, purpose and client only; never the text)
  "message.quote_link": { label: "Quote link sent", category: "Messages" },
  "message.portal_signin": { label: "Portal sign-in sent", category: "Messages" },
  "message.send": { label: "Message sent", category: "Messages" },
  // Exports
  "export.csv": { label: "CSV exported", category: "Exports" },
} as const satisfies Record<string, ActionDef>;

export type ActivityAction = keyof typeof ACTIVITY_ACTIONS;

export const ACTIVITY_ACTION_KEYS = Object.keys(ACTIVITY_ACTIONS) as ActivityAction[];

export function isActivityAction(value: string): value is ActivityAction {
  return Object.prototype.hasOwnProperty.call(ACTIVITY_ACTIONS, value);
}

/** Readable label for an action key; an unknown key (a newer server) falls back to the key itself. */
export function activityActionLabel(action: string): string {
  return isActivityAction(action) ? ACTIVITY_ACTIONS[action].label : action;
}

export function activityActionCategory(action: string): ActivityCategory | null {
  return isActivityAction(action) ? ACTIVITY_ACTIONS[action].category : null;
}

/** Every action key in a category, for the category filter chips. */
export function activityActionsInCategory(category: ActivityCategory): ActivityAction[] {
  return ACTIVITY_ACTION_KEYS.filter((key) => ACTIVITY_ACTIONS[key].category === category);
}

export const ACTIVITY_PAGE_SIZE = 25;
export const ACTIVITY_MAX_PAGE_SIZE = 100;

/** One row of the log as the page shows it. */
export interface ActivityLogItem {
  id: string;
  orgId: string | null;
  orgName: string | null;
  actorUserId: string | null;
  actorName: string | null;
  /** True when a Super Admin took the action while inside the agency. */
  impersonated: boolean;
  action: string;
  category: ActivityCategory | null;
  label: string;
  entityType: string | null;
  entityId: string | null;
  entityLabel: string | null;
  summary: string | null;
  metadata: Record<string, unknown> | null;
  /** ISO timestamp (UTC); the page shows it in UK time. */
  createdAt: string;
}

export interface ActivityLogPage {
  items: ActivityLogItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ActivityLogActor {
  id: string;
  name: string;
}

export interface ActivityLogOptions {
  actors: ActivityLogActor[];
  entityTypes: string[];
}
