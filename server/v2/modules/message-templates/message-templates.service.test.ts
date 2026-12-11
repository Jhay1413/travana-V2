import { describe, it, expect, vi, beforeEach } from "vitest";
import type { WhatsappTemplateSettings, SsWhatsappTemplate } from "../whatsapp-templates/whatsapp-templates.types";
import type { WhatsappTemplateDraft } from "./message-templates.types";

vi.mock("./message-templates.repository", () => ({
  messageTemplatesRepository: {
    listActive: vi.fn(), listSupersededNames: vi.fn(), findById: vi.fn(), findActiveByName: vi.fn(), listNamesByBase: vi.fn(),
    insert: vi.fn(), updateContent: vi.fn(), setDetails: vi.fn(), setName: vi.fn(), setState: vi.fn(),
    markSuperseded: vi.fn(), deleteDraft: vi.fn(), removeByName: vi.fn(),
  },
}));
vi.mock("../whatsapp-templates/whatsapp-templates.service", () => ({
  whatsappTemplatesService: { list: vi.fn(), sync: vi.fn(), create: vi.fn(), remove: vi.fn() },
}));
vi.mock("../whatsapp-templates/whatsapp-settings.service", () => ({
  whatsappSettingsService: {
    getQuote: vi.fn(), getUpdate: vi.fn(), getPinReset: vi.fn(), getPurposeTemplates: vi.fn(),
    saveQuote: vi.fn(), saveUpdate: vi.fn(), savePinReset: vi.fn(), savePurposeTemplate: vi.fn(),
  },
}));
vi.mock("../auto-messages/auto-messages.repository", () => ({
  autoMessagesRepository: { listRules: vi.fn() },
  repointRuleTemplate: vi.fn(),
}));
vi.mock("../channels/channels.service", () => ({ channelsService: { listChannels: vi.fn(), channelHealth: vi.fn() } }));
vi.mock("../../utils/hosts", () => ({ SITE_ADDRESS_ERROR: "no site", tryPortalUrl: vi.fn(() => "https://hub.example/portal/login") }));

import { messageTemplatesService as svc } from "./message-templates.service";
import { messageTemplatesRepository as repo } from "./message-templates.repository";
import { whatsappTemplatesService as provider } from "../whatsapp-templates/whatsapp-templates.service";
import { whatsappSettingsService as settings } from "../whatsapp-templates/whatsapp-settings.service";
import { channelsService } from "../channels/channels.service";
import { autoMessagesRepository, repointRuleTemplate } from "../auto-messages/auto-messages.repository";
import type { AutoMessageRule } from "@shared/schema";

const ORG = "org1";
const CH = "ch1";
const empty: WhatsappTemplateSettings = { templateName: null, templateLanguage: null, channelId: null, variables: {} };

function ss(over: Partial<SsWhatsappTemplate> & { id: string; name: string }): SsWhatsappTemplate {
  return { status: "APPROVED", language: "en", category: "UTILITY", channel_id: CH, body_text: "Hi {{1}}, your quote is ready", ...over };
}
function draft(over: Partial<WhatsappTemplateDraft> & { id: string; name: string }): WhatsappTemplateDraft {
  return {
    orgId: ORG, channelId: CH, baseName: over.name, version: 1, category: "UTILITY", language: "en",
    headerText: null, bodyText: "Hi {{1}}, hello there", footerText: null, buttonText: null, details: ["first_name"],
    replacesTemplateName: null, state: "draft", submittedTemplateId: null, rejectionReason: null,
    createdBy: null, updatedBy: null, createdAt: new Date(), updatedAt: new Date(), ...over,
  };
}

let providerList: SsWhatsappTemplate[];
let drafts: WhatsappTemplateDraft[];

