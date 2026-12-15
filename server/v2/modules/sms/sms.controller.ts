import { formatUkDate, placeholderBalanceDueDate } from '../../utils/balance-due';
import { maskLoginCodes } from '../../utils/mask-login-code';
import { Request, Response } from 'express';
import crypto from 'crypto';
import { asyncHandler } from '../../utils/async-handler';
import { successResponse } from '../../utils/response';
import { AppError } from '../../utils/error-handler';
import { smsRepository } from './sms.repository';
import {
  pingSmsConnection,
  sendSms,
  mergeTemplate,
  normalisePhone,
  consumeSmsCredit,
  attachChargeToMessage,
  resolveQuoteToken,
  buildPublicQuoteUrl,
  buildPortalLink,
  buildQuoteUrl,
  buildMagicLoginQuoteUrl,
} from './sms.service';
import { autoMessagesGate } from '../auto-messages/auto-messages-gate.service';
import { withAgencySignature } from '../customer-messaging/customer-messaging.seeds';
import {
  platformAdminCreditsRepository,
  startOfMonthUtc,
} from '../platform-admin/platform-admin-credits.repository';
import { MAGIC_LINK_TTL_MS } from '../portal/portal-auth';
import { portalLoginTokenRepository } from '../portal/portal-login-token.repository';
import bcrypt from 'bcryptjs';
import { neonClientRepository } from '../neon-client/neon-client.repository';
import { userRepository } from '../user/user.repository';
import { getUserId } from '../../utils/get-user-id';
import { getScope, hasAnyRole, type OrgRole, type Scope } from '../../utils/scope';
import { smsAuditService } from "./sms-audit.service";

const BULK_CONFIRM_THRESHOLD = 25;
const MAX_RECIPIENTS_PER_REQUEST = 500;
const IDEMPOTENCY_WINDOW_MS = 60_000;
const recentSendKeys = new Map<string, number>();

function pruneIdempotencyCache() {
  const now = Date.now();
  recentSendKeys.forEach((ts, k) => { if (now - ts > IDEMPOTENCY_WINDOW_MS) recentSendKeys.delete(k); });
}

function buildIdempotencyKey(payload: unknown, userId: string): string {
  return crypto.createHash('sha256').update(JSON.stringify({ payload, userId })).digest('hex');
}

function effectiveOrgId(scope: Scope): string | null {
  return scope.orgRole === 'platform_admin' ? null : (scope.orgId || null);
}

function formatGbp(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  if (Number.isNaN(n)) return '';
  return `£${n.toFixed(2)}`;
}

const DEFAULT_TEMPLATES = [
  { name: 'Weekly Deals', category: 'weekly_deals' as const, body: 'Hi {{first_name}}, this week\'s hottest holiday deals just dropped. Check them out: {{portal_link}} - {{company_name}}', autoTrigger: 'manual' as const },
  { name: 'Balance Due Reminder', category: 'balance_due' as const, body: 'Hi {{first_name}}, a friendly reminder that your balance of {{balance_due}} for your {{destination}} trip is due by {{balance_due_date}}. Reply or call us if you need help. - {{company_name}}', autoTrigger: 'days_before_departure' as const },
  { name: 'Booking Confirmation', category: 'booking_confirmation' as const, body: 'Hi {{first_name}}, your booking to {{destination}} is confirmed! Reference: {{hays_ref}}. We\'ll be in touch with next steps. - {{company_name}}', autoTrigger: 'on_booking_create' as const },
  { name: 'Tickets Ready', category: 'tickets_ready' as const, body: 'Hi {{first_name}}, great news - your tickets for {{destination}} are ready! Log in to your portal to view: {{portal_link}} - {{company_name}}', autoTrigger: 'manual' as const },
  { name: 'Portal Login', category: 'portal_login' as const, body: 'Hi {{first_name}}, your client portal is ready. Log in here: {{portal_link}} (use your email and the PIN we shared). - {{company_name}}', autoTrigger: 'on_pin_set' as const },
  { name: 'Quote Link', category: 'quote_link' as const, body: "Hi {{first_name}}, your quote is ready. Tap to view it instantly: {{quote_url}} (you'll set a secure PIN on first visit). - {{company_name}}", autoTrigger: 'manual' as const },
];

