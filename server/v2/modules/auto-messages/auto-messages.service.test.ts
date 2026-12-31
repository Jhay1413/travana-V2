import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const m = vi.hoisted(() => ({
  repo: {
    listRules: vi.fn(),
    listSmsRows: vi.fn(),
    getQuietHours: vi.fn(),
    setQuietHours: vi.fn(),
    countSentSince: vi.fn(),
    upsertRule: vi.fn(),
    updateSmsRow: vi.fn(),
    findLiveTemplateDetails: vi.fn(),
    findRulesForPurpose: vi.fn(),
    listUpcomingReminderBookings: vi.fn(),
  },
  cm: { getAutoChannel: vi.fn(), setAutoChannel: vi.fn() },
  cmRepo: { isOrgActive: vi.fn(), setSwitchActive: vi.fn() },
  settings: { getPurposeTemplates: vi.fn(), getPinReset: vi.fn(), savePurposeTemplate: vi.fn(), savePinReset: vi.fn() },
  channels: { listChannels: vi.fn(), channelHealth: vi.fn() },
  integration: { resolveConfig: vi.fn() },
  tplRepo: { list: vi.fn() },
  delivery: { resolveVariableValues: vi.fn(), sendTemplate: vi.fn(), templateRecipient: vi.fn() },
  sms: { isSmsConfigured: vi.fn(), sendSms: vi.fn(), consumeSmsCredit: vi.fn(), normalisePhone: vi.fn() },
  users: { findById: vi.fn() },
  usage: { recordSendsevenSend: vi.fn(), recordUsage: vi.fn() },
  orgs: { findById: vi.fn() },
}));

vi.mock("./auto-messages.repository", () => ({
  RulesUnavailableError: class RulesUnavailableError extends Error {},
  autoMessagesRepository: m.repo,
}));
vi.mock("../customer-messaging/customer-messaging.service", () => ({
  SettingsUnavailableError: class SettingsUnavailableError extends Error {},
  customerMessagingService: m.cm,
}));
vi.mock("../customer-messaging/customer-messaging.repository", () => ({ customerMessagingRepository: m.cmRepo }));
vi.mock("../customer-messaging/customer-messaging-readiness.service", () => ({
  mappingMatches: (t: { body_text?: string | null }, c: { variables?: Record<string, unknown> }) =>
    ((t.body_text ?? "").match(/\{\{\d+\}\}/g)?.length ?? 0) === Object.keys(c.variables ?? {}).length,
}));
vi.mock("../whatsapp-templates/whatsapp-settings.service", () => ({ whatsappSettingsService: m.settings }));
vi.mock("../channels/channels.service", () => ({ channelsService: m.channels }));
vi.mock("../conversation-integration/conversation-integration.service", () => ({ conversationIntegrationService: m.integration }));
vi.mock("../../utils/sendseven", () => ({ runWithSendSevenConfigAsync: async (_c: unknown, fn: () => Promise<unknown>) => fn() }));
vi.mock("../whatsapp-templates/whatsapp-templates.repository", () => ({ whatsappTemplatesRepository: m.tplRepo }));
vi.mock("../whatsapp-templates/whatsapp-delivery.service", () => ({
  pickWhatsappChannel: (channels: { id: string; channel_type: string; is_active?: boolean; is_verified?: boolean }[], preferred: string | null) => {
    const ok = channels.filter((c) => c.channel_type === "whatsapp" && c.is_active && c.is_verified);
    return ok.find((c) => c.id === preferred) ?? ok[0];
  },
  ...m.delivery,
}));
vi.mock("../sms/sms.service", () => ({ ...m.sms, mergeTemplate: (b: string) => b }));
vi.mock("../usage/usage.service", () => ({ usageService: m.usage }));
vi.mock("../user/user.repository", () => ({ userRepository: m.users }));
vi.mock("../organization/organization.repository", () => ({ organizationRepository: m.orgs }));

import { autoMessagesService as svc } from "./auto-messages.service";
import { registerAutoMessage, resetRegisteredAutoMessages } from "./auto-messages.registry";

const CHANNEL = { id: "ch1", channel_type: "whatsapp", is_active: true, is_verified: true, name: "Shop" };
const tpl = (over: Record<string, unknown> = {}) => ({ id: "t1", name: "booking_conf", language: "en_GB", status: "APPROVED", body_text: "Hi {{1}}", ...over });
const smsRow = (over: Record<string, unknown> = {}) => ({ id: "s1", active: false, autoTrigger: "on_booking_create", category: "booking_confirmation", triggerDaysBefore: null, body: "Hi {{first_name}}", ...over });
const balanceRow = (over: Record<string, unknown> = {}) => smsRow({ id: "s2", autoTrigger: "days_before_departure", category: "departure", triggerDaysBefore: 14, ...over });
const ruleRow = (over: Record<string, unknown> = {}) => ({ id: "r1", orgId: "o1", purpose: "booking_confirmation", enabled: true, daysOffset: null, sendAs: "shop", smsBody: null, templateName: null, templateChannelId: null, templateLanguage: null, ...over });
const chosen = { templateName: "booking_conf", language: "en_GB", channelId: "ch1", variables: { "1": { source: "client_first_name" } } };