beforeEach(() => {
  vi.resetAllMocks();
  providerList = [];
  drafts = [];
  vi.mocked(provider.list).mockImplementation(async () => ({ templates: providerList, total: providerList.length }));
  vi.mocked(repo.listActive).mockImplementation(async () => drafts);
  vi.mocked(repo.listSupersededNames).mockResolvedValue([]);
  vi.mocked(repo.listNamesByBase).mockResolvedValue([]);
  vi.mocked(repo.findActiveByName).mockResolvedValue(null);
  vi.mocked(repo.setState).mockResolvedValue(null);
  vi.mocked(settings.getQuote).mockResolvedValue(empty);
  vi.mocked(settings.getUpdate).mockResolvedValue(empty);
  vi.mocked(settings.getPinReset).mockResolvedValue(empty);
  vi.mocked(settings.getPurposeTemplates).mockResolvedValue({});
  vi.mocked(autoMessagesRepository.listRules).mockResolvedValue([]);
  vi.mocked(repointRuleTemplate).mockResolvedValue(1);
  vi.mocked(channelsService.listChannels).mockResolvedValue([{ id: CH, channel_type: "whatsapp", name: "Shop", is_active: true }]);
  vi.mocked(channelsService.channelHealth).mockResolvedValue({ has_errors: false, error_count: 0, integrations: [] });
});

const input = { channelId: CH, name: "hello_there", category: "UTILITY" as const, header: null, body: "Hi {{1}}, hello there", footer: null, buttonText: null, details: ["first_name" as const] };

