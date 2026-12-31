import type { AutoMessageRule, PurposeTemplateConfig, PurposeTemplates, WhatsappTemplateVariable } from "@shared/schema";
import type {
  AutoMessageItem,
  AutoMessageKey,
  AutoMessageUpdate,
  AutoMessagesView,
  AutoState,
  AutoStateReason,
  MessageDetailKey,
  TemplateStatus,
  TestSendResult,
  UpcomingSends,
} from "@shared/messages/message-centre.contract";
import { SAMPLE_VALUES } from "@shared/messages/details";
import { AppError } from "../../utils/error-handler";
import { createRecentSendGuard } from "../../utils/recent-send-guard";
import { ukLocalToUtc } from "../../utils/uk-time";
import { ukStartOfMonth } from "../../utils/london-dates";
import { runWithSendSevenConfigAsync, type SendSevenConfig } from "../../utils/sendseven";
import { channelNeedsReconnect } from "../channels/channel-health";
import type { SsChannel, SsChannelHealth } from "../channels/channels.types";
import { channelsService } from "../channels/channels.service";
import { conversationIntegrationService } from "../conversation-integration/conversation-integration.service";
import { customerMessagingRepository } from "../customer-messaging/customer-messaging.repository";
import { mappingMatches } from "../customer-messaging/customer-messaging-readiness.service";
import { smsRowMatchesPurpose } from "../customer-messaging/customer-messaging.purposes";
import { customerMessagingService, SettingsUnavailableError } from "../customer-messaging/customer-messaging.service";
import { purposeTemplateBody } from "../customer-messaging/customer-messaging.validator";
import type { AutoChannel } from "../customer-messaging/customer-messaging.types";
import { organizationRepository } from "../organization/organization.repository";
import { addDaysToIsoDate, ukDateString } from "../sms/sms.schedule";
import { consumeSmsCredit, isSmsConfigured, mergeTemplate, normalisePhone, sendSms } from "../sms/sms.service";
import { usageService } from "../usage/usage.service";
import { userRepository } from "../user/user.repository";
import { pickWhatsappChannel, resolveVariableValues, sendTemplate, templateRecipient } from "../whatsapp-templates/whatsapp-delivery.service";
import { whatsappSettingsService } from "../whatsapp-templates/whatsapp-settings.service";
import { pinResetTemplateSettingsBody } from "../whatsapp-templates/whatsapp-settings.validator";
import { whatsappTemplatesRepository } from "../whatsapp-templates/whatsapp-templates.repository";
import type { SsWhatsappTemplate, WhatsappTemplateSettings } from "../whatsapp-templates/whatsapp-templates.types";
import { RulesUnavailableError, autoMessagesRepository, type RulePatch, type SmsRuleRow } from "./auto-messages.repository";
import { getAutoMessageDefinition, isBuiltInKey, isReminderKey, listAutoMessageDefinitions, type StaffSentKey } from "./auto-messages.registry";
import type { AutoMessageDefinition } from "./auto-messages.types";
import { activityLogService } from "../activity-log/activity-log.service";

// Business logic for the Messages page's "Automatic messages" tab. It is a facade: the five built-in messages keep
// their template in org_whatsapp_settings and their text in sms_templates rows; auto_message_rules adds the on/off
// switch, the days and "send as". See auto-messages-gate.service.ts for what the sending paths read.

const UPCOMING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const UPCOMING_LIMIT = 3;
const SWEEP_HOUR_UK = 9;
const TEST_SEND_WINDOW_MS = 60_000;

const testGuard = createRecentSendGuard(TEST_SEND_WINDOW_MS);

/** A connection problem keeps the message ON but paused; anything else about the message itself blocks it. */
const PAUSED_REASONS: ReadonlySet<AutoStateReason> = new Set<AutoStateReason>(["needs_reconnect", "not_connected", "scheduler_off"]);

const REASON_TEXT: Record<Exclude<AutoStateReason, null>, string> = {
  pick_template: "Choose the message to send first.",
  template_not_approved: "The chosen template has not been approved by Meta yet.",
  template_missing: "The chosen template can no longer be found. Choose another.",
  mapping_mismatch: "The chosen template's details don't match. Set its details first.",
  needs_reconnect: "WhatsApp needs reconnecting first.",
  not_connected: "WhatsApp is not connected.",
  scheduler_off: "Reminders are not being sent yet because the daily sending job is switched off.",
  sms_not_configured: "Text messages are not set up for this agency.",
  org_suspended: "This agency's account is suspended.",
  no_opening_hours: "The shop has no opening hours set.",
};

