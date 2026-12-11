import { describe, it, expect } from "vitest";
import type { SsWhatsappTemplate } from "../whatsapp-templates/whatsapp-templates.types";
import { buildItems, nextVersionName, placeholderCount, splitVersion, statusFromProvider, usedByFor } from "./message-templates.lineage";
import type { WhatsappTemplateDraft } from "./message-templates.types";

const CH = "ch1";

function ss(over: Partial<SsWhatsappTemplate> & { id: string; name: string }): SsWhatsappTemplate {
  return { status: "APPROVED", language: "en", category: "UTILITY", body_text: "Hi {{1}}, your quote is ready", ...over };
}

function draft(over: Partial<WhatsappTemplateDraft> & { id: string; name: string }): WhatsappTemplateDraft {
  return {
    orgId: "o1", channelId: CH, baseName: over.name, version: 1, category: "UTILITY", language: "en",
    headerText: null, bodyText: "Hi {{1}}, hello", footerText: null, buttonText: null, details: ["first_name"],
    replacesTemplateName: null, state: "draft", submittedTemplateId: null, rejectionReason: null,
    createdBy: null, updatedBy: null, createdAt: new Date(), updatedAt: new Date(), ...over,
  };
}

const build = (provider: SsWhatsappTemplate[], drafts: WhatsappTemplateDraft[], superseded: string[] = []) =>
  buildItems({ channelId: CH, provider, drafts, supersededNames: superseded, usage: [] });

describe("version names", () => {
  it("splits a suffixed name and treats everything else as version 1", () => {
    expect(splitVersion("trip_hello_v3")).toEqual({ baseName: "trip_hello", version: 3 });
    expect(splitVersion("trip_hello")).toEqual({ baseName: "trip_hello", version: 1 });
    expect(splitVersion("trip_v1")).toEqual({ baseName: "trip_v1", version: 1 });
  });
  it("picks the next free suffix, counting hidden versions", () => {
    expect(nextVersionName("hello", ["hello"]).name).toBe("hello_v2");
    expect(nextVersionName("hello", ["hello", "hello_v2", "hello_v3"]).name).toBe("hello_v4");
    expect(nextVersionName("hello", ["hello"], [5]).name).toBe("hello_v6");
  });
  it("counts distinct placeholders", () => {
    expect(placeholderCount("{{1}} and {{2}} and {{1}}")).toBe(2);
    expect(placeholderCount("none")).toBe(0);
  });
});

describe("statusFromProvider", () => {
  it("maps every provider status, unknown ones to pending", () => {
    expect(statusFromProvider("APPROVED")).toBe("approved");
    expect(statusFromProvider("REJECTED")).toBe("rejected");
    expect(statusFromProvider("PAUSED")).toBe("paused");
    expect(statusFromProvider("DISABLED")).toBe("disabled");
    expect(statusFromProvider("IN_APPEAL")).toBe("pending");
    expect(statusFromProvider(undefined)).toBe("pending");
  });
});

describe("usedByFor", () => {
  it("matches by name and channel, ignoring case", () => {
    const usage = [
      { use: "quote_link" as const, templateName: "Quote_Ready", channelId: CH },
      { use: "general_update" as const, templateName: "quote_ready", channelId: "other" },
      { use: "portal_sign_in" as const, templateName: "quote_ready", channelId: null },
    ];
    expect(usedByFor("quote_ready", CH, usage)).toEqual(["quote_link", "portal_sign_in"]);
  });
});

