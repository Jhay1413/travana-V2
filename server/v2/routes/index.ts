import { Router } from 'express';
import { isAuthenticated, requireDealFinder, requirePlatformAdmin } from '../middlewares/auth';
import { orgBranchScope } from '../middlewares/org-branch-scope';
import { denyOrgRole } from '../middlewares/auth/require-org-role';
import { restrictReferralAgent } from '../middlewares/auth/referral-gate';
import { errorHandler } from '../middlewares/error.middleware';

import onboardingRoutes from '../modules/onboarding/onboarding.routes';
import agencyProfileRoutes from '../modules/agency-profile/agency-profile.routes';
import userRoutes from '../modules/user/user.routes';
import clientRoutes from '../modules/client/client.routes';
import clientFileRoutes from '../modules/client/client-file.routes';
import transactionRoutes from '../modules/transaction/transaction.routes';
import quoteRoutes from '../modules/quote/quote.routes';
import bookingRoutes from '../modules/booking/booking.routes';
import bookingUpsellRoutes from '../modules/booking/booking-upsell.routes';
import enquiryRoutes from '../modules/enquiry/enquiry.routes';
import noteRoutes from '../modules/note/note.routes';
import noteAttachmentRoutes from '../modules/note/note-attachment.routes';
import tourOperatorRoutes from '../modules/tour-operator/tour-operator.routes';
import airportRoutes from '../modules/airport/airport.routes';
import ticketRoutes from '../modules/ticket/ticket.routes';
import ticketAttachmentRoutes from '../modules/ticket/ticket-attachment.routes';
import ticketReplyRoutes from '../modules/ticket/ticket-reply.routes';
import notificationRoutes from '../modules/notification/notification.routes';
import dashboardRoutes from '../modules/dashboard/dashboard.routes';
import branchOverviewRoutes from '../modules/branch-overview/branch-overview.routes';
import organizationOverviewRoutes from '../modules/organization-overview/organization-overview.routes';
import dailyBriefRoutes from '../modules/daily-brief/daily-brief.routes';
import agentBriefRoutes from '../modules/agent-brief/agent-brief.routes';
import reportsRoutes from '../modules/reports/reports.routes';
import favoriteRoutes from '../modules/favorite/favorite.routes';
import taskRoutes from '../modules/task/task.routes';
import tagRoutes from '../modules/tag/tag.routes';
import chatRoutes from '../modules/chat/chat.routes';
import conversationsRoutes from '../modules/conversations/conversations.routes';
import portalInboxRoutes from '../modules/portal-inbox/portal-inbox.routes';
import messagesRoutes from '../modules/messages/messages.routes';
import conversationIntegrationRoutes from '../modules/conversation-integration/conversation-integration.routes';
import { sendSevenContext } from '../modules/conversation-integration/conversation-integration.middleware';
import channelsRoutes from '../modules/channels/channels.routes';
import whatsappTemplatesRoutes from '../modules/whatsapp-templates/whatsapp-templates.routes';
import whatsappUpdatesRoutes from '../modules/whatsapp-updates/whatsapp-updates.routes';
import messageCentreRoutes from '../modules/message-centre/message-centre.routes';
import messageTemplatesRoutes from '../modules/message-templates/message-templates.routes';
import quickRepliesRoutes from '../modules/quick-replies/quick-replies.routes';
import quoteMessageRoutes from '../modules/quote-message/quote-message.routes';
import autoMessagesRoutes from '../modules/auto-messages/auto-messages.routes';
import customerMessagingRoutes from '../modules/customer-messaging/customer-messaging.routes';
import customerMessagingStaffRoutes from '../modules/customer-messaging/customer-messaging-staff.routes';
import commentsRoutes from '../modules/comments/comments.routes';
import contactLinkRoutes from '../modules/contact-link/contact-link.routes';
import sendsevenWebhookRoutes from '../modules/sendseven-webhook/sendseven-webhook.routes';
import billingWebhookRoutes from '../modules/billing/billing-webhook.routes';
import billingRoutes from '../modules/billing/billing.routes';
import botConfigRoutes from '../modules/bot-config/bot-config.routes';
import knowledgeBaseRoutes from '../modules/knowledge-base/knowledge-base.routes';
import inboxesRoutes from '../modules/inboxes/inboxes.routes';
import socialPostRoutes from '../modules/social-post/social-post.routes';
import communityPostRoutes from '../modules/community-post/community-post.routes';
import dealFinderRoutes from '../modules/deal-finder/deal-finder.routes';
import communityPostIngestRoutes from '../modules/community-post-ingest/community-post-ingest.routes';
import integrationTokenRoutes from '../modules/integration-token/integration-token.routes';
import grokRoutineRoutes from '../modules/grok-routine/grok-routine.routes';
import isellSettingsRoutes from '../modules/isell-settings/isell-settings.routes';
import isellImportRoutes from '../modules/isell-import/isell-import.routes';
import isellCheckRoutes from '../modules/isell-check/isell-check.routes';
import isellCheckStaffRoutes from '../modules/isell-check/isell-check-staff.routes';
import socialSettingsRoutes from '../modules/social-settings/social-settings.routes';
import imageUpscaleRoutes from '../modules/image-upscale/image-upscale.routes';
import emailRoutes from '../modules/email/email.routes';
import facebookRoutes from '../modules/facebook/facebook.routes';
import opportunitiesRoutes from '../modules/opportunities/opportunities.routes';
import tripExplorerRoutes from '../modules/trip-explorer/trip-explorer.routes';
import revenueRoutes from '../modules/revenue/revenue.routes';
import forwardsRoutes from '../modules/forwards/forwards.routes';
import targetsRoutes from '../modules/targets/targets.routes';
import searchRoutes from '../modules/search/search.routes';
import referralRoutes from '../modules/referral/referral.routes';
import referralPayoutRoutes from '../modules/referral/referral-payout.routes';
import referralWithdrawalRoutes from '../modules/referral/referral-withdrawal.routes';
import walletRoutes from '../modules/wallet/wallet.routes';
import smsRoutes from '../modules/sms/sms.routes';
import neonClientRoutes from '../modules/neon-client/neon-client.routes';
import clientPassengerRoutes from '../modules/client-passenger/client-passenger.routes';
import aiAskRoutes from '../modules/ai-ask/ai-ask.routes';
import aiEnquiryRoutes from '../modules/ai-enquiry/ai-enquiry.routes';
import destinationGuruRoutes from '../modules/destination-guru/destination-guru.routes';
import jsonMapperRoutes from '../modules/json-mapper/json-mapper.routes';
import easyjetRoutes from '../modules/easyjet/easyjet.routes';
import scraperRoutes from '../modules/scraper/scraper.routes';
import announcementRoutes from '../modules/announcement/announcement.routes';
import auditRoutes from '../modules/audit/audit.routes';
import feedbackRoutes from '../modules/feedback/feedback.routes';
import hrRoutes from '../modules/hr/hr.routes';
import agentProfileRoutes from '../modules/agent-profile/agent-profile.routes';
import { bookingChecklistRoutes, clientBookingChecklistRoutes } from '../modules/booking-checklist/booking-checklist.routes';
import departuresRoutes from '../modules/departures/departures.routes';
import balancesRoutes from '../modules/balances/balances.routes';
import hubPostRoutes from '../modules/hub-post/hub-post.routes';
import adminImportRoutes from '../modules/admin-import/admin-import.routes';
import quoteShareRoutes from '../modules/quote-share/quote-share.routes';
import portalRoutes from '../modules/portal/portal.routes';
import branchRoutes from '../modules/branch/branch.routes';
import homeworkerRoutes from '../modules/homeworker/homeworker.routes';
import organizationRoutes from '../modules/organization/organization.routes';
import planRoutes from '../modules/plan/plan.routes';
import inviteRoutes from '../modules/invite/invite.routes';
import platformAdminRoutes from '../modules/platform-admin/platform-admin.routes';
import userOrgRolesRoutes from '../modules/user-org-roles/user-org-roles.routes';
import lookupRoutes from '../lookup/lookup.routes';
import settingsRoutes from '../settings';
import travelDataRoutes from '../modules/travel-data/travel-data.routes';
import fileRoutes from '../modules/files/file.routes';
import trainingRoutes from '../modules/training/training.routes';
import internalChatRoutes from '../modules/internal-chat/internal-chat.routes';
import realtimeRoutes from '../realtime/realtime.routes';
import usageRoutes from '../modules/usage/usage.routes';
import activityLogRoutes from '../modules/activity-log/activity-log.routes';
import { activityRequestContext } from '../modules/activity-log/activity-log.request-context';