/** How a template detail is named in a saved mapping. Shop phone has no source, so a template using it cannot be mapped. */
const DETAIL_SOURCE: Partial<Record<MessageDetailKey, WhatsappTemplateVariable["source"]>> = {
  first_name: "client_first_name",
  destination: "destination",
  departure_date: "departure_date",
  quote_valid_until: "quote_valid_until",
  days_to_go: "days_to_go",
  agent_name: "agent_name",
  agency_name: "agency_name",
  quote_link: "quote_link",
  portal_link: "portal_link",
  sign_in_link: "sign_in_link",
  booking_reference: "booking_reference",
  balance_amount: "balance_amount",
  balance_due_date: "balance_due_date",
};

type PurposeKey = "booking_confirmation" | "portal_ready" | "departure_reminder";
const isPurposeKey = (key: AutoMessageKey): key is PurposeKey => isBuiltInKey(key) && key !== "portal_sign_in";

// ── context: everything one request reads, once ──

type Connection =
  | { kind: "ok"; channels: SsChannel[]; integration: SendSevenConfig; health: SsChannelHealth | null }
  | { kind: "down"; reason: "not_connected" | "needs_reconnect" };

interface Context {
  orgId: string;
  channel: AutoChannel;
  rules: Map<string, AutoMessageRule>;
  smsRows: SmsRuleRow[];
  templates: PurposeTemplates;
  signIn: WhatsappTemplateSettings;
  orgActive: boolean;
  smsConfigured: boolean;
  /** null = not opened (the agency sends by text and nothing here needs WhatsApp). */
  connection: Connection | null;
  quietHours: boolean;
  sent: Record<string, number>;
  templateLists: Map<string, Promise<SsWhatsappTemplate[] | null>>;
}

async function openConnection(orgId: string, preferredChannelId: string | null): Promise<Connection> {
  try {
    const integration = await conversationIntegrationService.resolveConfig(orgId);
    if (!integration) return { kind: "down", reason: "not_connected" };
    return await runWithSendSevenConfigAsync(integration, async (): Promise<Connection> => {
      // Both are independent SendSeven calls, so they are asked for together. Health stays optional.
      const [channels, health] = await Promise.all([channelsService.listChannels(true), channelsService.channelHealth().catch(() => null)]);
      const whatsapp = channels.filter((c) => c.channel_type === "whatsapp");
      const picked = pickWhatsappChannel(channels, preferredChannelId);
      if (!picked) return { kind: "down", reason: whatsapp.some((c) => channelNeedsReconnect(c, health)) ? "needs_reconnect" : "not_connected" };
      if (channelNeedsReconnect(picked, health)) return { kind: "down", reason: "needs_reconnect" };
      return { kind: "ok", channels, integration, health };
    });
  } catch (err) {
    console.warn(`[auto-messages] could not reach SendSeven for org ${orgId}:`, err instanceof AppError ? err.message : err);
    return { kind: "down", reason: "not_connected" };
  }
}

function preferredChannelId(ctx: Pick<Context, "templates" | "signIn">): string | null {
  return Object.values(ctx.templates).find((t) => t?.channelId)?.channelId ?? ctx.signIn.channelId ?? null;
}

/** One rule per message type. If old duplicate rows exist and disagree, the disabled one stands for the type (off means off). */
export function rulesByPurpose(rules: AutoMessageRule[]): Map<string, AutoMessageRule> {
  const map = new Map<string, AutoMessageRule>();
  for (const r of rules) {
    const seen = map.get(r.purpose);
    if (!seen || (seen.enabled && !r.enabled)) map.set(r.purpose, r);
  }
  return map;
}

/** `connect: false` skips the SendSeven calls, for a write that neither checks nor sends anything on WhatsApp. */
async function loadContext(orgId: string, { connect = true }: { connect?: boolean } = {}): Promise<Context> {
  let channel: AutoChannel;
  try {
    channel = await customerMessagingService.getAutoChannel(orgId);
  } catch (err) {
    if (err instanceof SettingsUnavailableError) throw new AppError("The automatic message settings could not be read. Try again in a moment.", 503);
    throw err;
  }
  const noSignIn: WhatsappTemplateSettings = { templateName: null, templateLanguage: null, channelId: null, variables: {} };
  const [rules, smsRows, templates, signIn, orgActive, quietHours, sent] = await Promise.all([
    autoMessagesRepository.listRules(orgId),
    autoMessagesRepository.listSmsRows(orgId),
    whatsappSettingsService.getPurposeTemplates(orgId),
    whatsappSettingsService.getPinReset(orgId).catch((): WhatsappTemplateSettings => noSignIn),
    customerMessagingRepository.isOrgActive(orgId),
    autoMessagesRepository.getQuietHours(orgId),
    autoMessagesRepository.countSentSince(orgId, ukStartOfMonth(new Date())),
  ]);
  const ctx: Context = {
    orgId,
    channel,
    rules: rulesByPurpose(rules),
    smsRows,
    templates,
    signIn,
    orgActive,
    smsConfigured: isSmsConfigured(),
    connection: null,
    quietHours,
    sent,
    templateLists: new Map(),
  };
  if (connect && channel === "whatsapp") ctx.connection = await openConnection(orgId, preferredChannelId(ctx));
  return ctx;
}

