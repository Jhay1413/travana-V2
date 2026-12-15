import { SAMPLE_VALUES } from "@shared/messages/details";
import type {
  MessageDetailKey,
  MessageTemplateItem,
  TemplateDraftInput,
  TemplateUse,
} from "@shared/messages/message-centre.contract";
import { templateChecks } from "@shared/messages/placeholders";
import type { AutoMessagePurpose, WhatsappTemplateVariable } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import { SITE_ADDRESS_ERROR, tryPortalUrl } from "../../utils/hosts";
import { autoMessagesRepository, repointRuleTemplate } from "../auto-messages/auto-messages.repository";
import { variablesFromDetails } from "../auto-messages/scheduled/scheduled-messages-readiness.service";
import { SCHEDULED_KEYS, type ScheduledKey } from "../auto-messages/scheduled/scheduled-messages.types";
import { channelsService } from "../channels/channels.service";
import { purposeTemplateBody } from "../customer-messaging/customer-messaging.validator";
import { whatsappSettingsService } from "../whatsapp-templates/whatsapp-settings.service";
import {
  pinResetTemplateSettingsBody,
  quoteTemplateSettingsBody,
  updateTemplateSettingsBody,
} from "../whatsapp-templates/whatsapp-settings.validator";
import { whatsappTemplatesService } from "../whatsapp-templates/whatsapp-templates.service";
import type { SsWhatsappTemplate, WhatsappTemplateSettings } from "../whatsapp-templates/whatsapp-templates.types";
import {
  REJECTED_FALLBACK,
  SOURCE_FOR_DETAIL,
  buildItems,
  nextVersionName,
  placeholderCount,
  providerReason,
  splitVersion,
  statusFromProvider,
  type TemplateUsage,
} from "./message-templates.lineage";
import { messageTemplatesRepository as repo } from "./message-templates.repository";
import {
  DEFAULT_TEMPLATE_LANGUAGE,
  type DraftWriteFields,
  type SettingSlot,
  type WhatsappTemplateDraft,
} from "./message-templates.types";
import { activityLogService } from "../activity-log/activity-log.service";

// Business rules of the Messages page templates: lineage of edits, versioned names, reconcile with the provider.

const PURPOSES: AutoMessagePurpose[] = ["booking_confirmation", "portal_ready", "balance_reminder", "departure_reminder"];

const USE_LABEL: Record<string, string> = {
  quote_link: "the quote link message",
  general_update: "the general update",
  portal_sign_in: "the sign-in link message",
  booking_confirmation: "the booking confirmation",
  portal_ready: "the Customer Hub ready message",
  balance_reminder: "the balance reminder",
  departure_reminder: "the departure reminder",
  quote_follow_up: "the quote follow-up message",
  welcome_home: "the welcome home message",
  birthday: "the birthday message",
};

/** Short names for the sentence that says which settings block a switch to a newer version. */
const SHORT_LABEL: Record<string, string> = {
  quote_link: "Quote link",
  general_update: "General update",
  portal_sign_in: "Sign-in link",
  booking_confirmation: "Booking confirmation",
  portal_ready: "Customer Hub ready",
  balance_reminder: "Balance reminder",
  departure_reminder: "Departure reminder",
  quote_follow_up: "Quote follow-up",
  welcome_home: "Welcome home",
  birthday: "Birthday wishes",
};

interface SettingEntry {
  slot: SettingSlot;
  use: TemplateUse;
  settings: WhatsappTemplateSettings;
}