interface Setup {
  channel?: "whatsapp" | "sms";
  rules?: unknown[];
  smsRows?: unknown[];
  templates?: Record<string, unknown>;
  signIn?: unknown;
  templatesAtMeta?: unknown[];
  orgActive?: boolean;
  connected?: boolean;
  needsReconnect?: boolean;
  smsConfigured?: boolean;
}

function setup(o: Setup = {}): void {
  m.cm.getAutoChannel.mockResolvedValue(o.channel ?? "whatsapp");
  m.repo.listRules.mockResolvedValue(o.rules ?? []);
  m.repo.listSmsRows.mockResolvedValue(o.smsRows ?? []);
  m.repo.getQuietHours.mockResolvedValue(false);
  m.repo.countSentSince.mockResolvedValue({ booking_confirmation: 5 });
  m.settings.getPurposeTemplates.mockResolvedValue(o.templates ?? {});
  m.settings.getPinReset.mockResolvedValue(o.signIn ?? { templateName: null, templateLanguage: null, channelId: null, variables: {} });
  m.cmRepo.isOrgActive.mockResolvedValue(o.orgActive ?? true);
  m.sms.isSmsConfigured.mockReturnValue(o.smsConfigured ?? true);
  m.integration.resolveConfig.mockResolvedValue(o.connected === false ? null : { baseUrl: "x", token: "y" });
  m.channels.listChannels.mockResolvedValue([CHANNEL]);
  m.channels.channelHealth.mockResolvedValue(
    o.needsReconnect ? { integrations: [{ id: "ch1", name: "Shop", channel_type: "whatsapp", connection_status: "disconnected", last_error: "token_invalidated" }] } : { integrations: [] },
  );
  m.tplRepo.list.mockResolvedValue({ templates: o.templatesAtMeta ?? [tpl()] });
  m.repo.upsertRule.mockImplementation(async (_o: string, purpose: string, patch: object, seed: object) => ruleRow({ purpose, ...seed, ...patch }));
  m.cmRepo.setSwitchActive.mockResolvedValue(1);
}

const item = async (key: string) => (await svc.list("o1")).items.find((i) => i.key === key)!;
const reasonOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { statusCode: number; details?: { reason?: string }; code?: string };
    return { status: err.statusCode, reason: err.details?.reason, code: err.code };
  }
  return null;
};

const SWEEP = "SMS_DEPARTURE_SWEEP_ENABLED";
let savedEnv: string | undefined;
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  savedEnv = process.env[SWEEP];
  process.env[SWEEP] = "true";
  resetRegisteredAutoMessages();
});
afterEach(() => {
  if (savedEnv === undefined) delete process.env[SWEEP];
  else process.env[SWEEP] = savedEnv;
});

describe("list: on/off and precedence", () => {
  it("with no rule, the legacy SMS row's active flag decides on", async () => {
    setup({ smsRows: [smsRow({ active: true })], templates: { booking_confirmation: chosen } });
    const i = await item("booking_confirmation");
    expect(i).toMatchObject({ on: true, state: "sending", stateReason: null, sentThisMonth: 5 });
  });

  it("with no rule and no active row it is off", async () => {
    setup({ smsRows: [smsRow({ active: false })], templates: { booking_confirmation: chosen } });
    expect(await item("booking_confirmation")).toMatchObject({ on: false, state: "off", canSwitchOn: true });
  });

  it("a rule wins over the SMS row in both directions", async () => {
    setup({ smsRows: [smsRow({ active: true })], rules: [ruleRow({ enabled: false })], templates: { booking_confirmation: chosen } });
    expect((await item("booking_confirmation")).on).toBe(false);
    setup({ smsRows: [smsRow({ active: false })], rules: [ruleRow({ enabled: true })], templates: { booking_confirmation: chosen } });
    expect((await item("booking_confirmation")).on).toBe(true);
  });

  it("lists the four newer messages as registered-but-off rows that cannot be switched on", async () => {
    setup();
    const view = await svc.list("o1");
    expect(view.items.map((i) => i.key)).toEqual([
      "booking_confirmation", "portal_ready", "departure_reminder", "portal_sign_in",
      "quote_follow_up", "welcome_home", "birthday", "out_of_hours",
      "balance_chase_1", "balance_chase_2", "balance_chase_final", "balance_new_date",
    ]);
    for (const key of ["quote_follow_up", "welcome_home", "birthday", "out_of_hours"]) {
      expect(view.items.find((i) => i.key === key)).toMatchObject({ on: false, state: "off", canSwitchOn: false, stateReason: null });
    }
  });

  it("the sign-in link is always on and has no switch", async () => {
    setup();
    expect(await item("portal_sign_in")).toMatchObject({ on: true, alwaysOn: true, canSwitchOn: false, state: "sending" });
  });

  it("reminder timing reads the rule's days, then the SMS row's days, then the default", async () => {
    setup({ smsRows: [balanceRow({ active: true })], templates: { departure_reminder: chosen } });
    expect((await item("departure_reminder")).timing).toEqual({ kind: "days_before", days: 14, anchor: "departure" });
    setup({ smsRows: [balanceRow({ active: true })], rules: [ruleRow({ purpose: "departure_reminder", daysOffset: 10 })], templates: { departure_reminder: chosen } });
    expect((await item("departure_reminder")).timing).toMatchObject({ days: 10 });
    setup({});
    expect((await item("departure_reminder")).timing).toMatchObject({ days: 3 });
  });
});