const router = Router();
// restrictReferralAgent is default-deny for referral agents (Affiliate Hub only), see referral-gate.ts.
const auth = [isAuthenticated, orgBranchScope, restrictReferralAgent] as const;
// Homeworkers get everything an agent can, except social posting and the inbox.
const noHomeworker = denyOrgRole(['homeworker']);

// Gives services the caller's IP and browser for the activity log without passing the request down.
router.use(activityRequestContext);

router.use('/files',              fileRoutes);
router.use('/onboarding',         onboardingRoutes);
// Public: SendSeven webhook receiver — signature-verified, no session auth.
router.use('/sendseven-webhook',  sendsevenWebhookRoutes);
// Public: Stripe webhook receiver (POST /billing/stripe-webhook) — signature-verified on the raw body, no session auth.
router.use('/billing',            billingWebhookRoutes);
// Public: community-post ingest from the AI scraper — HMAC-signature-verified (COMMUNITY_INGEST_SECRET), no session auth.
router.use('/ingest/community-posts', communityPostIngestRoutes);
// Public: iSell booking checks pushed by an agency's Grok Bot — Bearer integration token (one per agency), per-IP and per-token rate limits, no session auth.
router.use('/isell',              isellCheckRoutes);
router.use('/users',              ...auth, userRoutes);
router.use('/branches',           ...auth, branchRoutes);
router.use('/homeworkers',        ...auth, homeworkerRoutes);
router.use('/organizations',      organizationRoutes);
router.use('/agency-profile',     agencyProfileRoutes);
router.use('/plans',              ...auth, planRoutes);
router.use('/invites',            inviteRoutes);
router.use('/clients',            ...auth, clientRoutes);
router.use('/client-files',       ...auth, clientFileRoutes);
router.use('/transactions',       ...auth, transactionRoutes);
router.use('/quotes',             ...auth, quoteRoutes);
// The iSell panel of a booking: declared before /bookings so the booking router never sees this path.
router.use('/bookings/:bookingId/isell-checks', ...auth, isellCheckStaffRoutes);
router.use('/bookings',           ...auth, bookingRoutes);
// Agency owner: create / list / revoke the Bearer tokens integrations (Grok Bot) use.
router.use('/integration-tokens', ...auth, integrationTokenRoutes);
// Agency owner: the Grok routine webhook (URL, signing secret, on/off) and a signed test send.
router.use('/grok-routine',       ...auth, grokRoutineRoutes);
router.use('/isell-settings',     ...auth, isellSettingsRoutes);
// "New booking from HAY": reads an iSell booking with Travana's own reader and creates it (shop staff only; see the router).
router.use('/isell-imports',      ...auth, isellImportRoutes);
router.use('/upsells',            ...auth, bookingUpsellRoutes);
router.use('/enquiries',          ...auth, enquiryRoutes);
router.use('/notes',              ...auth, noteRoutes);
router.use('/note-attachments',   ...auth, noteAttachmentRoutes);
router.use('/tour-operators',     ...auth, tourOperatorRoutes);
router.use('/airports',           ...auth, airportRoutes);
router.use('/tickets',            ...auth, ticketRoutes);
router.use('/attachments',        ...auth, ticketAttachmentRoutes);
router.use('/replies',            ...auth, ticketReplyRoutes);
router.use('/notifications',      ...auth, notificationRoutes);
router.use('/dashboard',          ...auth, dashboardRoutes);
router.use('/branch-overview',    ...auth, branchOverviewRoutes);
router.use('/organization-overview', ...auth, organizationOverviewRoutes);
router.use('/daily-brief',        ...auth, dailyBriefRoutes);
router.use('/agent-brief',        ...auth, agentBriefRoutes);
router.use('/reports',            ...auth, reportsRoutes);
router.use('/favorites',          ...auth, favoriteRoutes);
router.use('/tasks',              ...auth, taskRoutes);
router.use('/tags',               ...auth, tagRoutes);
router.use('/chat',               ...auth, chatRoutes);
router.use('/conversation-integration', isAuthenticated, requirePlatformAdmin, conversationIntegrationRoutes);
router.use('/conversations',      ...auth, noHomeworker, sendSevenContext, conversationsRoutes);
// Customer portal chats shown in the Inbox as "portal:<clientId>": same staff as the Inbox, but no SendSeven context.
router.use('/portal-conversations', ...auth, noHomeworker, portalInboxRoutes);
router.use('/messages',           ...auth, noHomeworker, sendSevenContext, messagesRoutes);
router.use('/channels',           ...auth, noHomeworker, sendSevenContext, channelsRoutes);
router.use('/whatsapp-templates', ...auth, noHomeworker, sendSevenContext, whatsappTemplatesRoutes);
router.use('/whatsapp-updates',   ...auth, noHomeworker, sendSevenContext, whatsappUpdatesRoutes);
// Messages page (managers only; each router applies the page-role guard itself, quick-replies per route group).
router.use('/message-centre',     ...auth, noHomeworker, sendSevenContext, messageCentreRoutes);
router.use('/message-templates',  ...auth, noHomeworker, sendSevenContext, messageTemplatesRoutes);
router.use('/quick-replies',      ...auth, noHomeworker, quickRepliesRoutes);
router.use('/quote-message',      ...auth, noHomeworker, sendSevenContext, quoteMessageRoutes);
router.use('/auto-messages',      ...auth, noHomeworker, sendSevenContext, autoMessagesRoutes);
// Staff sends, "Send by" availability and the message history (any staff member, homeworkers included): declared
// first on the same path; its three paths answer here, everything else falls through to the manager-only settings.
router.use('/customer-messaging', customerMessagingStaffRoutes);
router.use('/customer-messaging', ...auth, noHomeworker, customerMessagingRoutes);
router.use('/comments',           ...auth, noHomeworker, sendSevenContext, commentsRoutes);
router.use('/contact-links',      ...auth, contactLinkRoutes);
router.use('/bot-config',         ...auth, botConfigRoutes);
router.use('/knowledge-base',     ...auth, knowledgeBaseRoutes);
router.use('/inboxes',            ...auth, noHomeworker, sendSevenContext, inboxesRoutes);
router.use('/social-posts',       ...auth, noHomeworker, socialPostRoutes);
router.use('/social-settings',    ...auth, noHomeworker, socialSettingsRoutes);
// Platform-wide deal posts from the scraper; same access as social posts (homeworkers refused).
router.use('/community-posts',    ...auth, noHomeworker, communityPostRoutes);
// Deal finders (no agency): their own small API. Staff and platform admins get 403 here; Deal finders get 403 on every staff mount above.
router.use('/deal-finder',        isAuthenticated, requireDealFinder, dealFinderRoutes);
router.use('/image-upscale',      ...auth, imageUpscaleRoutes);
router.use('/emails',             ...auth, emailRoutes);
router.use('/facebook',           ...auth, facebookRoutes);
router.use('/opportunities',      ...auth, opportunitiesRoutes);
router.use('/trip-explorer',      ...auth, tripExplorerRoutes);
router.use('/revenue',           ...auth, revenueRoutes);
router.use('/forwards',           ...auth, forwardsRoutes);
router.use('/targets',            ...auth, targetsRoutes);
router.use('/search',             ...auth, searchRoutes);
router.use('/referrals',          ...auth, referralRoutes);
router.use('/referral-payouts',   ...auth, referralPayoutRoutes);
router.use('/referral-withdrawals', ...auth, referralWithdrawalRoutes);
router.use('/wallet',             ...auth, walletRoutes);
router.use('/sms',                ...auth, smsRoutes);
router.use('/neon-clients/:clientId/passengers', ...auth, clientPassengerRoutes);
router.use('/neon-clients/:clientId/booking-checklists', ...auth, clientBookingChecklistRoutes);
router.use('/booking-checklists', ...auth, bookingChecklistRoutes);
router.use('/neon-clients',       ...auth, neonClientRoutes);
router.use('/ai',                 ...auth, aiAskRoutes);
router.use('/ai-enquiry',         ...auth, aiEnquiryRoutes);
router.use('/destination-guru',   ...auth, destinationGuruRoutes);
// ...auth, not isAuthenticated alone: the mapper find-or-creates tour operators,
// which are org-owned, so it needs orgBranchScope to populate req.orgId. Without
// it every lookup ran org-blind and every created row landed with a null org.
router.use('/json-mapper',        ...auth, jsonMapperRoutes);
router.use('/easyjet',            ...auth, easyjetRoutes);
router.use('/scrapers',           ...auth, scraperRoutes);
router.use('/announcements',      ...auth, announcementRoutes);
router.use('/audit',              ...auth, auditRoutes);
router.use('/feedback',           ...auth, feedbackRoutes);
router.use('/hr',                 ...auth, hrRoutes);
router.use('/agent-profile',      ...auth, agentProfileRoutes);
router.use('/departures',         ...auth, departuresRoutes);
router.use('/balances',           ...auth, balancesRoutes);
router.use('/hub-posts',          ...auth, hubPostRoutes);
router.use('/admin',              ...auth, adminImportRoutes);
router.use('/quote-share',        ...auth, quoteShareRoutes);
router.use('/portal',             portalRoutes);
router.use('/platform-admin',     isAuthenticated, platformAdminRoutes);
router.use('/user-org-roles',     ...auth, userOrgRolesRoutes);
router.use('/lookup',             lookupRoutes);
router.use('/settings',           ...auth, settingsRoutes);
// Travel data page reads (agency owners + Super Admin); edits go through /settings above.
router.use('/travel-data',        ...auth, travelDataRoutes);
router.use('/training',           ...auth, trainingRoutes);
router.use('/internal-chat',      ...auth, internalChatRoutes);
router.use('/realtime',           ...auth, realtimeRoutes);
router.use('/usage',              ...auth, usageRoutes);
// Agency Billing page reads (owner only). The public Stripe webhook above shares the /billing prefix; it only answers POST /stripe-webhook.
router.use('/billing',            ...auth, billingRoutes);
// Per-agency audit log: agency owners (own agency) and platform admins (all); the router itself refuses everyone else.
router.use('/activity-log',       ...auth, activityLogRoutes);

// v2 error handler — must be LAST so it catches errors from every v2 route above.
// Without this, v2 errors bubble to the global v1 errorHandler, whose `instanceof
// AppError` check fails against the v2 AppError class and turns every operational
// error (404/400/409) into a generic 500.
router.use(errorHandler);

export default router;