async function ensureConnection(ctx: Context): Promise<Connection> {
  if (!ctx.connection) ctx.connection = await openConnection(ctx.orgId, preferredChannelId(ctx));
  return ctx.connection;
}

function templatesOf(ctx: Context, channelId: string): Promise<SsWhatsappTemplate[] | null> {
  const cached = ctx.templateLists.get(channelId);
  if (cached) return cached;
  const conn = ctx.connection;
  const fetched =
    conn?.kind === "ok"
      ? runWithSendSevenConfigAsync(conn.integration, () => whatsappTemplatesRepository.list({ channel_id: channelId }))
          .then((r) => r.templates)
          .catch((err: unknown) => {
            console.warn(`[auto-messages] could not list templates for org ${ctx.orgId}:`, err instanceof AppError ? err.message : err);
            return null;
          })
      : Promise.resolve(null);
  ctx.templateLists.set(channelId, fetched);
  return fetched;
}

// ── reading one message ──

function matchingSmsRows(ctx: Context, key: AutoMessageKey): SmsRuleRow[] {
  if (!isPurposeKey(key)) return [];
  return ctx.smsRows.filter((r) => smsRowMatchesPurpose(r, key));
}

/** The row that stands for the message: the one with these days, else an active one, else the soonest reminder. */
function primarySmsRow(rows: SmsRuleRow[], days: number | null): SmsRuleRow | null {
  if (rows.length === 0) return null;
  const exact = days === null ? undefined : rows.find((r) => r.triggerDaysBefore === days);
  if (exact) return exact;
  return [...rows].sort((a, b) => Number(b.active) - Number(a.active) || (a.triggerDaysBefore ?? 0) - (b.triggerDaysBefore ?? 0))[0] ?? null;
}

function effectiveDays(ctx: Context, def: AutoMessageDefinition): number | null {
  if (!def.days) return null;
  const rule = ctx.rules.get(def.key);
  if (rule && rule.daysOffset !== null) return rule.daysOffset;
  const row = primarySmsRow(matchingSmsRows(ctx, def.key), null);
  return row?.triggerDaysBefore ?? def.days.default;
}

/** The sign-in link and the staff-sent balance messages have no switch: they are always available. */
const isAlwaysOn = (def: AutoMessageDefinition): boolean => def.key === "portal_sign_in" || def.staffSent === true;

function isOn(ctx: Context, def: AutoMessageDefinition): boolean {
  if (isAlwaysOn(def)) return true;
  const rule = ctx.rules.get(def.key);
  if (rule) return rule.enabled;
  return matchingSmsRows(ctx, def.key).some((r) => r.active);
}

interface Chosen {
  name: string;
  channelId: string | null;
  language: string | null;
  /** The saved mapping (built-in messages only). */
  config: PurposeTemplateConfig | null;
}

function chosenTemplate(ctx: Context, def: AutoMessageDefinition): Chosen | null {
  if (def.key === "portal_sign_in") {
    const s = ctx.signIn;
    if (!s.templateName) return null;
    return { name: s.templateName, channelId: s.channelId, language: s.templateLanguage, config: { templateName: s.templateName, language: s.templateLanguage, channelId: s.channelId, variables: s.variables } };
  }
  if (isPurposeKey(def.key)) {
    const c = ctx.templates[def.key];
    return c?.templateName ? { name: c.templateName, channelId: c.channelId ?? null, language: c.language ?? null, config: c } : null;
  }
  const rule = ctx.rules.get(def.key);
  return rule?.templateName ? { name: rule.templateName, channelId: rule.templateChannelId ?? null, language: rule.templateLanguage ?? null, config: null } : null;
}

function smsBodyOf(ctx: Context, def: AutoMessageDefinition): string | null {
  if (def.key === "portal_sign_in") return null;
  if (isPurposeKey(def.key)) return primarySmsRow(matchingSmsRows(ctx, def.key), effectiveDays(ctx, def))?.body ?? null;
  return ctx.rules.get(def.key)?.smsBody ?? null;
}

function toTemplateStatus(status: string | undefined): TemplateStatus {
  switch ((status ?? "").toUpperCase()) {
    case "APPROVED": return "approved";
    case "REJECTED": return "rejected";
    case "PAUSED": return "paused";
    case "DISABLED": return "disabled";
    default: return "pending";
  }
}

interface Lookup {
  template: SsWhatsappTemplate | null;
  /** The list could not be read (connection down or SendSeven failed): the status is unknown. */
  unknown: boolean;
}

async function lookupTemplate(ctx: Context, name: string, channelId: string | null, language: string | null): Promise<Lookup> {
  if (ctx.connection?.kind !== "ok") return { template: null, unknown: true };
  const channel = pickWhatsappChannel(ctx.connection.channels, channelId);
  if (!channel) return { template: null, unknown: true };
  const list = await templatesOf(ctx, channel.id);
  if (list === null) return { template: null, unknown: true };
  return { template: list.find((t) => t.name === name && (!language || t.language === language)) ?? null, unknown: false };
}