/** Seed the default template set for a single org if any are missing. */
async function ensureSeed(orgId: string) {
  for (const t of DEFAULT_TEMPLATES) {
    const existing = await smsRepository.findTemplateByCategory(orgId, t.category);
    if (existing) continue;
    await smsRepository.createTemplate({
      orgId,
      name: t.name, category: t.category, body: t.body, autoTrigger: t.autoTrigger, active: true,
      triggerDaysBefore: t.category === 'balance_due' ? 14 : null, triggerWeekday: null, triggerHour: null, createdBy: null,
    });
  }
}

async function loadActor(req: Request) {
  const userId = getUserId(req);
  if (!userId) throw new AppError('Not authenticated', 401);
  const u = await userRepository.findById(userId);
  if (!u) throw new AppError('User not found', 404);
  const orgRole  = req.orgRole || '';
  const orgRoles = (req.orgRoles ?? (orgRole ? [orgRole] : [])) as OrgRole[];
  const orgId = hasAnyRole(orgRoles, ['platform_admin']) ? null : (req.orgId || null);
  if (!hasAnyRole(orgRoles, ['platform_admin']) && !orgId) {
    throw new AppError('No organisation context', 403);
  }
  return { user: u, userId, orgId, orgRole, orgRoles, legacyRole: (u.role || '').toLowerCase() };
}

const SENDER_ROLES: OrgRole[] = ['platform_admin', 'org_admin', 'branch_manager', 'agent', 'homeworker'];
const MANAGER_ROLES: OrgRole[] = ['platform_admin', 'org_admin', 'branch_manager'];

/** Send / read access: any org member (admin, manager, agent, homeworker). */
async function requireSenderAccess(req: Request) {
  const actor = await loadActor(req);
  const allowedByLegacyRole =
    actor.legacyRole === 'admin' || actor.legacyRole === 'manager' || actor.legacyRole === 'agent';
  if (!hasAnyRole(actor.orgRoles, SENDER_ROLES) && !allowedByLegacyRole) {
    throw new AppError('Not authorised to use texts', 403);
  }
  return { user: actor.user, userId: actor.userId, orgId: actor.orgId };
}

/** Manage templates + opt-in: admin / manager only. */
async function requireAdminOrManager(req: Request) {
  const actor = await loadActor(req);
  const allowedByLegacyRole = actor.legacyRole === 'admin' || actor.legacyRole === 'manager';
  if (!hasAnyRole(actor.orgRoles, MANAGER_ROLES) && !allowedByLegacyRole) {
    throw new AppError('Only Admin or Manager can manage texts', 403);
  }
  return { user: actor.user, userId: actor.userId, orgId: actor.orgId };
}

/**
 * The automatic triggers. A template with one of these is the on/off switch of a customer message type on BOTH channels
 * (WhatsApp too), so changing one is a manager decision, held to the same rule as the Integrations settings:
 * org admin, branch manager or platform admin by organisation role, and never a homeworker. (The legacy user.role
 * shortcut that manual templates still accept does not count here.)
 */
const AUTO_TRIGGERS: ReadonlySet<string> = new Set(['on_booking_create', 'on_pin_set', 'days_before_departure']);
const isAutoTrigger = (value: unknown): boolean => typeof value === 'string' && AUTO_TRIGGERS.has(value);

function assertMayChangeAutomaticMessages(req: Request): void {
  const roles = (req.orgRoles && req.orgRoles.length > 0 ? req.orgRoles : [req.orgRole ?? '']) as OrgRole[];
  if (roles.includes('homeworker') || !hasAnyRole(roles, MANAGER_ROLES)) {
    throw new AppError('Only managers can change automatic messages', 403);
  }
}

/**
 * Magic-login quote link: a short single-use code rides in the URL so tapping it
 * logs the client straight into the portal and lands on their quote — no typing
 * a PIN, and no long-lived token sitting in the SMS. The link itself is built by sms.service.
 */
async function buildAutoLoginQuoteUrl(clientId: string, token: string): Promise<string> {
  const code = await portalLoginTokenRepository.create(clientId, MAGIC_LINK_TTL_MS, 'staff');
  return buildMagicLoginQuoteUrl(code, token);
}

/** Random 4-digit portal PIN, zero-padded (matches the /^\d{4}$/ login rule). */
function generatePin(): string {
  return String(crypto.randomInt(0, 10000)).padStart(4, '0');
}