async function loadSettings(orgId: string): Promise<SettingEntry[]> {
  const [quote, update, pinReset, purposes, rules] = await Promise.all([
    whatsappSettingsService.getQuote(orgId),
    whatsappSettingsService.getUpdate(orgId),
    whatsappSettingsService.getPinReset(orgId),
    whatsappSettingsService.getPurposeTemplates(orgId),
    autoMessagesRepository.listRules(orgId),
  ]);
  const entries: SettingEntry[] = [
    { slot: { kind: "quote" }, use: "quote_link", settings: quote },
    { slot: { kind: "update" }, use: "general_update", settings: update },
    { slot: { kind: "pinReset" }, use: "portal_sign_in", settings: pinReset },
  ];
  for (const purpose of PURPOSES) {
    const c = purposes[purpose];
    entries.push({
      slot: { kind: "purpose", purpose },
      use: purpose,
      settings: {
        templateName: c?.templateName ?? null,
        templateLanguage: c?.language ?? null,
        channelId: c?.channelId ?? null,
        variables: c?.variables ?? {},
      },
    });
  }
  // Templates chosen on the scheduled automatic messages' own rules.
  for (const rule of rules) {
    if (!rule.templateName || !SCHEDULED_KEYS.includes(rule.purpose as ScheduledKey)) continue;
    entries.push({
      slot: { kind: "rule", ruleId: rule.id, purpose: rule.purpose as ScheduledKey },
      use: rule.purpose as ScheduledKey,
      settings: { templateName: rule.templateName, templateLanguage: rule.templateLanguage, channelId: rule.templateChannelId, variables: {} },
    });
  }
  return entries;
}

const toUsage = (entries: SettingEntry[]): TemplateUsage[] =>
  entries.map((e) => ({ use: e.use, templateName: e.settings.templateName, channelId: e.settings.channelId }));

function entriesNaming(entries: SettingEntry[], name: string, channelId: string): SettingEntry[] {
  const lower = name.toLowerCase();
  return entries.filter((e) => e.settings.templateName?.toLowerCase() === lower && (!e.settings.channelId || e.settings.channelId === channelId));
}

function schemaFor(slot: SettingSlot) {
  switch (slot.kind) {
    case "quote":
      return quoteTemplateSettingsBody;
    case "update":
      return updateTemplateSettingsBody;
    case "pinReset":
      return pinResetTemplateSettingsBody;
    case "purpose":
      return purposeTemplateBody(slot.purpose);
    case "rule":
      return null;
  }
}

function save(orgId: string, slot: SettingSlot, settings: WhatsappTemplateSettings, userId: string | null): Promise<WhatsappTemplateSettings> {
  switch (slot.kind) {
    case "quote":
      return whatsappSettingsService.saveQuote(orgId, settings, userId);
    case "update":
      return whatsappSettingsService.saveUpdate(orgId, settings, userId);
    case "pinReset":
      return whatsappSettingsService.savePinReset(orgId, settings, userId);
    case "purpose":
      return whatsappSettingsService.savePurposeTemplate(orgId, slot.purpose, settings, userId);
    case "rule":
      return saveRule(orgId, slot.ruleId, settings, userId);
  }
}

async function saveRule(orgId: string, ruleId: string, settings: WhatsappTemplateSettings, userId: string | null): Promise<WhatsappTemplateSettings> {
  if (!settings.templateName || !settings.templateLanguage) throw new AppError("A template and language are needed", 400);
  await repointRuleTemplate(orgId, ruleId, { templateName: settings.templateName, templateLanguage: settings.templateLanguage }, userId);
  return settings;
}

/**
 * The setting as it would read once it points at the new version: placeholders the agency filled in by hand ("custom",
 * "message") keep their choice, the rest follow the new version's details. Null when it would not pass that message's own rules.
 */
function repointed(entry: SettingEntry, next: { name: string; language: string }, details: readonly MessageDetailKey[]): WhatsappTemplateSettings | null {
  if (entry.slot.kind === "rule") {
    // A scheduled message reads the template's details when it sends: the new version must be fillable by that message.
    if (!variablesFromDetails(entry.slot.purpose, details)) return null;
    return { templateName: next.name, templateLanguage: next.language, channelId: entry.settings.channelId, variables: {} };
  }
  const variables: Record<string, WhatsappTemplateVariable> = {};
  for (let i = 0; i < details.length; i += 1) {
    const kept = entry.settings.variables[String(i + 1)];
    if (kept && (kept.source === "message" || kept.source === "custom")) {
      variables[String(i + 1)] = kept;
      continue;
    }
    const source = SOURCE_FOR_DETAIL[details[i]];
    if (!source) return null;
    variables[String(i + 1)] = { source };
  }
  const candidate: WhatsappTemplateSettings = {
    templateName: next.name,
    templateLanguage: next.language,
    channelId: entry.settings.channelId,
    variables,
  };
  const schema = schemaFor(entry.slot);
  return schema && schema.safeParse(candidate).success ? candidate : null;
}