function connectionProblem(ctx: Context): AutoStateReason {
  return ctx.connection?.kind === "down" ? ctx.connection.reason : null;
}

/** Why this message could not go out right now, or null when it could. Never about the on/off switch itself. */
async function problemFor(ctx: Context, def: AutoMessageDefinition): Promise<AutoStateReason> {
  if (!ctx.orgActive) return "org_suspended";
  if (def.checkReady) {
    const reason = await def.checkReady({ orgId: ctx.orgId, rule: ctx.rules.get(def.key) ?? null });
    if (reason) return reason;
  }
  const textOnly = def.delivery === "text";
  // Staff-sent messages ignore the agency's automatic channel: they try WhatsApp first whatever it says.
  const staff = def.staffSent === true;
  if (staff) await ensureConnection(ctx);
  if (!staff && (textOnly || ctx.channel === "sms")) {
    if (def.key !== "portal_sign_in" && !(smsBodyOf(ctx, def) ?? "").trim()) return "pick_template";
    if (!textOnly && !ctx.smsConfigured) return "sms_not_configured";
    return null;
  }
  const chosen = chosenTemplate(ctx, def);
  // The sign-in link is customer-initiated and still works as plain text inside the 24-hour window: no template is fine.
  // So do the staff-sent balance messages (and a missing template still ends in a wa.me hand-over).
  if (!chosen) return def.key === "portal_sign_in" || staff ? connectionProblem(ctx) : "pick_template";
  const down = connectionProblem(ctx);
  if (down) return down;
  const { template, unknown } = await lookupTemplate(ctx, chosen.name, chosen.channelId, chosen.language);
  if (unknown) return "not_connected";
  if (!template) return "template_missing";
  if (toTemplateStatus(template.status) !== "approved") return "template_not_approved";
  if (chosen.config && !mappingMatches(template, chosen.config)) return "mapping_mismatch";
  return null;
}

function stateOf(on: boolean, problem: AutoStateReason, def: AutoMessageDefinition): { state: AutoState; reason: AutoStateReason } {
  if (!on) return { state: "off", reason: null };
  if (problem) return { state: PAUSED_REASONS.has(problem) ? "paused" : "blocked", reason: problem };
  if (def.isSchedulerEnabled && !def.isSchedulerEnabled()) return { state: "paused", reason: "scheduler_off" };
  return { state: "sending", reason: null };
}

async function buildItem(ctx: Context, def: AutoMessageDefinition): Promise<AutoMessageItem> {
  const on = def.available && isOn(ctx, def);
  const alwaysOn = isAlwaysOn(def);
  const problem = def.available ? await problemFor(ctx, def) : null;
  const chosen = chosenTemplate(ctx, def);
  let template: AutoMessageItem["template"] = null;
  if (chosen && chosen.channelId && chosen.language) {
    const found = await lookupTemplate(ctx, chosen.name, chosen.channelId, chosen.language);
    template = { name: chosen.name, channelId: chosen.channelId, language: chosen.language, status: found.template ? toTemplateStatus(found.template.status) : "pending" };
  }
  const { state, reason: stateReason } = def.available ? stateOf(on, problem, def) : { state: "off" as const, reason: null };
  // An off message that cannot be switched on says why (the reason the switch-on check would give); state stays "off".
  const reason: AutoStateReason = !on && def.available && !alwaysOn && problem !== null ? problem : stateReason;
  return {
    key: def.key,
    name: def.name,
    timing: def.timing(effectiveDays(ctx, def)),
    channel: ctx.channel,
    template,
    smsBody: smsBodyOf(ctx, def),
    sendAs: ctx.rules.get(def.key)?.sendAs ?? "shop",
    on,
    alwaysOn,
    canSwitchOn: !alwaysOn && def.available && (on || problem === null),
    state,
    stateReason: reason,
    sentThisMonth: ctx.sent[def.key] ?? 0,
  };
}

async function listAutoMessages(orgId: string): Promise<AutoMessagesView> {
  const ctx = await loadContext(orgId);
  const items: AutoMessageItem[] = [];
  for (const def of listAutoMessageDefinitions()) items.push(await buildItem(ctx, def));
  const sweepOn = getAutoMessageDefinition("departure_reminder").isSchedulerEnabled?.() ?? false;
  return { channel: ctx.channel, schedulerEnabled: sweepOn, quietHours: { on: ctx.quietHours, from: "21:00", to: "08:00" }, items };
}

async function getItem(ctx: Context, key: AutoMessageKey): Promise<AutoMessageItem> {
  return buildItem(ctx, getAutoMessageDefinition(key));
}