describe("the staff-sent balance messages (no switch, no timing)", () => {
  it("are listed always on, with an event timing, even with no template chosen", async () => {
    setup();
    for (const key of ["balance_chase_1", "balance_chase_2", "balance_chase_final", "balance_new_date"]) {
      expect(await item(key)).toMatchObject({ on: true, alwaysOn: true, canSwitchOn: false, state: "sending", timing: { kind: "event", text: "Sent by staff from the Balances page" } });
    }
  });

  it("cannot be switched (409), and clearing a template is allowed", async () => {
    setup();
    expect(await reasonOf(svc.setSwitch("o1", "balance_chase_1", false, "u1"))).toMatchObject({ status: 409, code: "auto_message_always_on" });
    setup({ rules: [ruleRow({ purpose: "balance_chase_1", templateName: "bal_1", templateChannelId: "ch1", templateLanguage: "en_GB" })] });
    await svc.update("o1", "balance_chase_1", { template: null }, "u1");
    expect(m.repo.upsertRule).toHaveBeenCalledWith("o1", "balance_chase_1", { templateName: null, templateChannelId: null, templateLanguage: null }, expect.anything(), "u1");
  });

  it("saves the agency's own text on the rule", async () => {
    setup();
    await svc.update("o1", "balance_chase_2", { smsBody: "Hi {{first_name}}, {{balance_amount}} is due {{balance_due_date}}" }, "u1");
    expect(m.repo.upsertRule).toHaveBeenCalledWith("o1", "balance_chase_2", { smsBody: "Hi {{first_name}}, {{balance_amount}} is due {{balance_due_date}}" }, expect.anything(), "u1");
  });

  it("the wording read for a send maps the template's authored details to variable sources", async () => {
    m.repo.findRulesForPurpose.mockResolvedValue([ruleRow({ purpose: "balance_chase_1", smsBody: "Pay {{balance_amount}}", templateName: "bal_1", templateChannelId: "ch1", templateLanguage: "en_GB" })]);
    m.repo.findLiveTemplateDetails.mockResolvedValue(["first_name", "balance_amount", "balance_due_date"]);
    expect(await svc.staffMessageWording("o1", "balance_chase_1")).toEqual({
      smsBody: "Pay {{balance_amount}}",
      template: { name: "bal_1", channelId: "ch1", language: "en_GB", variables: { "1": { source: "client_first_name" }, "2": { source: "balance_amount" }, "3": { source: "balance_due_date" } } },
    });
  });

  it("no rule, or a template whose details are unknown, means no template (the built-in text still works)", async () => {
    m.repo.findRulesForPurpose.mockResolvedValue([]);
    expect(await svc.staffMessageWording("o1", "balance_new_date")).toEqual({ template: null, smsBody: null });
    m.repo.findRulesForPurpose.mockResolvedValue([ruleRow({ purpose: "balance_new_date", templateName: "x", templateChannelId: "ch1", templateLanguage: "en_GB" })]);
    m.repo.findLiveTemplateDetails.mockResolvedValue(null);
    expect((await svc.staffMessageWording("o1", "balance_new_date")).template).toBeNull();
  });
});

describe("list: state reasons", () => {
  const onWith = (over: Setup) => setup({ rules: [ruleRow({ enabled: true })], ...over });

  it("connection dropped: stays on, state paused (needs_reconnect)", async () => {
    onWith({ templates: { booking_confirmation: chosen }, needsReconnect: true });
    expect(await item("booking_confirmation")).toMatchObject({ on: true, state: "paused", stateReason: "needs_reconnect" });
  });

  it("not connected at all: on, paused (not_connected)", async () => {
    onWith({ templates: { booking_confirmation: chosen }, connected: false });
    expect(await item("booking_confirmation")).toMatchObject({ on: true, state: "paused", stateReason: "not_connected" });
  });

  it("no template chosen: on, blocked (pick_template)", async () => {
    onWith({});
    expect(await item("booking_confirmation")).toMatchObject({ on: true, state: "blocked", stateReason: "pick_template" });
  });

  it("template not approved: blocked", async () => {
    onWith({ templates: { booking_confirmation: chosen }, templatesAtMeta: [tpl({ status: "PENDING" })] });
    expect(await item("booking_confirmation")).toMatchObject({ state: "blocked", stateReason: "template_not_approved" });
  });

  it("template gone: blocked (template_missing)", async () => {
    onWith({ templates: { booking_confirmation: chosen }, templatesAtMeta: [] });
    expect(await item("booking_confirmation")).toMatchObject({ state: "blocked", stateReason: "template_missing" });
  });

  it("template edited so its placeholders no longer match: blocked (mapping_mismatch)", async () => {
    onWith({ templates: { booking_confirmation: chosen }, templatesAtMeta: [tpl({ body_text: "Hi {{1}} {{2}}" })] });
    expect(await item("booking_confirmation")).toMatchObject({ state: "blocked", stateReason: "mapping_mismatch" });
  });

  it("suspended agency: blocked (org_suspended)", async () => {
    onWith({ templates: { booking_confirmation: chosen }, orgActive: false });
    expect(await item("booking_confirmation")).toMatchObject({ state: "blocked", stateReason: "org_suspended" });
  });

  it("text channel without SMS configured: blocked (sms_not_configured)", async () => {
    onWith({ channel: "sms", smsRows: [smsRow()], smsConfigured: false });
    expect(await item("booking_confirmation")).toMatchObject({ state: "blocked", stateReason: "sms_not_configured" });
  });

  it("text channel with no text: blocked (pick_template)", async () => {
    onWith({ channel: "sms", smsRows: [] });
    expect(await item("booking_confirmation")).toMatchObject({ state: "blocked", stateReason: "pick_template" });
  });

  it("an OFF message that cannot be switched on says why, and stays off", async () => {
    setup({ rules: [ruleRow({ enabled: false })] });
    expect(await item("booking_confirmation")).toMatchObject({ on: false, state: "off", canSwitchOn: false, stateReason: "pick_template" });
  });

  it("an OFF message that can be switched on has no reason", async () => {
    setup({ rules: [ruleRow({ enabled: false })], templates: { booking_confirmation: chosen } });
    expect(await item("booking_confirmation")).toMatchObject({ on: false, state: "off", canSwitchOn: true, stateReason: null });
  });

  it("sweep off: reminders are paused (scheduler_off) but event messages still send", async () => {
    process.env[SWEEP] = "false";
    setup({
      rules: [ruleRow({ purpose: "departure_reminder", daysOffset: 14 }), ruleRow({ purpose: "booking_confirmation", daysOffset: null })],
      templates: { departure_reminder: chosen, booking_confirmation: chosen },
    });
    const view = await svc.list("o1");
    expect(view.schedulerEnabled).toBe(false);
    expect(view.items.find((i) => i.key === "departure_reminder")).toMatchObject({ on: true, state: "paused", stateReason: "scheduler_off" });
    expect(view.items.find((i) => i.key === "booking_confirmation")).toMatchObject({ state: "sending" });
  });

  it("an unreadable agency channel setting fails the whole read (503), never a guess", async () => {
    setup();
    const { SettingsUnavailableError } = await import("../customer-messaging/customer-messaging.service");
    m.cm.getAutoChannel.mockRejectedValue(new SettingsUnavailableError());
    expect(await reasonOf(svc.list("o1"))).toMatchObject({ status: 503 });
  });
});