type ConnectionState = "connected" | "needs_reconnect" | "setup_incomplete" | "not_connected";

/** Same rule as the Integrations page: connected only when set up, active and not flagged as needing a reconnect. */
async function connectionOf(channelId: string): Promise<ConnectionState> {
  const [channels, health] = await Promise.all([channelsService.listChannels(), channelsService.channelHealth()]);
  const channel = channels.find((c) => c.id === channelId && c.channel_type.toLowerCase() === "whatsapp");
  if (!channel) return "not_connected";
  const flagged = health.integrations.some(
    (i) =>
      i.connection_status === "disconnected" &&
      i.last_error === "token_invalidated" &&
      (i.id === channel.id || (i.channel_type.toLowerCase() === "whatsapp" && i.name === channel.name)),
  );
  if (flagged) return "needs_reconnect";
  if (channel.activation_status === "AVAILABLE" || channel.setup_pending_reason) return "setup_incomplete";
  if (channel.is_active === false) return "not_connected";
  return "connected";
}

const CONNECTION_MESSAGE: Record<Exclude<ConnectionState, "connected">, string> = {
  needs_reconnect: "WhatsApp needs reconnecting before a template can be sent to Meta.",
  setup_incomplete: "Finish setting up WhatsApp before a template can be sent to Meta.",
  not_connected: "Connect WhatsApp before a template can be sent to Meta.",
};

async function providerTemplates(channelId?: string): Promise<SsWhatsappTemplate[]> {
  const res = await whatsappTemplatesService.list(channelId ? { channel_id: channelId } : {});
  return res.templates;
}

function duplicateError(name: string): AppError {
  return new AppError(`A template called ${name} already exists`, 409);
}

/** Save-time rules: the ones that make a half-finished draft unsafe to store. The rest run when it is sent to Meta. */
const SAVE_RULES = new Set(["name", "body_length", "header_length", "footer_length", "button_length", "placeholder_order", "details_count"]);

function assertSavable(input: Pick<TemplateDraftInput, "name" | "category" | "header" | "body" | "footer" | "buttonText" | "details">): void {
  const issue = templateChecks(input).find((i) => SAVE_RULES.has(i.rule));
  if (issue) throw new AppError(issue.message, 400);
}

function fieldsFrom(input: TemplateDraftInput, name: string, language: string, replaces: string | null): DraftWriteFields {
  const { baseName, version } = splitVersion(name);
  return {
    channelId: input.channelId,
    name,
    baseName,
    version,
    category: input.category,
    language,
    headerText: input.header,
    bodyText: input.body,
    footerText: input.footer,
    buttonText: input.buttonText,
    details: input.details,
    replacesTemplateName: replaces,
  };
}

async function requireDraft(orgId: string, draftId: string): Promise<WhatsappTemplateDraft> {
  const draft = await repo.findById(orgId, draftId);
  if (!draft) throw new AppError("Template not found", 404);
  return draft;
}

/** The names a new version could clash with, other than the draft's own sent copy. */
async function takenNames(orgId: string, channelId: string, provider: SsWhatsappTemplate[], self?: WhatsappTemplateDraft): Promise<Set<string>> {
  const names = new Set<string>();
  for (const t of provider) {
    if (self?.submittedTemplateId && t.id === self.submittedTemplateId) continue;
    names.add(t.name.toLowerCase());
  }
  for (const d of await repo.listActive(orgId, channelId)) {
    if (d.id !== self?.id) names.add(d.name.toLowerCase());
  }
  return names;
}