function blocked(reason: Exclude<AutoStateReason, null>): AppError {
  return new AppError(REASON_TEXT[reason], 409, true, "auto_message_blocked", { reason });
}

/** A reminder set up more than once on the Text page cannot be folded into one rule without losing a reminder. */
function assertSingleReminder(ctx: Context, def: AutoMessageDefinition): void {
  if (!isReminderKey(def.key)) return;
  if (matchingSmsRows(ctx, def.key).filter((r) => r.active).length > 1) {
    throw new AppError(
      "This reminder is set up more than once on the Text page. Remove the extra ones there first, then manage it here.",
      409,
      true,
      "auto_message_multiple_reminders",
    );
  }
}

function unavailable(): AppError {
  return new AppError("This automatic message isn't available yet.", 409, true, "auto_message_not_available");
}

function rulesUnavailable(err: unknown): never {
  if (err instanceof RulesUnavailableError) throw new AppError("Automatic message settings can't be saved until the latest database update has been applied.", 503);
  throw err;
}

/** What a brand-new rule row starts from, so creating one never changes what is happening now. */
function seedFor(ctx: Context, def: AutoMessageDefinition): { enabled: boolean; daysOffset: number | null } {
  return { enabled: isOn(ctx, def), daysOffset: def.days ? effectiveDays(ctx, def) : null };
}

async function saveRule(ctx: Context, def: AutoMessageDefinition, patch: RulePatch, userId: string | null): Promise<void> {
  try {
    const saved = await autoMessagesRepository.upsertRule(ctx.orgId, def.key, patch, seedFor(ctx, def), userId);
    ctx.rules.set(def.key, saved);
  } catch (err) {
    rulesUnavailable(err);
  }
}

// ── switch ──

async function setSwitch(orgId: string, key: AutoMessageKey, on: boolean, userId: string | null): Promise<AutoMessageItem> {
  const def = getAutoMessageDefinition(key);
  if (isAlwaysOn(def)) throw new AppError(def.staffSent ? "This message is sent by staff, so it has no switch." : "The sign-in link is always on.", 409, true, "auto_message_always_on");
  if (!def.available) throw unavailable();
  const ctx = await loadContext(orgId);
  // Switching OFF is always allowed (the text rows are switched off too); anything else would create or change the rule.
  if (on) assertSingleReminder(ctx, def);
  if (on && !isOn(ctx, def)) {
    const problem = await problemFor(ctx, def);
    if (problem) throw blocked(problem);
  }
  await saveRule(ctx, def, { enabled: on }, userId);
  // The SMS rows' active flag is the legacy switch; keep it in step so the SMS templates page agrees.
  const rows = matchingSmsRows(ctx, key);
  // Off switches every row off. On, for a reminder, wakes only the row that stands for the rule (its days), never an old extra one.
  const standing = on && isReminderKey(key) ? primarySmsRow(rows, effectiveDays(ctx, def)) : null;
  const toChange = on && isReminderKey(key) ? (standing ? [standing] : []) : rows;
  if (toChange.length > 0) {
    await customerMessagingRepository.setSwitchActive(orgId, toChange.map((r) => r.id), on);
    for (const r of toChange) r.active = on;
  }
  activityLogService.recordEntity({ orgId, userId }, "settings.messages.change", { type: "auto-message", id: key }, { summary: `Switched the automatic message ${key} ${on ? "on" : "off"}`, metadata: { on } });
  return getItem(ctx, key);
}

async function setQuietHours(orgId: string, on: boolean, userId: string | null): Promise<AutoMessagesView["quietHours"]> {
  try {
    await autoMessagesRepository.setQuietHours(orgId, on, userId);
  } catch (err) {
    rulesUnavailable(err);
  }
  activityLogService.recordEntity({ orgId, userId }, "settings.messages.change", { type: "quiet-hours" }, { summary: `Switched quiet hours ${on ? "on" : "off"}`, metadata: { on } });
  return { on, from: "21:00", to: "08:00" };
}

// ── update ──

function checkDays(def: AutoMessageDefinition, days: number): void {
  if (!def.days) throw new AppError("This message has no days setting.", 400);
  if (!Number.isInteger(days) || days < def.days.min || days > def.days.max) {
    throw new AppError(`Enter a number of days from ${def.days.min} to ${def.days.max}.`, 400);
  }
}

type TemplateChoice = NonNullable<AutoMessageUpdate["template"]>;

/** The saved mapping for a template choice: the existing one when the same template is already chosen, else built from how it was authored. */
async function mappingFor(ctx: Context, def: AutoMessageDefinition, tpl: TemplateChoice): Promise<Record<string, WhatsappTemplateVariable>> {
  const current = chosenTemplate(ctx, def);
  if (current?.config && current.name === tpl.name && current.channelId === tpl.channelId && current.language === tpl.language) return current.config.variables;
  const details = await autoMessagesRepository.findLiveTemplateDetails(ctx.orgId, tpl.channelId, tpl.name);
  if (!details) throw blocked("mapping_mismatch");
  const variables: Record<string, WhatsappTemplateVariable> = {};
  for (let i = 0; i < details.length; i++) {
    const source = DETAIL_SOURCE[details[i] as MessageDetailKey];
    if (!source) throw blocked("mapping_mismatch");
    variables[String(i + 1)] = { source };
  }
  return variables;
}