describe("switch-on refusal matrix (409 + reason)", () => {
  it("no template chosen -> pick_template", async () => {
    setup({ smsRows: [smsRow()] });
    expect(await reasonOf(svc.setSwitch("o1", "booking_confirmation", true, "u1"))).toEqual({ status: 409, reason: "pick_template", code: "auto_message_blocked" });
    expect(m.repo.upsertRule).not.toHaveBeenCalled();
    expect(m.cmRepo.setSwitchActive).not.toHaveBeenCalled();
  });

  it("template not approved -> template_not_approved", async () => {
    setup({ templates: { booking_confirmation: chosen }, templatesAtMeta: [tpl({ status: "REJECTED" })] });
    expect((await reasonOf(svc.setSwitch("o1", "booking_confirmation", true, "u1")))?.reason).toBe("template_not_approved");
    expect(m.repo.upsertRule).not.toHaveBeenCalled();
  });

  it("template missing -> template_missing", async () => {
    setup({ templates: { booking_confirmation: chosen }, templatesAtMeta: [] });
    expect((await reasonOf(svc.setSwitch("o1", "booking_confirmation", true, "u1")))?.reason).toBe("template_missing");
  });

  it("mapping no longer valid -> mapping_mismatch", async () => {
    setup({ templates: { booking_confirmation: chosen }, templatesAtMeta: [tpl({ body_text: "Hi {{1}} {{2}}" })] });
    expect((await reasonOf(svc.setSwitch("o1", "booking_confirmation", true, "u1")))?.reason).toBe("mapping_mismatch");
  });

  it("connection down -> not_connected / needs_reconnect (cannot verify the template)", async () => {
    setup({ templates: { booking_confirmation: chosen }, connected: false });
    expect((await reasonOf(svc.setSwitch("o1", "booking_confirmation", true, "u1")))?.reason).toBe("not_connected");
    setup({ templates: { booking_confirmation: chosen }, needsReconnect: true });
    expect((await reasonOf(svc.setSwitch("o1", "booking_confirmation", true, "u1")))?.reason).toBe("needs_reconnect");
  });

  it("text channel: no body -> pick_template; SMS not configured -> sms_not_configured", async () => {
    setup({ channel: "sms", smsRows: [] });
    expect((await reasonOf(svc.setSwitch("o1", "booking_confirmation", true, "u1")))?.reason).toBe("pick_template");
    setup({ channel: "sms", smsRows: [smsRow()], smsConfigured: false });
    expect((await reasonOf(svc.setSwitch("o1", "booking_confirmation", true, "u1")))?.reason).toBe("sms_not_configured");
  });

  it("suspended agency -> org_suspended", async () => {
    setup({ templates: { booking_confirmation: chosen }, orgActive: false });
    expect((await reasonOf(svc.setSwitch("o1", "booking_confirmation", true, "u1")))?.reason).toBe("org_suspended");
  });

  it("the sweep being off does NOT refuse: the message is saved on and shows Paused", async () => {
    process.env[SWEEP] = "false";
    setup({ templates: { departure_reminder: chosen }, smsRows: [balanceRow()] });
    const res = await svc.setSwitch("o1", "departure_reminder", true, "u1");
    expect(res).toMatchObject({ on: true, state: "paused", stateReason: "scheduler_off" });
  });

  it("a placeholder (not built yet) is refused", async () => {
    setup();
    expect(await reasonOf(svc.setSwitch("o1", "birthday", true, "u1"))).toMatchObject({ status: 409, code: "auto_message_not_available" });
  });

  it("the sign-in link cannot be switched", async () => {
    setup();
    expect(await reasonOf(svc.setSwitch("o1", "portal_sign_in", false, "u1"))).toMatchObject({ status: 409, code: "auto_message_always_on" });
  });
});