async function itemsFor(orgId: string, channelId: string, provider: SsWhatsappTemplate[]): Promise<MessageTemplateItem[]> {
  const [drafts, superseded, settings] = await Promise.all([
    repo.listActive(orgId, channelId),
    repo.listSupersededNames(orgId, channelId),
    loadSettings(orgId),
  ]);
  const items = buildItems({ channelId, provider, drafts, supersededNames: superseded, usage: toUsage(settings) });
  return items.map((item) => withBlockedReason(item, drafts, settings, channelId));
}

/** For an approved edit that cannot take over yet: a plain sentence naming the settings that block the switch. */
function withBlockedReason(item: MessageTemplateItem, drafts: readonly WhatsappTemplateDraft[], settings: SettingEntry[], channelId: string): MessageTemplateItem {
  const change = item.pendingChange;
  if (!change || change.state !== "blocked") return item;
  const draft = drafts.find((d) => d.id === change.draftId);
  if (!draft?.replacesTemplateName) return item;
  const next = { name: draft.name, language: draft.language };
  const blocking = entriesNaming(settings, draft.replacesTemplateName, channelId).filter(
    (entry) => repointed(entry, next, draft.details as MessageDetailKey[]) === null,
  );
  if (blocking.length === 0) return item;
  const labels = [...new Set(blocking.map((e) => SHORT_LABEL[e.use] ?? e.use))];
  return {
    ...item,
    pendingChange: { ...change, rejectionReason: `Approved, but it can't replace the current version in: ${labels.join(", ")}.` },
  };
}

async function itemForDraft(orgId: string, channelId: string, draftId: string): Promise<MessageTemplateItem> {
  const items = await itemsFor(orgId, channelId, await providerTemplates(channelId));
  const item = items.find((i) => i.draftId === draftId || i.pendingChange?.draftId === draftId);
  if (!item) throw new AppError("Template not found", 404);
  return item;
}

/**
 * Brings the drafts in line with what the provider says. Approved with no predecessor goes live; approved with a
 * predecessor goes live only if every setting naming the old one can be repointed (else it is blocked and the old one keeps
 * sending); rejected is recorded with the reason.
 */
async function reconcile(orgId: string, channelId: string, provider: SsWhatsappTemplate[], userId: string | null): Promise<void> {
  const drafts = (await repo.listActive(orgId, channelId)).filter((d) => d.state === "submitted" || d.state === "promotion_blocked");
  for (const draft of drafts) {
    try {
      const sent = provider.find((t) => (draft.submittedTemplateId && t.id === draft.submittedTemplateId) || t.name.toLowerCase() === draft.name.toLowerCase());
      if (!sent) continue;
      const status = statusFromProvider(sent.status);
      if (status === "rejected") {
        await repo.setState(orgId, draft.id, { state: "rejected", submittedTemplateId: sent.id, rejectionReason: providerReason(sent) ?? REJECTED_FALLBACK });
        continue;
      }
      if (status !== "approved") continue;
      const predecessor = draft.replacesTemplateName
        ? provider.find((t) => t.name.toLowerCase() === (draft.replacesTemplateName ?? "").toLowerCase())
        : undefined;
      if (!predecessor) {
        await repo.setState(orgId, draft.id, { state: "live", submittedTemplateId: sent.id });
        continue;
      }
      await promote(orgId, channelId, draft, sent, predecessor, userId);
    } catch (err) {
      console.warn(`[message-templates] could not reconcile template ${draft.name} for org ${orgId}:`, err instanceof Error ? err.message : err);
    }
  }
}