async function clearTemplate(ctx: Context, def: AutoMessageDefinition, userId: string | null): Promise<void> {
  const empty: WhatsappTemplateSettings = { templateName: null, templateLanguage: null, channelId: null, variables: {} };
  if (def.key === "portal_sign_in") await whatsappSettingsService.savePinReset(ctx.orgId, empty, userId);
  else if (isPurposeKey(def.key)) await whatsappSettingsService.savePurposeTemplate(ctx.orgId, def.key, empty, userId);
  else await saveRule(ctx, def, { templateName: null, templateChannelId: null, templateLanguage: null }, userId);
}

async function applyTemplate(ctx: Context, def: AutoMessageDefinition, tpl: TemplateChoice | null, userId: string | null): Promise<void> {
  if (def.delivery === "text") throw new AppError("This message is plain text; it has no template.", 400);
  if (tpl === null) {
    // Clearing the template of a message that is on would leave it on with nothing to send.
    if (isOn(ctx, def) && !isAlwaysOn(def)) throw blocked("pick_template");
    await clearTemplate(ctx, def, userId);
    return;
  }
  const conn = await ensureConnection(ctx);
  if (conn.kind !== "ok") throw blocked(conn.reason);
  const { template, unknown } = await lookupTemplate(ctx, tpl.name, tpl.channelId, tpl.language);
  if (unknown) throw blocked("not_connected");
  if (!template) throw blocked("template_missing");
  if (toTemplateStatus(template.status) !== "approved") throw blocked("template_not_approved");
  const variables = await mappingFor(ctx, def, tpl);
  if (def.key === "portal_sign_in" || isPurposeKey(def.key)) {
    const body = { templateName: tpl.name, templateLanguage: tpl.language, channelId: tpl.channelId, variables };
    const checked = isPurposeKey(def.key) ? purposeTemplateBody(def.key).safeParse(body) : pinResetTemplateSettingsBody.safeParse(body);
    if (!checked.success) throw blocked("mapping_mismatch");
    if (!mappingMatches(template, { templateName: tpl.name, language: tpl.language, channelId: tpl.channelId, variables })) throw blocked("mapping_mismatch");
    if (isPurposeKey(def.key)) await whatsappSettingsService.savePurposeTemplate(ctx.orgId, def.key, body, userId);
    else await whatsappSettingsService.savePinReset(ctx.orgId, body, userId);
    return;
  }
  // The newer messages keep only the template's name on their rule; its details must still line up with its placeholders.
  const declared = (template.body_text ?? "").match(/\{\{\s*\d+\s*\}\}/g)?.length ?? 0;
  if (Object.keys(variables).length !== declared) throw blocked("mapping_mismatch");
  await saveRule(ctx, def, { templateName: tpl.name, templateChannelId: tpl.channelId, templateLanguage: tpl.language }, userId);
}

async function updateAutoMessage(orgId: string, key: AutoMessageKey, update: AutoMessageUpdate, userId: string | null): Promise<AutoMessageItem> {
  const def = getAutoMessageDefinition(key);
  if (!def.available) throw unavailable();
  // Saving only the agency's channel has nothing to check with SendSeven (and the page reads the list again after).
  const channelOnly = update.channel !== undefined && Object.entries(update).every(([field, value]) => field === "channel" || value === undefined);
  const ctx = await loadContext(orgId, { connect: !channelOnly });
  const rulePatch: RulePatch = {};
  const smsRows = matchingSmsRows(ctx, key);
  const daysBefore = effectiveDays(ctx, def);

  if (update.days !== undefined) checkDays(def, update.days);
  if (update.days !== undefined || update.sendAs !== undefined) assertSingleReminder(ctx, def);
  if (update.sendAs !== undefined) rulePatch.sendAs = update.sendAs;
  if (update.template !== undefined) await applyTemplate(ctx, def, update.template, userId);

  if (update.smsBody !== undefined) {
    if (def.key === "portal_sign_in") throw new AppError("The sign-in link text can't be changed here.", 400);
    if (isPurposeKey(def.key)) {
      const row = primarySmsRow(smsRows, daysBefore);
      if (!row) throw new AppError("There is no text message for this one yet. Add it in SMS templates first.", 409);
      await autoMessagesRepository.updateSmsRow(orgId, row.id, { body: update.smsBody });
      row.body = update.smsBody;
    } else {
      rulePatch.smsBody = update.smsBody;
    }
  }
  if (update.days !== undefined) {
    rulePatch.daysOffset = update.days;
    // The SMS row carries the days on the text channel; keep the one standing for this message in step.
    const row = isPurposeKey(def.key) ? primarySmsRow(smsRows, daysBefore) : null;
    if (row) {
      await autoMessagesRepository.updateSmsRow(orgId, row.id, { triggerDaysBefore: update.days });
      row.triggerDaysBefore = update.days;
    }
  }
  if (Object.keys(rulePatch).length > 0) await saveRule(ctx, def, rulePatch, userId);
  if (update.channel !== undefined) {
    await customerMessagingService.setAutoChannel(orgId, update.channel);
    ctx.channel = update.channel;
  }
  activityLogService.recordEntity({ orgId, userId }, "settings.messages.change", { type: "auto-message", id: key }, { summary: `Changed the automatic message ${key}`, metadata: { fields: Object.keys(update) } });
  return getItem(ctx, key);
}