describe("switching", () => {
  it("switch on with an approved, mapped template saves an enabled rule and mirrors the matching SMS rows", async () => {
    setup({ templates: { departure_reminder: chosen }, smsRows: [smsRow(), balanceRow({ active: false })] });
    const res = await svc.setSwitch("o1", "departure_reminder", true, "u1");
    expect(m.repo.upsertRule).toHaveBeenCalledWith("o1", "departure_reminder", { enabled: true }, { enabled: false, daysOffset: 14 }, "u1");
    expect(m.cmRepo.setSwitchActive).toHaveBeenCalledWith("o1", ["s2"], true);
    expect(res.on).toBe(true);
  });

  it("switch off is always allowed, even with the connection down", async () => {
    setup({ rules: [ruleRow({ enabled: true })], templates: { booking_confirmation: chosen }, connected: false, smsRows: [smsRow({ active: true })] });
    const res = await svc.setSwitch("o1", "booking_confirmation", false, "u1");
    expect(m.repo.upsertRule).toHaveBeenCalledWith("o1", "booking_confirmation", { enabled: false }, expect.anything(), "u1");
    expect(m.cmRepo.setSwitchActive).toHaveBeenCalledWith("o1", ["s1"], false);
    expect(res.on).toBe(false);
  });

  it("a new rule starts from what is happening now, so creating one changes nothing by itself", async () => {
    setup({ templates: { departure_reminder: chosen }, smsRows: [balanceRow({ active: true, triggerDaysBefore: 21 })] });
    await svc.update("o1", "departure_reminder", { sendAs: "agent" }, "u1");
    expect(m.repo.upsertRule).toHaveBeenCalledWith("o1", "departure_reminder", { sendAs: "agent" }, { enabled: true, daysOffset: 21 }, "u1");
  });

  it("a database without the rules table says so (503) instead of pretending to save", async () => {
    setup({ templates: { booking_confirmation: chosen } });
    const { RulesUnavailableError } = await import("./auto-messages.repository");
    m.repo.upsertRule.mockRejectedValue(new RulesUnavailableError());
    expect(await reasonOf(svc.setSwitch("o1", "booking_confirmation", true, "u1"))).toMatchObject({ status: 503 });
  });

  it("quiet hours only stores the switch", async () => {
    m.repo.setQuietHours.mockResolvedValue(true);
    expect(await svc.setQuietHours("o1", true, "u1")).toEqual({ on: true, from: "21:00", to: "08:00" });
    expect(m.repo.setQuietHours).toHaveBeenCalledWith("o1", true, "u1");
  });
});

describe("update", () => {
  it("days outside the message's range are refused", async () => {
    setup({ templates: { departure_reminder: chosen } });
    expect((await reasonOf(svc.update("o1", "departure_reminder", { days: 366 }, "u1")))?.status).toBe(400);
    expect((await reasonOf(svc.update("o1", "booking_confirmation", { days: 3 }, "u1")))?.status).toBe(400);
    expect(m.repo.upsertRule).not.toHaveBeenCalled();
  });

  it("days are saved on the rule and on the SMS row standing for the message", async () => {
    setup({ templates: { departure_reminder: chosen }, smsRows: [balanceRow({ active: true })] });
    await svc.update("o1", "departure_reminder", { days: 10 }, "u1");
    expect(m.repo.updateSmsRow).toHaveBeenCalledWith("o1", "s2", { triggerDaysBefore: 10 });
    expect(m.repo.upsertRule).toHaveBeenCalledWith("o1", "departure_reminder", { daysOffset: 10 }, expect.anything(), "u1");
  });

  it("a template must exist and be approved, and keeps the saved mapping when it is the same template", async () => {
    setup({ templates: { booking_confirmation: chosen } });
    await svc.update("o1", "booking_confirmation", { template: { name: "booking_conf", channelId: "ch1", language: "en_GB" } }, "u1");
    expect(m.settings.savePurposeTemplate).toHaveBeenCalledWith("o1", "booking_confirmation", expect.objectContaining({ variables: chosen.variables }), "u1");

    setup({ templatesAtMeta: [tpl({ status: "PENDING" })] });
    expect((await reasonOf(svc.update("o1", "booking_confirmation", { template: { name: "booking_conf", channelId: "ch1", language: "en_GB" } }, "u1")))?.reason).toBe("template_not_approved");
    setup({ templatesAtMeta: [] });
    expect((await reasonOf(svc.update("o1", "booking_confirmation", { template: { name: "nope", channelId: "ch1", language: "en_GB" } }, "u1")))?.reason).toBe("template_missing");
  });

  it("a different template takes its mapping from how it was authored; unknown authoring is refused", async () => {
    setup({ templatesAtMeta: [tpl({ name: "other", body_text: "Hi {{1}}, {{2}}" })] });
    m.repo.findLiveTemplateDetails.mockResolvedValue(["first_name", "destination"]);
    await svc.update("o1", "booking_confirmation", { template: { name: "other", channelId: "ch1", language: "en_GB" } }, "u1");
    expect(m.settings.savePurposeTemplate).toHaveBeenCalledWith(
      "o1", "booking_confirmation",
      expect.objectContaining({ variables: { "1": { source: "client_first_name" }, "2": { source: "destination" } } }),
      "u1",
    );
    m.settings.savePurposeTemplate.mockClear();
    m.repo.findLiveTemplateDetails.mockResolvedValue(null);
    expect((await reasonOf(svc.update("o1", "booking_confirmation", { template: { name: "other", channelId: "ch1", language: "en_GB" } }, "u1")))?.reason).toBe("mapping_mismatch");
    expect(m.settings.savePurposeTemplate).not.toHaveBeenCalled();
  });

  it("clearing the template of a message that is on is refused", async () => {
    setup({ rules: [ruleRow({ enabled: true })], templates: { booking_confirmation: chosen } });
    expect((await reasonOf(svc.update("o1", "booking_confirmation", { template: null }, "u1")))?.reason).toBe("pick_template");
    expect(m.settings.savePurposeTemplate).not.toHaveBeenCalled();
  });

  it("the text of a built-in message lives in its SMS row; with no row it is refused", async () => {
    setup({ smsRows: [smsRow()] });
    await svc.update("o1", "booking_confirmation", { smsBody: "New text" }, "u1");
    expect(m.repo.updateSmsRow).toHaveBeenCalledWith("o1", "s1", { body: "New text" });
    setup({ smsRows: [] });
    expect((await reasonOf(svc.update("o1", "booking_confirmation", { smsBody: "New text" }, "u1")))?.status).toBe(409);
  });

  it("the agency's channel is agency-wide", async () => {
    setup();
    await svc.update("o1", "booking_confirmation", { channel: "sms" }, "u1");
    expect(m.cm.setAutoChannel).toHaveBeenCalledWith("o1", "sms");
  });

  it("a placeholder cannot be edited", async () => {
    setup();
    expect((await reasonOf(svc.update("o1", "welcome_home", { days: 2 }, "u1")))?.code).toBe("auto_message_not_available");
  });
});

