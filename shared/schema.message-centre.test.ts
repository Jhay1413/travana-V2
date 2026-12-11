import { describe, it, expect } from "vitest";
import { getTableColumns } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import {
  autoMessageRules, autoMessageSends, deferredCustomerMessages, messageQuickReplies, orgMessageSettings,
  quote, quoteLinkExpiry, whatsappTemplateDrafts,
} from "./schema";

const fkDelete = (t: Parameters<typeof getTableConfig>[0], col: string) =>
  getTableConfig(t).foreignKeys.find((f) => f.reference().columns[0].name === col)?.onDelete;
const indexNames = (t: Parameters<typeof getTableConfig>[0]) => getTableConfig(t).indexes.map((i) => i.config.name);

describe("message centre tables", () => {
  it("uses the expected table names", () => {
    expect(getTableConfig(whatsappTemplateDrafts).name).toBe("whatsapp_template_drafts");
    expect(getTableConfig(messageQuickReplies).name).toBe("message_quick_replies");
    expect(getTableConfig(orgMessageSettings).name).toBe("org_message_settings");
    expect(getTableConfig(autoMessageRules).name).toBe("auto_message_rules");
    expect(getTableConfig(deferredCustomerMessages).name).toBe("deferred_customer_messages");
    expect(getTableConfig(autoMessageSends).name).toBe("auto_message_sends");
  });

  it("cascades every table from the organization", () => {
    for (const t of [whatsappTemplateDrafts, messageQuickReplies, orgMessageSettings, autoMessageRules, deferredCustomerMessages, autoMessageSends]) {
      expect(getTableColumns(t).orgId.notNull).toBe(true);
      expect(fkDelete(t, "org_id")).toBe("cascade");
    }
  });

  it("drafts: defaults, partial unique name index and state check", () => {
    const cols = getTableColumns(whatsappTemplateDrafts);
    expect(cols.state.default).toBe("draft");
    expect(cols.details.notNull).toBe(true);
    expect(cols.rejectionReason.notNull).toBe(false);
    expect(indexNames(whatsappTemplateDrafts)).toContain("uq_whatsapp_template_drafts_name");
    const unique = getTableConfig(whatsappTemplateDrafts).indexes.find((i) => i.config.name === "uq_whatsapp_template_drafts_name");
    expect(unique?.config.unique).toBe(true);
    expect(unique?.config.where).toBeDefined();
    expect(getTableConfig(whatsappTemplateDrafts).checks.map((c) => c.name)).toContain("whatsapp_template_drafts_state_check");
  });

  it("quick replies: indexes and defaults", () => {
    expect(indexNames(messageQuickReplies)).toEqual(expect.arrayContaining(["idx_message_quick_replies_org", "idx_message_quick_replies_org_owner"]));
    const cols = getTableColumns(messageQuickReplies);
    expect(cols.useCount.default).toBe(0);
    expect(cols.visibility.default).toBe("team");
    expect(fkDelete(messageQuickReplies, "owner_user_id")).toBe("cascade");
  });

  it("org settings: one row per org, defaults and link-days check", () => {
    const cols = getTableColumns(orgMessageSettings);
    expect(cols.orgId.primary).toBe(true);
    expect(cols.quoteMessageBody.notNull).toBe(false);
    expect(cols.quoteSignOffAgent.default).toBe(false);
    expect(cols.quoteLinkDays.default).toBe(7);
    expect(cols.quietHoursEnabled.default).toBe(false);
    expect(getTableConfig(orgMessageSettings).checks.map((c) => c.name)).toContain("org_message_settings_link_days_check");
  });

  it("auto message rules: off by default with a unique (org, purpose, days)", () => {
    const cols = getTableColumns(autoMessageRules);
    expect(cols.enabled.default).toBe(false);
    expect(cols.daysOffset.notNull).toBe(false);
    expect(cols.smsBody.notNull).toBe(false);
    const unique = getTableConfig(autoMessageRules).uniqueConstraints.find((u) => u.name === "uq_auto_message_rules_purpose");
    // One rule per (agency, message type): days_offset is NOT part of the key (a NULL would make duplicates possible).
    expect(unique?.columns.map((c) => c.name)).toEqual(["org_id", "purpose"]);
  });

  it("deferred messages: status default held and due index", () => {
    expect(getTableColumns(deferredCustomerMessages).status.default).toBe("held");
    expect(indexNames(deferredCustomerMessages)).toContain("idx_deferred_customer_messages_due");
  });

  it("auto message sends: dedupe unique", () => {
    expect(getTableConfig(autoMessageSends).uniqueConstraints.map((u) => u.name)).toContain("uq_auto_message_sends_subject");
  });

  it("quote has no link end column (it lives in quote_link_expiry)", () => {
    expect(Object.keys(getTableColumns(quote))).not.toContain("quote_link_valid_until");
  });

  it("quote_link_expiry: one row per quote, cascades from quote and organization", () => {
    expect(getTableConfig(quoteLinkExpiry).name).toBe("quote_link_expiry");
    const cols = getTableColumns(quoteLinkExpiry);
    expect(cols.quoteId.primary).toBe(true);
    expect(cols.orgId.notNull).toBe(true);
    expect(cols.validUntil.notNull).toBe(true);
    expect(fkDelete(quoteLinkExpiry, "quote_id")).toBe("cascade");
    expect(fkDelete(quoteLinkExpiry, "org_id")).toBe("cascade");
  });
});