describe("buildItems lineage", () => {
  it("shows a legacy template with details null", () => {
    const [item] = build([ss({ id: "t1", name: "old" })], []);
    expect(item).toMatchObject({ key: "live:t1", status: "approved", details: null, draftId: null, pendingChange: null });
  });

  it("an edit not yet sent sits beside its live template as not_sent", () => {
    const items = build([ss({ id: "t1", name: "hello" })], [draft({ id: "d1", name: "hello_v2", replacesTemplateName: "hello" })]);
    expect(items).toHaveLength(1);
    expect(items[0].status).toBe("approved");
    expect(items[0].pendingChange).toMatchObject({ draftId: "d1", state: "not_sent", name: "hello_v2" });
  });

  it("a sent edit waits; its provider copy is not listed on its own", () => {
    const items = build(
      [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2", status: "PENDING" })],
      [draft({ id: "d1", name: "hello_v2", replacesTemplateName: "hello", state: "submitted", submittedTemplateId: "t2" })],
    );
    expect(items).toHaveLength(1);
    expect(items[0].pendingChange?.state).toBe("waiting");
  });

  it("a rejected edit carries its reason, with a plain fallback", () => {
    const withReason = build(
      [ss({ id: "t1", name: "hello" })],
      [draft({ id: "d1", name: "hello_v2", replacesTemplateName: "hello", state: "rejected", rejectionReason: "Too salesy" })],
    );
    expect(withReason[0].pendingChange).toMatchObject({ state: "rejected", rejectionReason: "Too salesy" });
    const without = build([ss({ id: "t1", name: "hello" })], [draft({ id: "d1", name: "hello_v2", replacesTemplateName: "hello", state: "rejected" })]);
    expect(without[0].pendingChange?.rejectionReason).toBe("Meta rejected this template.");
  });

  it("a blocked promotion shows as blocked while the old one stays approved", () => {
    const items = build(
      [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2" })],
      [draft({ id: "d1", name: "hello_v2", replacesTemplateName: "hello", state: "promotion_blocked", submittedTemplateId: "t2" })],
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ status: "approved", pendingChange: { state: "blocked" } });
  });

  it("a promoted version is a normal live item with its details; the superseded name is hidden", () => {
    const items = build(
      [ss({ id: "t1", name: "hello" }), ss({ id: "t2", name: "hello_v2" })],
      [draft({ id: "d1", name: "hello_v2", replacesTemplateName: "hello", state: "live", submittedTemplateId: "t2" })],
      ["hello"],
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: "live:t2", details: ["first_name"], draftId: "d1", pendingChange: null });
  });

  it("a brand-new draft is its own item; a new sent template takes the provider status", () => {
    const items = build([ss({ id: "t9", name: "fresh", status: "PENDING" })], [
      draft({ id: "d1", name: "scratch" }),
      draft({ id: "d2", name: "fresh", state: "submitted", submittedTemplateId: "t9" }),
    ]);
    expect(items.map((i) => [i.key, i.status])).toEqual([["live:t9", "pending"], ["draft:d1", "draft"]]);
  });

  it("an edit whose live template has gone becomes a standalone draft", () => {
    const items = build([], [draft({ id: "d1", name: "hello_v2", replacesTemplateName: "hello" })]);
    expect(items).toHaveLength(1);
    expect(items[0].key).toBe("draft:d1");
  });

  it("a rejected template being edited shows the draft, not the rejected provider copy", () => {
    const items = build(
      [ss({ id: "t9", name: "fresh", status: "REJECTED" })],
      [draft({ id: "d2", name: "fresh", state: "draft", submittedTemplateId: "t9" })],
    );
    expect(items.map((i) => i.key)).toEqual(["draft:d2"]);
  });

  it("a rejected template written here keeps its details so it can be corrected and sent again", () => {
    const items = build(
      [ss({ id: "t9", name: "fresh", status: "REJECTED" })],
      [draft({ id: "d2", name: "fresh", state: "rejected", submittedTemplateId: "t9", rejectionReason: "Remove Bye" })],
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: "live:t9", status: "rejected", details: ["first_name"], draftId: "d2", rejectionReason: "Remove Bye" });
  });

  it("a template written here that is waiting at Meta shows its details", () => {
    const items = build(
      [ss({ id: "t9", name: "fresh", status: "PENDING" })],
      [draft({ id: "d2", name: "fresh", state: "submitted", submittedTemplateId: "t9" })],
    );
    expect(items[0]).toMatchObject({ key: "live:t9", status: "pending", details: ["first_name"] });
  });

  it("a template not written here still has details null", () => {
    const items = build([ss({ id: "t9", name: "other", status: "REJECTED" })], []);
    expect(items[0].details).toBeNull();
  });

  it("paused and disabled statuses pass through", () => {
    const items = build([ss({ id: "a", name: "a", status: "PAUSED" }), ss({ id: "b", name: "b", status: "DISABLED" })], []);
    expect(items.map((i) => i.status)).toEqual(["paused", "disabled"]);
  });
});