async function promote(
  orgId: string,
  channelId: string,
  draft: WhatsappTemplateDraft,
  sent: SsWhatsappTemplate,
  predecessor: SsWhatsappTemplate,
  userId: string | null,
): Promise<void> {
  const naming = entriesNaming(await loadSettings(orgId), predecessor.name, channelId);
  const next = { name: sent.name, language: sent.language ?? draft.language };
  const plan = naming.map((entry) => ({ entry, settings: repointed(entry, next, draft.details as MessageDetailKey[]) }));
  if (plan.some((p) => p.settings === null)) {
    if (draft.state !== "promotion_blocked") await repo.setState(orgId, draft.id, { state: "promotion_blocked", submittedTemplateId: sent.id });
    return;
  }
  for (const p of plan) {
    if (p.settings) await save(orgId, p.entry.slot, p.settings, userId);
  }
  const old = await repo.findActiveByName(orgId, channelId, predecessor.name);
  if (old) {
    await repo.markSuperseded(orgId, [old.id]);
  } else {
    const { baseName, version } = splitVersion(predecessor.name);
    const row = await repo.insert(
      orgId,
      {
        channelId,
        name: predecessor.name,
        baseName,
        version,
        category: predecessor.category === "MARKETING" ? "MARKETING" : "UTILITY",
        language: predecessor.language ?? DEFAULT_TEMPLATE_LANGUAGE,
        headerText: predecessor.header_text ?? null,
        bodyText: predecessor.body_text ?? "",
        footerText: predecessor.footer_text ?? null,
        buttonText: null,
        details: [],
        replacesTemplateName: null,
      },
      "live",
      userId,
      predecessor.id,
    );
    await repo.markSuperseded(orgId, [row.id]);
  }
  await repo.setState(orgId, draft.id, { state: "live", submittedTemplateId: sent.id });
}

async function listFresh(
  orgId: string,
  channelId: string,
  userId: string | null,
  reconcileFirst = true,
): Promise<{ channelId: string; items: MessageTemplateItem[] }> {
  const provider = await providerTemplates(channelId);
  if (reconcileFirst) await reconcile(orgId, channelId, provider, userId);
  return { channelId, items: await itemsFor(orgId, channelId, provider) };
}