async function buildContextForClient(
  client: any,
  opts?: { ensurePin?: boolean; autoLoginQuote?: boolean; publicQuoteLink?: boolean; quoteId?: string; companyName?: string },
) {
  const ctx: any = {
    first_name: client.firstName, last_name: client.surename, portal_link: buildPortalLink(),
    // The sending agency's own name, from data; empty when unknown. Never a fixed brand.
    company_name: opts?.companyName ?? '', destination: '', departure_date: '', balance_due: '', balance_due_date: '', hays_ref: '', supplier_ref: '', quote_url: '',
    portal_email: '', portal_pin: '', portal_credentials: '',
  };

  // Portal login credentials. The email is plaintext and always available; the
  // PIN is bcrypt-hashed in the DB and unrecoverable, so the only PIN we can
  // ever put in a message is one we mint right here. We only ever seed when the
  // client has none yet (first-time setup); clients who already have a PIN keep
  // it and are pointed at "the PIN we shared".
  const email = (client.email ?? '').trim();
  ctx.portal_email = email;
  if (opts?.autoLoginQuote && !client.portalPin) {
    // Quote auto-login flow: the client has no PIN yet. No default PIN is written (nothing known is ever stored):
    // they are flagged to choose their own at the portal PIN gate after tapping the link, which signs them in.
    // Until then no PIN matches, so PIN sign-in simply fails for them.
    try {
      await neonClientRepository.setPortalPin(client.id, null, { mustChange: true });
    } catch { /* best-effort */ }
  } else if (opts?.ensurePin && email && !client.portalPin) {
    try {
      const pin = generatePin();
      const hash = await bcrypt.hash(pin, 10);
      await neonClientRepository.setPortalPin(client.id, hash);
      ctx.portal_pin = pin;
    } catch { /* best-effort: fall back to the "PIN we shared" wording below */ }
  }
  if (email) {
    ctx.portal_credentials = ctx.portal_pin
      ? `your email ${email} and PIN ${ctx.portal_pin}`
      : `your email ${email} and the PIN we shared`;
  }
  try {
    const bookingRow = await smsRepository.findLatestActiveBookingForClient(client.id);
    if (bookingRow) {
      ctx.hays_ref = bookingRow.hays_ref ?? '';
      ctx.supplier_ref = bookingRow.supplier_ref ?? '';
      ctx.departure_date = formatUkDate(bookingRow.travel_date);
      ctx.destination = bookingRow.title ?? '';
      const sales = bookingRow.sales_price ? parseFloat(String(bookingRow.sales_price)) : 0;
      const deposit = bookingRow.discounts ? parseFloat(String(bookingRow.discounts)) : 0;
      const balance = Math.max(0, sales - deposit);
      if (sales > 0) ctx.balance_due = formatGbp(balance);
      // Placeholder rule carried over from the original reminder (see balance-due.ts): departure minus 14 days.
      const due = placeholderBalanceDueDate(bookingRow.travel_date);
      if (due) ctx.balance_due_date = formatUkDate(due);
    }
  } catch { /* best-effort */ }
  try {
    // Resolves to the caller-specified quote (validated as belonging to this
    // client) when `opts.quoteId` is supplied — e.g. the Share dialog's Send
    // buttons — otherwise falls back to the client's latest tokened quote,
    // same as before. See resolveQuoteToken() for why this matters: without
    // it, texting a copy quote's link could silently resolve to a different
    // (more recently tokened) quote for the same client.
    const quoteRow = await resolveQuoteToken(client.id, opts?.quoteId);
    if (quoteRow?.token) {
      ctx.quote_url = opts?.publicQuoteLink
        ? buildPublicQuoteUrl(quoteRow.token)
        : opts?.autoLoginQuote
        ? await buildAutoLoginQuoteUrl(client.id, quoteRow.token)
        : buildQuoteUrl(quoteRow.token);
    }
  } catch (err) {
    // A caller-supplied quote that doesn't belong to this client is a real
    // rejection, not a best-effort miss — let it propagate as the 400 it is.
    if (err instanceof AppError) throw err;
    /* otherwise best-effort: leave quote_url blank */
  }
  return ctx;
}