describe("createDraft", () => {
  it("refuses a name already at the provider or in a draft", async () => {
    providerList = [ss({ id: "t1", name: "Hello_There" })];
    await expect(svc.createDraft(ORG, "u1", input)).rejects.toMatchObject({ statusCode: 409, message: "A template called hello_there already exists" });
    providerList = [];
    drafts = [draft({ id: "d0", name: "hello_there" })];
    await expect(svc.createDraft(ORG, "u1", input)).rejects.toMatchObject({ statusCode: 409 });
    expect(repo.insert).not.toHaveBeenCalled();
  });

  it("an edit of a live template is named with the next free suffix and linked to it", async () => {
    providerList = [ss({ id: "t1", name: "hello_there" })];
    vi.mocked(repo.insert).mockImplementation(async (_o, f) => draft({ id: "d1", name: f.name, replacesTemplateName: f.replacesTemplateName }));
    drafts = [];
    vi.mocked(repo.listActive).mockImplementation(async () => (vi.mocked(repo.insert).mock.calls.length ? [draft({ id: "d1", name: "hello_there_v2", replacesTemplateName: "hello_there" })] : []));
    const item = await svc.createDraft(ORG, "u1", { ...input, replacesTemplateName: "hello_there" });
    const fields = vi.mocked(repo.insert).mock.calls[0][1];
    expect(fields).toMatchObject({ name: "hello_there_v2", version: 2, baseName: "hello_there", replacesTemplateName: "hello_there" });
    expect(item.pendingChange).toMatchObject({ draftId: "d1", state: "not_sent" });
  });

  it("accepts an edit of a REJECTED provider template that has no stored draft (new version, nothing to repoint)", async () => {
    providerList = [ss({ id: "t1", name: "hello_there", status: "REJECTED" })];
    vi.mocked(repo.insert).mockImplementation(async (_o, f) => draft({ id: "d1", name: f.name, replacesTemplateName: f.replacesTemplateName }));
    vi.mocked(repo.listActive).mockImplementation(async () => (vi.mocked(repo.insert).mock.calls.length ? [draft({ id: "d1", name: "hello_there_v2", replacesTemplateName: "hello_there" })] : []));
    const item = await svc.createDraft(ORG, "u1", { ...input, replacesTemplateName: "hello_there" });
    expect(vi.mocked(repo.insert).mock.calls[0][1]).toMatchObject({ name: "hello_there_v2", replacesTemplateName: "hello_there" });
    expect(item.draftId ?? item.pendingChange?.draftId).toBe("d1");
    expect(settings.saveQuote).not.toHaveBeenCalled();
  });

  it("refuses a second change for the same live template", async () => {
    providerList = [ss({ id: "t1", name: "hello_there" })];
    drafts = [draft({ id: "d1", name: "hello_there_v2", replacesTemplateName: "hello_there" })];
    await expect(svc.createDraft(ORG, "u1", { ...input, replacesTemplateName: "hello_there" })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("404s when the template being changed is gone", async () => {
    await expect(svc.createDraft(ORG, "u1", { ...input, replacesTemplateName: "gone" })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("refuses details that do not match the numbered placeholders", async () => {
    await expect(svc.createDraft(ORG, "u1", { ...input, details: [] })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("updateDraft / deleteDraft", () => {
  it("only drafts and rejected ones can be edited or removed", async () => {
    vi.mocked(repo.findById).mockResolvedValue(draft({ id: "d1", name: "x", state: "submitted" }));
    await expect(svc.updateDraft(ORG, "u1", "d1", { ...input, name: "x" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(svc.deleteDraft(ORG, "d1")).rejects.toMatchObject({ statusCode: 409 });
  });

  it("404s a draft of another org (the lookup is org-scoped)", async () => {
    vi.mocked(repo.findById).mockResolvedValue(null);
    await expect(svc.deleteDraft("other", "d1")).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.findById).toHaveBeenCalledWith("other", "d1");
  });

  it("a rejected draft may keep its own name (its sent copy is not a duplicate)", async () => {
    const d = draft({ id: "d1", name: "fresh", state: "rejected", submittedTemplateId: "t9" });
    drafts = [d];
    providerList = [ss({ id: "t9", name: "fresh", status: "REJECTED" })];
    vi.mocked(repo.findById).mockResolvedValue(d);
    vi.mocked(repo.updateContent).mockResolvedValue({ ...d, state: "draft" });
    drafts = [{ ...d, state: "draft" }];
    const item = await svc.updateDraft(ORG, "u1", "d1", { ...input, name: "fresh" });
    expect(item.key).toBe("draft:d1");
  });

  it("removes a plain draft", async () => {
    vi.mocked(repo.findById).mockResolvedValue(draft({ id: "d1", name: "x" }));
    await expect(svc.deleteDraft(ORG, "d1")).resolves.toEqual({ removed: true });
    expect(repo.deleteDraft).toHaveBeenCalledWith(ORG, "d1");
  });
});

describe("submit", () => {
  const ready = draft({ id: "d1", name: "hello_there", details: ["first_name", "destination"], bodyText: "Hi {{1}}, off to {{2}} soon" });

  it("is refused unless the number is connected", async () => {
    vi.mocked(repo.findById).mockResolvedValue(ready);
    vi.mocked(channelsService.channelHealth).mockResolvedValue({
      has_errors: true, error_count: 1,
      integrations: [{ id: CH, name: "Shop", channel_type: "whatsapp", integration_type: null, connection_status: "disconnected", last_error: "token_invalidated", last_error_at: null, email_address: null }],
    });
    await expect(svc.submit(ORG, "u1", "d1")).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("reconnecting") });
    expect(provider.create).not.toHaveBeenCalled();
  });

  it("is refused when the checks fail (a detail at the very start)", async () => {
    vi.mocked(repo.findById).mockResolvedValue(draft({ id: "d1", name: "x", bodyText: "{{1}} hello", details: ["first_name"] }));
    await expect(svc.submit(ORG, "u1", "d1")).rejects.toMatchObject({ statusCode: 400 });
  });

  it("sends examples from the sample values and a Customer Hub button", async () => {
    vi.mocked(repo.findById).mockResolvedValue({ ...ready, buttonText: "Open" });
    vi.mocked(provider.create).mockResolvedValue({ id: "t5", template_id: "m5", status: "PENDING" });
    drafts = [{ ...ready, state: "submitted", submittedTemplateId: "t5" }];
    await svc.submit(ORG, "u1", "d1");
    const arg = vi.mocked(provider.create).mock.calls[0][0];
    expect(arg).toMatchObject({ channel_id: CH, name: "hello_there", language: "en", body_examples: ["Sarah", "Tenerife"], buttons: [{ type: "URL", text: "Open", url: "https://hub.example/portal/login" }] });
    expect(repo.setState).toHaveBeenCalledWith(ORG, "d1", expect.objectContaining({ state: "submitted", submittedTemplateId: "t5" }));
  });

  it("takes the next free suffix when the name has since been used", async () => {
    vi.mocked(repo.findById).mockResolvedValue(ready);
    providerList = [ss({ id: "t1", name: "hello_there" }), ss({ id: "t2", name: "hello_there_v2" })];
    vi.mocked(provider.create).mockResolvedValue({ id: "t5", template_id: null, status: "PENDING" });
    drafts = [{ ...ready, state: "submitted" }];
    await svc.submit(ORG, "u1", "d1");
    expect(repo.setName).toHaveBeenCalledWith(ORG, "d1", "hello_there_v3", 3);
    expect(vi.mocked(provider.create).mock.calls[0][0].name).toBe("hello_there_v3");
  });
});

describe("reconcile on list", () => {
  const sent = draft({ id: "d1", name: "hello_v2", state: "submitted", submittedTemplateId: "t2", details: ["first_name"], replacesTemplateName: "hello" });

  it("approved with no predecessor goes live", async () => {
    drafts = [draft({ id: "d1", name: "fresh", state: "submitted", submittedTemplateId: "t9" })];
    providerList = [ss({ id: "t9", name: "fresh" })];
    await svc.list(ORG, CH, "u1");
    expect(repo.setState).toHaveBeenCalledWith(ORG, "d1", { state: "live", submittedTemplateId: "t9" });
  });

  it("approved with a predecessor repoints every setting that names it, then hides the old one", async () => {
    drafts = [sent];
    providerList = [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2" })];
    vi.mocked(settings.getQuote).mockResolvedValue({ templateName: "hello", templateLanguage: "en", channelId: CH, variables: { "1": { source: "client_first_name" } } });
    vi.mocked(settings.getPurposeTemplates).mockResolvedValue({
      booking_confirmation: { templateName: "hello", language: "en", channelId: CH, variables: { "1": { source: "client_first_name" } } },
    });
    vi.mocked(repo.findActiveByName).mockResolvedValue(draft({ id: "old", name: "hello", state: "live" }));
    await svc.list(ORG, CH, "u1");
    expect(settings.saveQuote).toHaveBeenCalledWith(ORG, { templateName: "hello_v2", templateLanguage: "en", channelId: CH, variables: { "1": { source: "client_first_name" } } }, "u1");
    expect(settings.savePurposeTemplate).toHaveBeenCalledWith(ORG, "booking_confirmation", expect.objectContaining({ templateName: "hello_v2" }), "u1");
    expect(repo.markSuperseded).toHaveBeenCalledWith(ORG, ["old"]);
    expect(repo.setState).toHaveBeenCalledWith(ORG, "d1", { state: "live", submittedTemplateId: "t2" });
  });

  it("a legacy predecessor with no row gets a hidden record so it stays out of the list", async () => {
    drafts = [sent];
    providerList = [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2" })];
    vi.mocked(repo.insert).mockResolvedValue(draft({ id: "hid", name: "hello", state: "superseded" }));
    await svc.list(ORG, CH, "u1");
    expect(repo.insert).toHaveBeenCalledWith(ORG, expect.objectContaining({ name: "hello" }), "live", "u1", "t1");
    expect(repo.markSuperseded).toHaveBeenCalledWith(ORG, ["hid"]);
  });

  it("blocks the promotion (old stays live, nothing repointed) when a setting would no longer pass", async () => {
    drafts = [sent];
    providerList = [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2" })];
    // The general update needs a placeholder that carries the agent's message; the new version has none.
    vi.mocked(settings.getUpdate).mockResolvedValue({ templateName: "hello", templateLanguage: "en", channelId: CH, variables: { "1": { source: "client_first_name" }, "2": { source: "message" } } });
    vi.mocked(settings.getQuote).mockResolvedValue({ templateName: "hello", templateLanguage: "en", channelId: CH, variables: { "1": { source: "client_first_name" } } });
    await svc.list(ORG, CH, "u1");
    expect(repo.setState).toHaveBeenCalledWith(ORG, "d1", { state: "promotion_blocked", submittedTemplateId: "t2" });
    expect(settings.saveQuote).not.toHaveBeenCalled();
    expect(repo.markSuperseded).not.toHaveBeenCalled();
  });

  it("a detail that cannot be filled (shop phone) blocks the promotion", async () => {
    drafts = [{ ...sent, details: ["shop_phone"] }];
    providerList = [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2" })];
    vi.mocked(settings.getQuote).mockResolvedValue({ templateName: "hello", templateLanguage: "en", channelId: CH, variables: { "1": { source: "client_first_name" } } });
    await svc.list(ORG, CH, "u1");
    expect(repo.setState).toHaveBeenCalledWith(ORG, "d1", { state: "promotion_blocked", submittedTemplateId: "t2" });
  });

  it("an already blocked draft that still cannot be promoted is not rewritten", async () => {
    drafts = [{ ...sent, state: "promotion_blocked" }];
    providerList = [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2" })];
    vi.mocked(settings.getUpdate).mockResolvedValue({ templateName: "hello", templateLanguage: "en", channelId: CH, variables: { "1": { source: "message" } } });
    await svc.list(ORG, CH, "u1");
    expect(repo.setState).not.toHaveBeenCalled();
  });

  it("rejected is recorded with the provider reason, or the plain fallback", async () => {
    drafts = [sent];
    providerList = [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2", status: "REJECTED", rejected_reason: "Promotional wording" })];
    await svc.list(ORG, CH, "u1");
    expect(repo.setState).toHaveBeenCalledWith(ORG, "d1", { state: "rejected", submittedTemplateId: "t2", rejectionReason: "Promotional wording" });
    vi.mocked(repo.setState).mockClear();
    providerList = [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2", status: "REJECTED" })];
    await svc.list(ORG, CH, "u1");
    expect(repo.setState).toHaveBeenCalledWith(ORG, "d1", expect.objectContaining({ rejectionReason: "Meta rejected this template." }));
  });

  it("still pending changes nothing, and one failing draft does not break the list", async () => {
    drafts = [sent];
    providerList = [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2", status: "PENDING" })];
    await svc.list(ORG, CH, "u1");
    expect(repo.setState).not.toHaveBeenCalled();
    providerList = [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2" })];
    vi.mocked(settings.getQuote).mockRejectedValueOnce(new Error("db down"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(svc.list(ORG, CH, "u1")).resolves.toBeDefined();
  });
});

describe("list", () => {
  it("reports which messages use a template", async () => {
    providerList = [ss({ id: "t1", name: "hello" })];
    vi.mocked(settings.getUpdate).mockResolvedValue({ templateName: "hello", templateLanguage: "en", channelId: CH, variables: {} });
    const res = await svc.list(ORG, CH, "u1");
    expect(res.items[0].usedBy).toEqual(["general_update"]);
  });
  it("sync asks the provider to sync first", async () => {
    vi.mocked(provider.sync).mockResolvedValue({ synced: 0, added: 0, updated: 0, removed: 0, errors: [] });
    await svc.sync(ORG, CH, "u1");
    expect(provider.sync).toHaveBeenCalledWith(CH);
  });
});

describe("setLiveDetails", () => {
  it("needs one detail per placeholder", async () => {
    providerList = [ss({ id: "t1", name: "old" })];
    await expect(svc.setLiveDetails(ORG, "u1", "t1", CH, [])).rejects.toMatchObject({ statusCode: 400 });
  });
  it("stores details on a new live row for a legacy template without resubmitting", async () => {
    providerList = [ss({ id: "t1", name: "old" })];
    vi.mocked(repo.insert).mockResolvedValue(draft({ id: "d1", name: "old", state: "live" }));
    drafts = [draft({ id: "d1", name: "old", state: "live", submittedTemplateId: "t1" })];
    const item = await svc.setLiveDetails(ORG, "u1", "t1", CH, ["first_name"]);
    expect(repo.insert).toHaveBeenCalledWith(ORG, expect.objectContaining({ name: "old", details: ["first_name"] }), "live", "u1", "t1");
    expect(provider.create).not.toHaveBeenCalled();
    expect(item.details).toEqual(["first_name"]);
  });
  it("updates the existing live row", async () => {
    providerList = [ss({ id: "t1", name: "old" })];
    const row = draft({ id: "d1", name: "old", state: "live", submittedTemplateId: "t1" });
    drafts = [row];
    vi.mocked(repo.findActiveByName).mockResolvedValue(row);
    await svc.setLiveDetails(ORG, "u1", "t1", CH, ["destination"]);
    expect(repo.setDetails).toHaveBeenCalledWith(ORG, "d1", ["destination"], "u1");
  });
});

describe("removeLive", () => {
  it("is refused with the uses listed when a message still uses it", async () => {
    providerList = [ss({ id: "t1", name: "hello" })];
    vi.mocked(settings.getQuote).mockResolvedValue({ templateName: "hello", templateLanguage: "en", channelId: CH, variables: {} });
    await expect(svc.removeLive(ORG, "t1")).rejects.toMatchObject({ statusCode: 409, details: { uses: ["quote_link"] } });
    expect(provider.remove).not.toHaveBeenCalled();
  });
  it("deletes an unused template and its local records", async () => {
    providerList = [ss({ id: "t1", name: "hello" })];
    await expect(svc.removeLive(ORG, "t1")).resolves.toEqual({ removed: true });
    expect(provider.remove).toHaveBeenCalledWith("t1");
    expect(repo.removeByName).toHaveBeenCalledWith(ORG, CH, "hello");
  });
  it("404s an unknown template", async () => {
    await expect(svc.removeLive(ORG, "nope")).rejects.toMatchObject({ statusCode: 404 });
  });
  it("limits the lookup to the given WhatsApp number and uses it for the local cleanup", async () => {
    providerList = [ss({ id: "t1", name: "hello", channel_id: undefined })];
    await expect(svc.removeLive(ORG, "t1", CH)).resolves.toEqual({ removed: true });
    expect(provider.list).toHaveBeenCalledWith({ channel_id: CH });
    expect(repo.removeByName).toHaveBeenCalledWith(ORG, CH, "hello");
  });
  it("still finds the template across numbers when no channelId is given", async () => {
    providerList = [ss({ id: "t1", name: "hello" })];
    await svc.removeLive(ORG, "t1");
    expect(provider.list).toHaveBeenCalledWith({});
  });
});

function rule(over: Partial<AutoMessageRule> & { purpose: string }): AutoMessageRule {
  return {
    id: "r1", orgId: ORG, enabled: true, daysOffset: 3, sendAs: "shop", smsBody: null, templateName: "hello", templateChannelId: CH,
    templateLanguage: "en", updatedBy: null, createdAt: new Date(), updatedAt: new Date(), ...over,
  } as AutoMessageRule;
}

describe("templates chosen on an automatic message rule", () => {
  const sent = draft({ id: "d1", name: "hello_v2", state: "submitted", submittedTemplateId: "t2", details: ["first_name"], replacesTemplateName: "hello" });
  const both = () => [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2" })];

  it("shows the rule as a use of the template (Used by)", async () => {
    providerList = [ss({ id: "t1", name: "hello" })];
    vi.mocked(autoMessagesRepository.listRules).mockResolvedValue([rule({ purpose: "quote_follow_up" }), rule({ id: "r2", purpose: "birthday", templateName: "other" })]);
    const res = await svc.list(ORG, CH, "u1");
    expect(res.items[0].usedBy).toEqual(["quote_follow_up"]);
  });

  it("ignores rules of other messages and rules with no template", async () => {
    providerList = [ss({ id: "t1", name: "hello" })];
    vi.mocked(autoMessagesRepository.listRules).mockResolvedValue([rule({ purpose: "out_of_hours" }), rule({ id: "r2", purpose: "birthday", templateName: null })]);
    expect((await svc.list(ORG, CH, "u1")).items[0].usedBy).toEqual([]);
  });

  it("refuses to delete a template a rule names (TEMPLATE_IN_USE)", async () => {
    providerList = [ss({ id: "t1", name: "hello" })];
    vi.mocked(autoMessagesRepository.listRules).mockResolvedValue([rule({ purpose: "welcome_home" })]);
    await expect(svc.removeLive(ORG, "t1")).rejects.toMatchObject({ statusCode: 409, code: "TEMPLATE_IN_USE", details: { uses: ["welcome_home"] } });
    expect(provider.remove).not.toHaveBeenCalled();
  });

  it("repoints the rule when the new version is approved and its details fit that message", async () => {
    drafts = [sent];
    providerList = both();
    vi.mocked(autoMessagesRepository.listRules).mockResolvedValue([rule({ purpose: "birthday" })]);
    vi.mocked(repo.findActiveByName).mockResolvedValue(draft({ id: "old", name: "hello", state: "live" }));
    await svc.list(ORG, CH, "u1");
    expect(repointRuleTemplate).toHaveBeenCalledWith(ORG, "r1", { templateName: "hello_v2", templateLanguage: "en" }, "u1");
    expect(repo.markSuperseded).toHaveBeenCalledWith(ORG, ["old"]);
    expect(repo.setState).toHaveBeenCalledWith(ORG, "d1", { state: "live", submittedTemplateId: "t2" });
  });

  it("blocks the promotion when the new version carries a detail that message cannot fill", async () => {
    drafts = [{ ...sent, details: ["quote_link"] }];
    providerList = both();
    vi.mocked(autoMessagesRepository.listRules).mockResolvedValue([rule({ purpose: "birthday" })]);
    await svc.list(ORG, CH, "u1");
    expect(repo.setState).toHaveBeenCalledWith(ORG, "d1", { state: "promotion_blocked", submittedTemplateId: "t2" });
    expect(repointRuleTemplate).not.toHaveBeenCalled();
    expect(repo.markSuperseded).not.toHaveBeenCalled();
  });
});

describe("a blocked promotion", () => {
  const blocked = draft({ id: "d1", name: "hello_v2", state: "promotion_blocked", submittedTemplateId: "t2", details: ["quote_link"], replacesTemplateName: "hello" });

  it("says plainly which settings block the switch", async () => {
    drafts = [blocked];
    providerList = [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2" })];
    vi.mocked(autoMessagesRepository.listRules).mockResolvedValue([rule({ purpose: "birthday" })]);
    vi.mocked(settings.getQuote).mockResolvedValue({ templateName: "hello", templateLanguage: "en", channelId: CH, variables: { "1": { source: "client_first_name" } } });
    const res = await svc.list(ORG, CH, "u1", { reconcile: false });
    expect(res.items[0].pendingChange).toMatchObject({ state: "blocked", rejectionReason: "Approved, but it can't replace the current version in: Birthday wishes." });
  });

  it("can be abandoned (deleted); the old version stays live", async () => {
    vi.mocked(repo.findById).mockResolvedValue(blocked);
    await expect(svc.deleteDraft(ORG, "d1")).resolves.toEqual({ removed: true });
    expect(repo.deleteDraft).toHaveBeenCalledWith(ORG, "d1");
  });

  it("still cannot be edited in place", async () => {
    vi.mocked(repo.findById).mockResolvedValue(blocked);
    await expect(svc.updateDraft(ORG, "u1", "d1", { ...input, name: "x" })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("list without reconcile", () => {
  it("reads only: nothing is promoted, repointed or rewritten", async () => {
    drafts = [draft({ id: "d1", name: "fresh", state: "submitted", submittedTemplateId: "t9" })];
    providerList = [ss({ id: "t9", name: "fresh" })];
    const res = await svc.list(ORG, CH, "u1", { reconcile: false });
    expect(res.items).toHaveLength(1);
    expect(repo.setState).not.toHaveBeenCalled();
    expect(repointRuleTemplate).not.toHaveBeenCalled();
    expect(settings.saveQuote).not.toHaveBeenCalled();
  });
  it("reconciles by default", async () => {
    drafts = [draft({ id: "d1", name: "fresh", state: "submitted", submittedTemplateId: "t9" })];
    providerList = [ss({ id: "t9", name: "fresh" })];
    await svc.list(ORG, CH, "u1");
    expect(repo.setState).toHaveBeenCalled();
  });
});