export const messageTemplatesService = {
  /** Reconciles with the provider first (promotes approved versions, repoints settings) unless `reconcile` is false: a pure read. */
  list: (orgId: string, channelId: string, userId: string | null, options: { reconcile?: boolean } = {}) =>
    listFresh(orgId, channelId, userId, options.reconcile !== false),

  async sync(orgId: string, channelId: string, userId: string | null): Promise<{ channelId: string; items: MessageTemplateItem[] }> {
    await whatsappTemplatesService.sync(channelId);
    return listFresh(orgId, channelId, userId);
  },

  async createDraft(orgId: string, userId: string | null, input: TemplateDraftInput): Promise<MessageTemplateItem> {
    const provider = await providerTemplates(input.channelId);
    let name = input.name;
    let language = DEFAULT_TEMPLATE_LANGUAGE;
    let replaces: string | null = null;

    if (input.replacesTemplateName) {
      const lower = input.replacesTemplateName.toLowerCase();
      const live = provider.find((t) => t.name.toLowerCase() === lower);
      if (!live) throw new AppError("The template you are changing no longer exists", 404);
      const open = (await repo.listActive(orgId, input.channelId)).find(
        (d) => d.replacesTemplateName?.toLowerCase() === lower && d.state !== "live",
      );
      if (open) throw new AppError(`There is already a change waiting for ${live.name}`, 409);
      const base = splitVersion(live.name).baseName;
      const known = await repo.listNamesByBase(orgId, input.channelId, base);
      const taken = [...(await takenNames(orgId, input.channelId, provider)), ...known.map((k) => k.name), live.name];
      name = nextVersionName(base, taken, known.map((k) => k.version)).name;
      language = live.language ?? language;
      replaces = live.name;
    } else if ((await takenNames(orgId, input.channelId, provider)).has(name.toLowerCase())) {
      throw duplicateError(name);
    }

    assertSavable({ ...input, name });
    const row = await repo.insert(orgId, fieldsFrom(input, name, language, replaces), "draft", userId);
    activityLogService.recordEntity({ orgId, userId }, "settings.template.change", { type: "whatsapp-template", id: row.id, label: name }, { summary: `Created the WhatsApp template draft ${name}` });
    return itemForDraft(orgId, input.channelId, row.id);
  },

  async updateDraft(orgId: string, userId: string | null, draftId: string, input: TemplateDraftInput): Promise<MessageTemplateItem> {
    const draft = await requireDraft(orgId, draftId);
    if (draft.channelId !== input.channelId) throw new AppError("This template belongs to a different WhatsApp number", 400);
    if (draft.state !== "draft" && draft.state !== "rejected") {
      throw new AppError("This template has been sent to Meta and can no longer be changed here", 409);
    }
    const provider = await providerTemplates(draft.channelId);
    const name = draft.replacesTemplateName ? draft.name : input.name;
    if (!draft.replacesTemplateName && (await takenNames(orgId, draft.channelId, provider, draft)).has(name.toLowerCase())) {
      throw duplicateError(name);
    }
    assertSavable({ ...input, name });
    const { baseName, version } = splitVersion(name);
    const row = await repo.updateContent(
      orgId,
      draftId,
      {
        name,
        baseName,
        version,
        category: input.category,
        headerText: input.header,
        bodyText: input.body,
        footerText: input.footer,
        buttonText: input.buttonText,
        details: input.details,
      },
      userId,
    );
    if (!row) throw new AppError("Template not found", 404);
    activityLogService.recordEntity({ orgId, userId }, "settings.template.change", { type: "whatsapp-template", id: draftId, label: name }, { summary: `Edited the WhatsApp template draft ${name}` });
    return itemForDraft(orgId, draft.channelId, row.id);
  },

  async deleteDraft(orgId: string, draftId: string): Promise<{ removed: true }> {
    const draft = await requireDraft(orgId, draftId);
    // A blocked change can be abandoned: the old version stays live and a new edit can then be started.
    if (draft.state !== "draft" && draft.state !== "rejected" && draft.state !== "promotion_blocked") {
      throw new AppError("This template has been sent to Meta and can no longer be removed here", 409);
    }
    await repo.deleteDraft(orgId, draftId);
    activityLogService.recordFromRequest({ action: "settings.template.change", entityType: "whatsapp-template", entityId: draftId, entityLabel: draft.name, summary: `Deleted the WhatsApp template draft ${draft.name}` });
    return { removed: true };
  },

  async submit(orgId: string, userId: string | null, draftId: string): Promise<MessageTemplateItem> {
    const draft = await requireDraft(orgId, draftId);
    if (draft.state !== "draft" && draft.state !== "rejected") {
      throw new AppError("This template has already been sent to Meta", 409);
    }
    const details = draft.details as MessageDetailKey[];
    const issues = templateChecks({
      name: draft.name,
      category: draft.category === "MARKETING" ? "MARKETING" : "UTILITY",
      header: draft.headerText,
      body: draft.bodyText,
      footer: draft.footerText,
      buttonText: draft.buttonText,
      details,
    });
    if (issues.length > 0) throw new AppError(issues[0].message, 400);
    if (details.some((d) => SOURCE_FOR_DETAIL[d] === null)) throw new AppError("One of the details cannot be used in a WhatsApp template yet", 400);

    const buttonUrl = draft.buttonText ? tryPortalUrl("/portal/login") : null;
    if (draft.buttonText && !buttonUrl) throw new AppError(SITE_ADDRESS_ERROR, 409);

    const state = await connectionOf(draft.channelId);
    if (state !== "connected") throw new AppError(CONNECTION_MESSAGE[state], 409);

    const provider = await providerTemplates(draft.channelId);
    const taken = await takenNames(orgId, draft.channelId, provider, draft);
    let name = draft.name;
    if (taken.has(name.toLowerCase())) {
      const base = splitVersion(name).baseName;
      const known = await repo.listNamesByBase(orgId, draft.channelId, base);
      const next = nextVersionName(base, [...taken, ...known.map((k) => k.name)], known.map((k) => k.version));
      name = next.name;
      await repo.setName(orgId, draftId, name, next.version);
    }

    const created = await whatsappTemplatesService.create({
      channel_id: draft.channelId,
      name,
      category: draft.category === "MARKETING" ? "MARKETING" : "UTILITY",
      language: draft.language || DEFAULT_TEMPLATE_LANGUAGE,
      header_text: draft.headerText ?? undefined,
      body_text: draft.bodyText,
      body_examples: details.map((d) => SAMPLE_VALUES[d]),
      footer_text: draft.footerText ?? undefined,
      buttons: draft.buttonText && buttonUrl ? [{ type: "URL", text: draft.buttonText, url: buttonUrl }] : undefined,
    });
    await repo.setState(orgId, draftId, { state: "submitted", submittedTemplateId: created.id ?? created.template_id, rejectionReason: null });
    activityLogService.recordEntity({ orgId, userId }, "settings.template.change", { type: "whatsapp-template", id: draftId, label: draft.name }, { summary: `Sent the WhatsApp template ${draft.name} to Meta for approval` });
    return itemForDraft(orgId, draft.channelId, draftId);
  },

  /** Records which detail each {{n}} of an already-live template stands for. Nothing is sent to Meta. */
  async setLiveDetails(orgId: string, userId: string | null, templateId: string, channelId: string, details: MessageDetailKey[]): Promise<MessageTemplateItem> {
    const provider = await providerTemplates(channelId);
    const live = provider.find((t) => t.id === templateId);
    if (!live) throw new AppError("Template not found", 404);
    if (details.length !== placeholderCount(live.body_text ?? "")) {
      throw new AppError("Choose one detail for each {{number}} in the message", 400);
    }
    const existing = await repo.findActiveByName(orgId, channelId, live.name);
    if (existing && existing.state !== "live") throw new AppError("This template is waiting for Meta and cannot be mapped yet", 409);
    if (existing) {
      await repo.setDetails(orgId, existing.id, details, userId);
    } else {
      const { baseName, version } = splitVersion(live.name);
      const button = (live.buttons ?? [])[0];
      await repo.insert(
        orgId,
        {
          channelId,
          name: live.name,
          baseName,
          version,
          category: live.category === "MARKETING" ? "MARKETING" : "UTILITY",
          language: live.language ?? DEFAULT_TEMPLATE_LANGUAGE,
          headerText: live.header_text ?? null,
          bodyText: live.body_text ?? "",
          footerText: live.footer_text ?? null,
          buttonText: button?.text ?? null,
          details,
          replacesTemplateName: null,
        },
        "live",
        userId,
        live.id,
      );
    }
    const items = await itemsFor(orgId, channelId, provider);
    const item = items.find((i) => i.liveTemplateId === templateId);
    if (!item) throw new AppError("Template not found", 404);
    activityLogService.recordEntity({ orgId, userId }, "settings.template.change", { type: "whatsapp-template", id: templateId, label: item.name }, { summary: `Changed the details of the WhatsApp template ${item.name}` });
    return item;
  },

  /** The WhatsApp number is optional: when given the lookup is limited to it, otherwise the template is found across numbers. */
  async removeLive(orgId: string, templateId: string, requestedChannelId?: string): Promise<{ removed: true }> {
    const live = (await providerTemplates(requestedChannelId)).find((t) => t.id === templateId);
    if (!live) throw new AppError("Template not found", 404);
    const channelId = typeof live.channel_id === "string" ? live.channel_id : (requestedChannelId ?? null);
    const uses = entriesNaming(await loadSettings(orgId), live.name, channelId ?? "");
    if (uses.length > 0) {
      const labels = uses.map((u) => USE_LABEL[u.use] ?? u.use);
      throw new AppError(`${live.name} is in use by ${labels.join(", ")}. Choose another template there first.`, 409, true, "TEMPLATE_IN_USE", {
        uses: uses.map((u) => u.use),
      });
    }
    await whatsappTemplatesService.remove(templateId);
    if (channelId) await repo.removeByName(orgId, channelId, live.name);
    activityLogService.recordFromRequest({ action: "settings.template.change", entityType: "whatsapp-template", entityId: templateId, entityLabel: live.name, summary: `Removed the WhatsApp template ${live.name}` });
    return { removed: true };
  },
};