export const smsController = {
  status: asyncHandler(async (req: Request, res: Response) => {
    await requireSenderAccess(req);
    const ping = await pingSmsConnection();
    return successResponse(res, ping, 'SMS provider status');
  }),

  listTemplates: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = await requireSenderAccess(req);
    if (orgId) await ensureSeed(orgId);
    const rows = await smsRepository.listTemplates(orgId);
    return successResponse(res, rows, 'Templates retrieved');
  }),

  previewRecipients: asyncHandler(async (req: Request, res: Response) => {
    await requireSenderAccess(req);
    const scope = getScope(req);
    const recipients = req.body?.recipients;
    if (!recipients || typeof recipients !== 'object') throw new AppError('recipients filter is required', 400);
    const clients = await smsRepository.resolveRecipients({ ...recipients, orgId: effectiveOrgId(scope) });
    const eligible = clients.filter((c) => c.smsOptIn && c.phoneNumber);
    return successResponse(res, {
      total: clients.length, eligible: eligible.length,
      skippedOptOut: clients.filter((c) => !c.smsOptIn).length,
      skippedNoPhone: clients.filter((c) => c.smsOptIn && !c.phoneNumber).length,
      confirmRequired: clients.length > BULK_CONFIRM_THRESHOLD, maxAllowed: MAX_RECIPIENTS_PER_REQUEST,
    }, 'Recipient preview');
  }),

  createTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { userId, orgId } = await requireAdminOrManager(req);
    if (!orgId) throw new AppError('Cannot create templates without an organisation context', 400);
    if (isAutoTrigger(req.body?.autoTrigger)) assertMayChangeAutomaticMessages(req);
    // Strip any org_id supplied by client — orgId is server-controlled.
    const { orgId: _ignored, ...body } = req.body ?? {};
    const row = await smsRepository.createTemplate({ ...body, orgId, createdBy: userId });
    smsAuditService.templateCreated({ orgId, userId }, row);
    return successResponse(res, row, 'Template created', 201);
  }),

  updateTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = await requireAdminOrManager(req);
    // A template that is (or becomes) an automatic trigger is the on/off switch of a customer message type.
    const existing = await smsRepository.findTemplate(req.params.id as string, orgId);
    if (isAutoTrigger(existing?.autoTrigger) || isAutoTrigger(req.body?.autoTrigger)) assertMayChangeAutomaticMessages(req);
    // Don't allow orgId reassignment via PATCH.
    const { orgId: _ignored, ...patch } = req.body ?? {};
    const row = await smsRepository.updateTemplate(req.params.id as string, orgId, patch);
    if (!row) throw new AppError('Template not found', 404);
    // Keep an existing Messages-page rule in step, so switching a text message off here also stops WhatsApp.
    if (orgId && (isAutoTrigger(existing?.autoTrigger) || isAutoTrigger(row.autoTrigger)) && ('active' in patch || 'triggerDaysBefore' in patch)) {
      await autoMessagesGate.syncRulesFromSmsRows({
        orgId,
        userId: getUserId(req) ?? null,
        touched: [existing, row].filter((r): r is NonNullable<typeof r> => Boolean(r)),
        activeChanged: 'active' in patch,
        daysChangedOnRowId: 'triggerDaysBefore' in patch ? row.id : undefined,
      });
    }
    smsAuditService.templateEdited(getScope(req), row, Object.keys(patch));
    return successResponse(res, row, 'Template updated');
  }),

  deleteTemplate: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = await requireAdminOrManager(req);
    const existing = await smsRepository.findTemplate(req.params.id as string, orgId);
    if (isAutoTrigger(existing?.autoTrigger)) assertMayChangeAutomaticMessages(req);
    await smsRepository.deleteTemplate(req.params.id as string, orgId);
    smsAuditService.templateDeleted(getScope(req), req.params.id as string, existing?.name);
    return successResponse(res, null, 'Template deleted');
  }),

  send: asyncHandler(async (req: Request, res: Response) => {
    const { user, userId } = await requireSenderAccess(req);
    const scope = getScope(req);
    const orgId = effectiveOrgId(scope);
    const { templateId, bodyOverride, recipients, triggerSource, confirmBulk, category, publicQuoteLink, quoteId } = req.body as any;
    const usePublicQuoteLink = publicQuoteLink === true;

    let template: { id?: string; name?: string; body: string } | null = null;
    if (templateId) {
      const t = await smsRepository.findTemplate(templateId, orgId);
      if (!t) throw new AppError('Template not found', 404);
      template = { id: t.id, name: t.name, body: t.body };
    } else if (category && !bodyOverride) {
      // Resolve by category: use the org's own template if it has one, else
      // fall back to the built-in default body so the send still works for
      // orgs that never customised (or deleted) that template.
      const own = orgId ? await smsRepository.findTemplateByCategory(orgId, category) : null;
      if (own) {
        template = { id: own.id, name: own.name, body: own.body };
      } else {
        const def = DEFAULT_TEMPLATES.find((d) => d.category === category);
        if (def) template = { name: def.name, body: def.body };
      }
    }
    const baseBody = bodyOverride ?? template?.body;
    if (!baseBody) throw new AppError('templateId, category, or bodyOverride is required', 400);

    // Only mint a first-time PIN when the message actually asks for one, so a
    // generic send (e.g. Weekly Deals) never sets PINs as a side effect.
    const wantsPin = /\{\{?\s*portal_(?:pin|credentials)\s*\}?\}/.test(baseBody);
    // A message carrying the quote link gets the magic-login treatment: seed a
    // default PIN (forced-change) and embed a signed token so the tap logs in.
    // Skipped when the caller asked for the PUBLIC link, which needs no auth.
    const wantsQuoteUrl = !usePublicQuoteLink && /\{\{?\s*quote_url\s*\}?\}/.test(baseBody);

    pruneIdempotencyCache();
    const idemKey = buildIdempotencyKey({ templateId: templateId ?? null, category: category ?? null, bodyOverride: bodyOverride ?? null, recipients }, userId);
    const lastFired = recentSendKeys.get(idemKey);
    if (lastFired && Date.now() - lastFired < IDEMPOTENCY_WINDOW_MS) {
      throw new AppError('Duplicate send blocked. Wait 60 seconds before re-sending the same payload.', 429);
    }

    const clients = await smsRepository.resolveRecipients({ ...recipients, orgId });
    if (clients.length === 0) return successResponse(res, { sent: 0, skipped: 0, failed: 0, results: [] }, 'No recipients matched the selection');
    if (clients.length > MAX_RECIPIENTS_PER_REQUEST) throw new AppError(`Too many recipients (${clients.length}). Hard cap is ${MAX_RECIPIENTS_PER_REQUEST} per request.`, 400);
    if (clients.length > BULK_CONFIRM_THRESHOLD && !confirmBulk) throw new AppError(`Bulk send to ${clients.length} recipients requires confirmation. Re-submit with confirmBulk=true.`, 400);

    recentSendKeys.set(idemKey, Date.now());
    const performerName = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email || null;
    let sent = 0; let skipped = 0; let failed = 0;
    const results: any[] = [];

    // The agency's name per organisation (one lookup each): a platform admin can send across several.
    const orgNames = new Map<string, string>();
    const agencyNameFor = async (clientOrgId: string | null | undefined): Promise<string> => {
      const id = clientOrgId ?? orgId;
      if (!id) return '';
      const known = orgNames.get(id);
      if (known !== undefined) return known;
      let name = '';
      try { name = (await smsRepository.findOrgNameById(id)) ?? ''; } catch { /* best-effort: an unknown agency has no signature */ }
      orgNames.set(id, name);
      return name;
    };

    for (const c of clients) {
      const companyName = await agencyNameFor((c as { orgId?: string | null }).orgId);
      const ctx = await buildContextForClient(c, {
        ensurePin: wantsPin,
        autoLoginQuote: wantsQuoteUrl,
        publicQuoteLink: usePublicQuoteLink,
        quoteId: typeof quoteId === 'string' && quoteId ? quoteId : undefined,
        companyName,
      });
      const body = mergeTemplate(withAgencySignature(baseBody, companyName), ctx);
      const phone = normalisePhone(c.phoneNumber);
      const clientName = `${c.firstName ?? ''} ${c.surename ?? ''}`.trim();
      const msgBase = { templateId: template?.id ?? null, templateName: template?.name ?? null, clientId: c.id, clientName, body: maskLoginCodes(body), providerMessageId: null, providerError: null, costCents: null, triggeredBy: userId, triggeredByName: performerName, triggerSource: triggerSource || 'manual' };

      if (!c.smsOptIn) {
        await smsRepository.createMessage({ ...msgBase, toPhone: phone || c.phoneNumber || '', status: 'skipped_optout' });
        skipped++; results.push({ clientId: c.id, status: 'skipped_optout' }); continue;
      }
      if (!phone) {
        await smsRepository.createMessage({ ...msgBase, toPhone: c.phoneNumber || '', status: 'skipped_no_phone' });
        skipped++; results.push({ clientId: c.id, status: 'skipped_no_phone' }); continue;
      }
      // Credit gate: counts only attempted sends (post opt-in + phone checks).
      // platform_admin without an org context isn't billed against any tenant.
      const credit = orgId ? await consumeSmsCredit(orgId) : { enabled: false, overage: false, chargeId: null };
      try {
        const result = await sendSms({ to: phone, body });
        const msg = await smsRepository.createMessage({ ...msgBase, toPhone: phone, status: 'sent', providerMessageId: result.sid });
        if (credit.chargeId && msg?.id) await attachChargeToMessage(credit.chargeId, msg.id);
        sent++; results.push({ clientId: c.id, status: 'sent', sid: result.sid, overage: credit.overage });
      } catch (err: any) {
        const msg = await smsRepository.createMessage({ ...msgBase, toPhone: phone, status: 'failed', providerError: err?.message || String(err) });
        if (credit.chargeId && msg?.id) await attachChargeToMessage(credit.chargeId, msg.id);
        failed++; results.push({ clientId: c.id, status: 'failed', error: err?.message });
      }
    }
    // Activity log: channel, purpose and counts only, never the text.
    smsAuditService.messagesSent(scope, { recipients: clients.length, singleClientId: clients[0]?.id ?? null, purpose: category ?? triggerSource ?? "manual", sent, skipped, failed });
    return successResponse(res, { sent, skipped, failed, total: clients.length, results }, `Sent ${sent}, skipped ${skipped}, failed ${failed}`);
  }),

  creditsSummary: asyncHandler(async (req: Request, res: Response) => {
    const { orgId } = await requireSenderAccess(req);
    if (!orgId) throw new AppError('No organisation context', 403);

    const cfg = await platformAdminCreditsRepository.findOrgCreditConfig(orgId);
    if (!cfg) throw new AppError('Organization not found', 404);
    const periodStart = startOfMonthUtc();
    const usage   = await platformAdminCreditsRepository.findCurrentUsage(orgId, periodStart);
    const pending = await platformAdminCreditsRepository.sumPendingCharges(orgId);

    const creditsUsed    = usage?.creditsUsed    ?? 0;
    const creditsGranted = usage?.creditsGranted ?? 0;
    const allowance      = cfg.monthlySmsCreditLimit + creditsGranted;

    return successResponse(res, {
      enabled:           cfg.smsCreditsEnabled,
      monthlyLimit:      cfg.monthlySmsCreditLimit,
      overagePriceCents: cfg.smsOveragePriceCents,
      currentPeriod: {
        periodStart,
        creditsUsed,
        creditsGranted,
        allowance,
        remaining:      Math.max(0, allowance - creditsUsed),
        overageCredits: Math.max(0, creditsUsed - allowance),
      },
      pendingChargesCents: pending,
    }, 'Credit summary');
  }),

  listMessages: asyncHandler(async (req: Request, res: Response) => {
    await requireSenderAccess(req);
    const scope = getScope(req);
    const limit = Math.min(parseInt(String((req.query.limit as string) ?? '200'), 10) || 200, 1000);
    const clientId = (req.query.clientId as string) ? String((req.query.clientId as string)) : undefined;
    const rows = await smsRepository.listMessages({ limit, clientId, orgId: effectiveOrgId(scope) });
    return successResponse(res, rows, 'Messages retrieved');
  }),

  setOptIn: asyncHandler(async (req: Request, res: Response) => {
    await requireAdminOrManager(req);
    const scope = getScope(req);
    const orgId = effectiveOrgId(scope);
    const { id } = req.params as Record<string, string>;
    const { smsOptIn } = req.body;

    if (orgId) {
      const client = await smsRepository.findClientByIdInOrg(id, orgId);
      if (!client) throw new AppError('Client not found', 404);
    }

    await smsRepository.setClientOptIn(id, !!smsOptIn);
    return successResponse(res, { id, smsOptIn: !!smsOptIn }, 'Opt-in updated');
  }),
};