describe("upcoming", () => {
  const NOW = new Date("2026-12-10T08:00:00Z");
  const base = { rules: [ruleRow({ purpose: "departure_reminder", daysOffset: 14 })], templates: { departure_reminder: chosen } };

  it("event messages have nothing scheduled", async () => {
    setup();
    expect(await svc.upcoming("o1", "booking_confirmation", NOW)).toEqual({ kind: "event" });
  });

  it("a message that is off has nothing coming up", async () => {
    setup({ rules: [ruleRow({ purpose: "departure_reminder", enabled: false, daysOffset: 14 })] });
    expect(await svc.upcoming("o1", "departure_reminder", NOW)).toEqual({ kind: "scheduled", items: [] });
    expect(m.repo.listUpcomingReminderBookings).not.toHaveBeenCalled();
  });

  it("asks the org-scoped query for departures N days out, and returns the next three sends at 09:00 UK", async () => {
    setup(base);
    m.repo.listUpcomingReminderBookings.mockResolvedValue([
      { bookingId: "b1", travelDate: "2026-12-24", destination: "Tenerife", firstName: "Sarah", surename: "Jones" },
      { bookingId: "b2", travelDate: "2026-12-25", destination: null, firstName: "Tom", surename: "Lee" },
      { bookingId: "b3", travelDate: "2026-12-26", destination: "Rome", firstName: "A", surename: "B" },
      { bookingId: "b4", travelDate: "2026-12-27", destination: "Paris", firstName: "C", surename: "D" },
      // 10 Dec 09:00 is after "now" (08:00) so this one is still due today.
      { bookingId: "b0", travelDate: "2026-12-24", destination: "Early", firstName: "Z", surename: "Z" },
    ]);
    const res = await svc.upcoming("o1", "departure_reminder", NOW);
    expect(m.repo.listUpcomingReminderBookings).toHaveBeenCalledWith({ orgId: "o1", purpose: "departure_reminder", fromDate: "2026-12-24", toDate: "2026-12-31", limit: 20 });
    expect(res.kind).toBe("scheduled");
    if (res.kind !== "scheduled") return;
    expect(res.items).toHaveLength(3);
    expect(res.items[0]).toEqual({ who: "Sarah Jones", destination: "Tenerife", sendAt: "2026-12-10T09:00:00.000Z" });
    expect(res.items[1]?.who).toBe("Z Z");
  });

  it("drops sends already past or beyond seven days", async () => {
    setup(base);
    m.repo.listUpcomingReminderBookings.mockResolvedValue([
      { bookingId: "late", travelDate: "2026-12-24", destination: "X", firstName: "Late", surename: "L" },
      { bookingId: "far", travelDate: "2026-12-31", destination: "Y", firstName: "Far", surename: "F" },
    ]);
    // Now is 10:00 UK on the 10th: the 09:00 send for 24 Dec is already past.
    const res = await svc.upcoming("o1", "departure_reminder", new Date("2026-12-10T10:00:00Z"));
    if (res.kind !== "scheduled") throw new Error("expected scheduled");
    expect(res.items.map((i) => i.who)).toEqual(["Far F"]);
  });

  it("asks a registered provider for the newer messages", async () => {
    setup({ rules: [ruleRow({ purpose: "birthday", enabled: true })] });
    const upcoming = vi.fn().mockResolvedValue([{ who: "Ann", destination: null, sendAt: new Date("2026-12-12T09:00:00Z") }]);
    registerAutoMessage({ key: "birthday", name: "Birthday wishes", delivery: "template", timing: () => ({ kind: "on_date", anchor: "birthday" }), days: null, available: true, upcoming });
    const res = await svc.upcoming("o1", "birthday", NOW);
    expect(upcoming).toHaveBeenCalledWith(expect.objectContaining({ orgId: "o1", limit: 3, days: null }));
    expect(res).toEqual({ kind: "scheduled", items: [{ who: "Ann", destination: null, sendAt: "2026-12-12T09:00:00.000Z" }] });
  });
});