// ── coming up ──

async function upcoming(orgId: string, key: AutoMessageKey, now: Date = new Date()): Promise<UpcomingSends> {
  const def = getAutoMessageDefinition(key);
  const ctx = await loadContext(orgId);
  const days = effectiveDays(ctx, def);
  if (def.timing(days).kind === "event") return { kind: "event" };
  if (!def.available || !isOn(ctx, def)) return { kind: "scheduled", items: [] };
  const windowEnd = new Date(now.getTime() + UPCOMING_WINDOW_MS);
  let entries: { who: string; destination: string | null; sendAt: Date }[] = [];
  if (isReminderKey(key) && days !== null) {
    const today = ukDateString(now);
    const rows = await autoMessagesRepository.listUpcomingReminderBookings({
      orgId,
      purpose: key,
      fromDate: addDaysToIsoDate(today, days),
      toDate: addDaysToIsoDate(today, days + 7),
      limit: 20,
    });
    entries = rows.map((r) => {
      const [year, month, day] = addDaysToIsoDate(r.travelDate, -days).split("-").map(Number);
      return {
        who: `${r.firstName} ${r.surename}`.trim(),
        destination: r.destination,
        sendAt: ukLocalToUtc({ year: year ?? 0, month: month ?? 1, day: day ?? 1, hour: SWEEP_HOUR_UK, minute: 0, second: 0 }),
      };
    });
  } else if (def.upcoming) {
    entries = await def.upcoming({ orgId, days, now, windowEnd, limit: UPCOMING_LIMIT });
  }
  const items = entries
    .filter((e) => e.sendAt.getTime() > now.getTime() && e.sendAt.getTime() <= windowEnd.getTime())
    .sort((a, b) => a.sendAt.getTime() - b.sendAt.getTime())
    .slice(0, UPCOMING_LIMIT)
    .map((e) => ({ who: e.who, destination: e.destination, sendAt: e.sendAt.toISOString() }));
  return { kind: "scheduled", items };
}

// ── test send ──

const notSent = (channel: "whatsapp" | "sms", message: string): TestSendResult => ({ status: "not_sent", channel, message });

/**
 * Sends the message, filled with sample details, to the CALLER's own saved mobile number and nowhere else. There is no
 * recipient input: the number is read from the caller's profile. One test per message per person per minute.
 */
async function testSend(orgId: string, userId: string | null, key: AutoMessageKey): Promise<TestSendResult> {
  const def = getAutoMessageDefinition(key);
  if (!userId) throw new AppError("Not signed in", 401);
  const ctx = await loadContext(orgId);
  const channel = ctx.channel;
  if (!def.available) return notSent(channel, "This message isn't available yet.");
  const me = await userRepository.findById(userId);
  const phone = normalisePhone(me?.phoneNumber);
  if (!phone) return notSent(channel, "There is no mobile number saved on your profile. Add one, then try again.");
  const guardKey = `${orgId}:${userId}:${key}`;
  testGuard.assert(guardKey, "A test was just sent. Wait a minute before sending another.");
  const problem = await problemFor(ctx, def);
  if (problem) return notSent(channel, REASON_TEXT[problem]);

  let result: TestSendResult;
  if (!isPurposeKey(key)) {
    result = def.testSend
      ? await def.testSend({ orgId, userId, phone, channel, rule: ctx.rules.get(key) ?? null })
      : notSent(channel, "A test send isn't available for this message yet.");
  } else if (channel === "sms") {
    result = await testBySms(ctx, def, me?.firstName ?? null, userId, phone);
  } else {
    result = await testByWhatsapp(ctx, def, me?.firstName ?? null, userId, phone);
  }
  if (result.status === "sent") testGuard.record(guardKey);
  return result;
}