describe("test send", () => {
  const ready = () => {
    setup({ rules: [ruleRow({ enabled: true })], templates: { booking_confirmation: chosen } });
    m.users.findById.mockResolvedValue({ id: "u1", firstName: "Pat", phoneNumber: "07700 900123" });
    m.sms.normalisePhone.mockReturnValue("+447700900123");
    m.delivery.resolveVariableValues.mockResolvedValue({ "1": "Pat" });
    m.delivery.templateRecipient.mockImplementation((a: object) => a);
    m.delivery.sendTemplate.mockResolvedValue({ success: true });
  };

  it("sends only to the caller's own saved number (no recipient comes from anywhere else)", async () => {
    ready();
    const res = await svc.testSend("o1", "u-send-1", "booking_confirmation");
    expect(res).toMatchObject({ status: "sent", channel: "whatsapp" });
    expect(m.users.findById).toHaveBeenCalledWith("u-send-1");
    expect(m.delivery.templateRecipient).toHaveBeenCalledWith({ conversationId: null, contactId: null, phone: "+447700900123" });
    expect(m.delivery.sendTemplate).toHaveBeenCalledTimes(1);
    expect(m.usage.recordSendsevenSend).toHaveBeenCalledWith(
      { orgId: "o1", source: "manual" },
      { type: "test", userId: "u-send-1", channelId: "ch1", channelType: "whatsapp" },
    );
  });

  it("with no saved number it says so and sends nothing", async () => {
    ready();
    m.sms.normalisePhone.mockReturnValue(null);
    const res = await svc.testSend("o1", "u-send-2", "booking_confirmation");
    expect(res.status).toBe("not_sent");
    expect(res.message).toMatch(/mobile number/);
    expect(m.delivery.sendTemplate).not.toHaveBeenCalled();
    expect(m.sms.sendSms).not.toHaveBeenCalled();
  });

  it("a second test within 60 seconds is refused (429) and sends nothing more", async () => {
    ready();
    await svc.testSend("o1", "u-send-3", "booking_confirmation");
    expect(await reasonOf(svc.testSend("o1", "u-send-3", "booking_confirmation"))).toMatchObject({ status: 429 });
    expect(m.delivery.sendTemplate).toHaveBeenCalledTimes(1);
  });

  it("a failed send is not_sent and does not arm the guard", async () => {
    ready();
    m.delivery.sendTemplate.mockResolvedValue({ success: false });
    expect((await svc.testSend("o1", "u-send-4", "booking_confirmation")).status).toBe("not_sent");
    expect(m.usage.recordSendsevenSend).not.toHaveBeenCalled();
    m.delivery.sendTemplate.mockResolvedValue({ success: true });
    expect((await svc.testSend("o1", "u-send-4", "booking_confirmation")).status).toBe("sent");
  });

  it("a message that is not ready sends nothing", async () => {
    ready();
    setup({ rules: [ruleRow({ enabled: true })], templates: { booking_confirmation: chosen }, templatesAtMeta: [tpl({ status: "PENDING" })] });
    const res = await svc.testSend("o1", "u-send-5", "booking_confirmation");
    expect(res.status).toBe("not_sent");
    expect(m.delivery.sendTemplate).not.toHaveBeenCalled();
  });

  it("by text, it goes to the caller's own number through the SMS provider", async () => {
    setup({ channel: "sms", smsRows: [smsRow({ active: true })] });
    m.users.findById.mockResolvedValue({ id: "u1", firstName: "Pat", phoneNumber: "07700 900123" });
    m.sms.normalisePhone.mockReturnValue("+447700900123");
    m.orgs.findById.mockResolvedValue({ name: "Sunny" });
    m.sms.consumeSmsCredit.mockResolvedValue({ enabled: false });
    m.sms.sendSms.mockResolvedValue({ sid: "x", status: "sent" });
    const res = await svc.testSend("o1", "u-send-6", "booking_confirmation");
    expect(res).toMatchObject({ status: "sent", channel: "sms" });
    expect(m.sms.sendSms).toHaveBeenCalledWith({ to: "+447700900123", body: expect.stringContaining("[Test]") });
    expect(m.usage.recordUsage).toHaveBeenCalledWith({ orgId: "o1", metric: "sms", type: "test", source: "manual", userId: "u-send-6" });
  });

  it("a newer message without its own test hook says it is not available yet", async () => {
    setup({ rules: [ruleRow({ purpose: "birthday", enabled: true, templateName: "b" })] });
    m.users.findById.mockResolvedValue({ id: "u1", firstName: "Pat", phoneNumber: "07700 900123" });
    m.sms.normalisePhone.mockReturnValue("+447700900123");
    registerAutoMessage({ key: "birthday", name: "Birthday wishes", delivery: "template", timing: () => ({ kind: "on_date", anchor: "birthday" }), days: null, available: true, checkReady: async () => null });
    const res = await svc.testSend("o1", "u-send-7", "birthday");
    expect(res.status).toBe("not_sent");
  });
});