async function testBySms(ctx: Context, def: AutoMessageDefinition, firstName: string | null, userId: string, phone: string): Promise<TestSendResult> {
  const body = smsBodyOf(ctx, def);
  if (!body) return notSent("sms", REASON_TEXT.pick_template);
  const org = await organizationRepository.findById(ctx.orgId);
  const text = `[Test] ${mergeTemplate(body, {
    first_name: firstName ?? SAMPLE_VALUES.first_name,
    destination: SAMPLE_VALUES.destination,
    departure_date: SAMPLE_VALUES.departure_date,
    balance_due_date: SAMPLE_VALUES.departure_date,
    hays_ref: SAMPLE_VALUES.booking_reference,
    portal_link: SAMPLE_VALUES.portal_link,
    company_name: org?.name ?? "",
  })}`;
  try {
    await consumeSmsCredit(ctx.orgId);
    await sendSms({ to: phone, body: text });
    void usageService.recordUsage({ orgId: ctx.orgId, metric: "sms", type: "test", source: "manual", userId });
    return { status: "sent", channel: "sms", message: "Test text sent to your mobile." };
  } catch (err) {
    console.warn("[auto-messages] test text failed:", err instanceof Error ? err.message : err);
    return notSent("sms", "The test text could not be sent.");
  }
}

async function testByWhatsapp(ctx: Context, def: AutoMessageDefinition, firstName: string | null, userId: string, phone: string): Promise<TestSendResult> {
  const chosen = chosenTemplate(ctx, def);
  if (!chosen?.config || !chosen.channelId || ctx.connection?.kind !== "ok") return notSent("whatsapp", REASON_TEXT.pick_template);
  const channel = pickWhatsappChannel(ctx.connection.channels, chosen.channelId);
  if (!channel) return notSent("whatsapp", REASON_TEXT.not_connected);
  const config = chosen.config;
  try {
    return await runWithSendSevenConfigAsync(ctx.connection.integration, async (): Promise<TestSendResult> => {
      const variableValues = await resolveVariableValues(config.variables, {
        orgId: ctx.orgId,
        userId,
        clientFirstName: firstName ?? SAMPLE_VALUES.first_name,
        destination: SAMPLE_VALUES.destination,
        bookingReference: SAMPLE_VALUES.booking_reference,
        departureDate: SAMPLE_VALUES.departure_date,
        portalLink: SAMPLE_VALUES.portal_link,
        signInLink: SAMPLE_VALUES.sign_in_link,
        balanceDueDate: SAMPLE_VALUES.departure_date,
      });
      const res = await sendTemplate({
        templateName: chosen.name,
        language: chosen.language,
        channelId: channel.id,
        recipient: templateRecipient({ conversationId: null, contactId: null, phone }),
        variableValues,
      });
      if (res.success !== true) return notSent("whatsapp", "WhatsApp could not send the test message.");
      void usageService.recordSendsevenSend(
        { orgId: ctx.orgId, source: "manual" },
        { type: "test", userId, channelId: channel.id, channelType: "whatsapp" },
      );
      return { status: "sent", channel: "whatsapp", message: "Test message sent to your WhatsApp." };
    });
  } catch (err) {
    console.warn("[auto-messages] test WhatsApp failed:", err instanceof AppError ? err.message : err);
    return notSent("whatsapp", "WhatsApp could not send the test message.");
  }
}

// ── wording of the messages staff send by hand ──

/** What a staff-sent message (the balance reminders) says and how it is templated; read by the Balances sender. */
export interface StaffMessageWording {
  /** The approved template the agency chose, with its saved mapping; null when none is chosen or its mapping is unknown. */
  template: { name: string; channelId: string; language: string; variables: Record<string, WhatsappTemplateVariable> } | null;
  /** The agency's own text (`{{first_name}}` style); null = the built-in text. */
  smsBody: string | null;
}

async function staffMessageWording(orgId: string, key: StaffSentKey): Promise<StaffMessageWording> {
  const rule = rulesByPurpose(await autoMessagesRepository.findRulesForPurpose(orgId, key)).get(key);
  if (!rule) return { template: null, smsBody: null };
  const smsBody = rule.smsBody?.trim() ? rule.smsBody : null;
  if (!rule.templateName || !rule.templateChannelId || !rule.templateLanguage) return { template: null, smsBody };
  // The template's details line up with its placeholders only when it was authored on the Messages page.
  const details = await autoMessagesRepository.findLiveTemplateDetails(orgId, rule.templateChannelId, rule.templateName);
  if (!details) return { template: null, smsBody };
  const variables: Record<string, WhatsappTemplateVariable> = {};
  for (let i = 0; i < details.length; i++) {
    const source = DETAIL_SOURCE[details[i] as MessageDetailKey];
    if (!source) return { template: null, smsBody };
    variables[String(i + 1)] = { source };
  }
  return { template: { name: rule.templateName, channelId: rule.templateChannelId, language: rule.templateLanguage, variables }, smsBody };
}

export const autoMessagesService = {
  staffMessageWording,
  list: listAutoMessages,
  update: updateAutoMessage,
  setSwitch,
  setQuietHours,
  upcoming,
  testSend,
};