describe("a reminder set up more than once on the Text page (extra days must not be dropped)", () => {
  const two = () => [balanceRow({ id: "s2", active: true, triggerDaysBefore: 7 }), balanceRow({ id: "s3", active: true, triggerDaysBefore: 1 })];
  const MESSAGE = "This reminder is set up more than once on the Text page. Remove the extra ones there first, then manage it here.";

  it("switching on is refused with 409 auto_message_multiple_reminders and nothing is written", async () => {
    setup({ templates: { departure_reminder: chosen }, smsRows: two() });
    const err = await svc.setSwitch("o1", "departure_reminder", true, "u1").catch((e: unknown) => e as { statusCode: number; code?: string; message: string });
    expect(err).toMatchObject({ statusCode: 409, code: "auto_message_multiple_reminders", message: MESSAGE });
    expect(m.repo.upsertRule).not.toHaveBeenCalled();
    expect(m.cmRepo.setSwitchActive).not.toHaveBeenCalled();
  });

  it("changing days or send-as is refused the same way", async () => {
    setup({ templates: { departure_reminder: chosen }, smsRows: two() });
    expect(await reasonOf(svc.update("o1", "departure_reminder", { days: 10 }, "u1"))).toMatchObject({ status: 409, code: "auto_message_multiple_reminders" });
    expect(await reasonOf(svc.update("o1", "departure_reminder", { sendAs: "agent" }, "u1"))).toMatchObject({ status: 409, code: "auto_message_multiple_reminders" });
    expect(m.repo.upsertRule).not.toHaveBeenCalled();
    expect(m.repo.updateSmsRow).not.toHaveBeenCalled();
  });

  it("switching OFF is still allowed and switches every row off", async () => {
    setup({ templates: { departure_reminder: chosen }, smsRows: two() });
    const res = await svc.setSwitch("o1", "departure_reminder", false, "u1");
    expect(m.cmRepo.setSwitchActive).toHaveBeenCalledWith("o1", ["s2", "s3"], false);
    expect(res.on).toBe(false);
  });

  it("one active row is fine, and switching back on wakes only the row that stands for the rule", async () => {
    setup({ rules: [ruleRow({ purpose: "departure_reminder", enabled: false, daysOffset: 7 })], templates: { departure_reminder: chosen }, smsRows: [balanceRow({ id: "s2", active: false, triggerDaysBefore: 7 }), balanceRow({ id: "s3", active: false, triggerDaysBefore: 1 })] });
    await svc.setSwitch("o1", "departure_reminder", true, "u1");
    expect(m.cmRepo.setSwitchActive).toHaveBeenCalledWith("o1", ["s2"], true);
  });

  it("the list still shows the item, on, from the text rows", async () => {
    setup({ templates: { departure_reminder: chosen }, smsRows: two() });
    expect(await item("departure_reminder")).toMatchObject({ on: true, canSwitchOn: true });
  });
});

describe("duplicate rule rows (old data)", () => {
  it("a disabled row stands for the type, so the page shows it off", async () => {
    setup({ rules: [ruleRow({ id: "a", enabled: true }), ruleRow({ id: "b", enabled: false })], templates: { booking_confirmation: chosen } });
    expect((await item("booking_confirmation")).on).toBe(false);
  });
});

describe("SendSeven round trips", () => {
  it("asks for the channels and their health at the same time", async () => {
    setup();
    let release: (channels: unknown[]) => void = () => undefined;
    m.channels.listChannels.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const reading = svc.list("o1");
    // Health has been asked for while the channel list is still unanswered.
    await vi.waitFor(() => expect(m.channels.channelHealth).toHaveBeenCalledTimes(1));
    release([CHANNEL]);
    await reading;
    expect(m.channels.listChannels).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["whatsapp", "sms"],
    ["sms", "whatsapp"],
  ] as const)("saving only the channel (%s to %s) never calls SendSeven", async (from, to) => {
    setup({ channel: from, templates: { booking_confirmation: chosen } });
    await svc.update("o1", "booking_confirmation", { channel: to }, "u1");
    expect(m.cm.setAutoChannel).toHaveBeenCalledWith("o1", to);
    expect(m.integration.resolveConfig).not.toHaveBeenCalled();
    expect(m.channels.listChannels).not.toHaveBeenCalled();
    expect(m.channels.channelHealth).not.toHaveBeenCalled();
    expect(m.tplRepo.list).not.toHaveBeenCalled();
  });

  it("a change that checks a template still opens the connection, once", async () => {
    setup({ templates: {} });
    m.repo.findLiveTemplateDetails.mockResolvedValue(["first_name"]);
    await svc.update("o1", "booking_confirmation", { template: { name: "booking_conf", channelId: "ch1", language: "en_GB" } }, "u1");
    expect(m.channels.listChannels).toHaveBeenCalledTimes(1);
    expect(m.channels.channelHealth).toHaveBeenCalledTimes(1);
  });
});
