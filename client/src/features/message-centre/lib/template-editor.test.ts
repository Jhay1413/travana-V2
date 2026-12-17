import { describe, expect, it } from "vitest";
import type { MessageTemplateItem } from "../types";
import {
  detailKeysFor,
  isBalanceTemplate,
  blockedChangeNote,
  BLOCKED_CHANGE_ADVICE,
  applyBodyEdit,
  applyDetailPick,
  assignNext,
  buildChecklist,
  clearAssignment,
  completeAssignment,
  contentFingerprint,
  draftIdOf,
  editorFromItem,
  editorMode,
  emptyAssignment,
  isNameLocked,
  languageLabel,
  mappingPills,
  nameInUse,
  NEW_EDITOR,
  previewBody,
  rejectionBox,
  sendBlockReason,
  sendButtonLabel,
  TEMPLATE_DETAIL_KEYS,
  toDraftInput,
} from "./template-editor";

function item(over: Partial<MessageTemplateItem> = {}): MessageTemplateItem {
  return {
    key: "live:1",
    name: "quote_ready",
    category: "UTILITY",
    language: "en_GB",
    header: null,
    body: "Hi {{1}}, your quote for {{2}} is ready.",
    footer: null,
    buttonText: null,
    details: ["first_name", "destination"],
    status: "approved",
    liveTemplateId: "1",
    draftId: null,
    rejectionReason: null,
    usedBy: [],
    pendingChange: null,
    ...over,
  };
}

const change = { ...item(), draftId: "d1", state: "not_sent" as const, rejectionReason: null, name: "quote_ready" };

describe("detail chips offered", () => {
  it("has the seven allowed details, no balance keys and no days_to_go", () => {
    expect(TEMPLATE_DETAIL_KEYS).toEqual([
      "first_name", "destination", "departure_date", "quote_valid_until", "agent_name", "agency_name", "booking_reference",
    ]);
    expect(TEMPLATE_DETAIL_KEYS).not.toContain("days_to_go");
  });
});

describe("balance details", () => {
  it("offers the two money chips only for a balance template", () => {
    expect(detailKeysFor(false)).toEqual(TEMPLATE_DETAIL_KEYS);
    expect(detailKeysFor(true)).toEqual([...TEMPLATE_DETAIL_KEYS, "balance_amount", "balance_due_date"]);
  });

  it("spots a balance template by its use or by a detail it already holds", () => {
    expect(isBalanceTemplate({ usedBy: ["balance_chase_2" as never] }, [])).toBe(true);
    expect(isBalanceTemplate({ usedBy: [] }, ["first_name", "balance_amount"])).toBe(true);
    expect(isBalanceTemplate({ usedBy: ["quote_link"] }, ["first_name"])).toBe(false);
    expect(isBalanceTemplate(null, [])).toBe(false);
  });
});

describe("editorMode", () => {
  it("is new without an item", () => expect(editorMode(null)).toEqual({ kind: "new" }));
  it("makes a live approved template a replacing edit", () => {
    expect(editorMode(item())).toEqual({ kind: "live-edit", replacesTemplateName: "quote_ready", draftId: null });
  });
  it("reuses the unsent draft of a live template", () => {
    expect(editorMode(item({ pendingChange: change }))).toEqual({ kind: "live-edit", replacesTemplateName: "quote_ready", draftId: "d1" });
  });
  it("locks everything while an edit waits for Meta", () => {
    expect(editorMode(item({ pendingChange: { ...change, state: "waiting" } })).kind).toBe("readonly");
    expect(editorMode(item({ status: "pending" })).kind).toBe("readonly");
  });
  it("is read-only for an approved change that could not replace the live version", () => {
    expect(editorMode(item({ pendingChange: { ...change, state: "blocked" } })).kind).toBe("readonly");
  });
  it("offers details only for a template made elsewhere", () => {
    expect(editorMode(item({ details: null }))).toEqual({ kind: "details-only", templateId: "1" });
  });
  it("edits a plain draft by its id", () => {
    expect(editorMode(item({ key: "draft:9", liveTemplateId: null, draftId: "9", status: "draft" }))).toEqual({ kind: "draft", draftId: "9" });
  });
  it("locks the name for live edits and details-only, not drafts", () => {
    expect(isNameLocked(editorMode(item()))).toBe(true);
    expect(isNameLocked(editorMode(item({ details: null })))).toBe(true);
    expect(isNameLocked({ kind: "new" })).toBe(false);
    expect(isNameLocked({ kind: "draft", draftId: "1" })).toBe(false);
  });
});

describe("editorFromItem", () => {
  it("opens the unsent edit when there is one", () => {
    const e = editorFromItem(item({ pendingChange: { ...change, body: "Changed {{1}}", details: ["first_name"] } }));
    expect(e.body).toBe("Changed {{1}}");
    expect(e.details).toEqual(["first_name"]);
  });
  it("turns nulls into empty text", () => {
    expect(editorFromItem(item()).header).toBe("");
    expect(editorFromItem(null)).toEqual(NEW_EDITOR);
  });
  it("fingerprint changes with content and draft id but not with status", () => {
    const a = contentFingerprint(item());
    expect(contentFingerprint(item({ status: "paused" }))).toBe(a);
    expect(contentFingerprint(item({ body: "x" }))).not.toBe(a);
    expect(contentFingerprint(item({ pendingChange: change }))).not.toBe(a);
  });
  it("finds the draft to update", () => {
    expect(draftIdOf(item())).toBeNull();
    expect(draftIdOf(item({ pendingChange: change }))).toBe("d1");
  });
});

describe("detail insertion and renumbering", () => {
  it("inserts at the cursor and renumbers by order of appearance", () => {
    const base = applyBodyEdit(NEW_EDITOR, "Hi , see you.");
    const first = applyDetailPick(base, 3, "first_name");
    expect(first.editor.body).toBe("Hi {{1}}, see you.");
    const second = applyDetailPick(first.editor, 3, "destination");
    expect(second.editor.body).toBe("Hi {{1}}{{2}}, see you.");
    expect(second.editor.details).toEqual(["destination", "first_name"]);
    expect(second.editor.body.slice(0, second.cursor)).toBe("Hi {{1}}");
  });
  it("drops a detail when its placeholder is deleted", () => {
    const e = { ...NEW_EDITOR, body: "A {{1}} B {{2}} C", details: ["first_name" as const, "destination" as const] };
    const next = applyBodyEdit(e, "A {{1}} B  C");
    expect(next.details).toEqual(["first_name"]);
    const middle = applyBodyEdit(e, "A  B {{2}} C");
    expect(middle.body).toBe("A  B {{1}} C");
    expect(middle.details).toEqual(["destination"]);
  });
});

describe("previewBody", () => {
  it("fills sample values and leaves unknown numbers", () => {
    expect(previewBody("Hi {{1}} to {{2}} {{3}}", ["first_name", "destination"])).toBe("Hi Sarah to Tenerife {{3}}");
    expect(previewBody("Hi {{1}}", [null])).toBe("Hi {{1}}");
  });
});

describe("mapping for a template with no known details", () => {
  it("reads Not set, assigns in order, clears and completes", () => {
    const slots = emptyAssignment("Hi {{1}} on {{2}} and {{1}}");
    expect(slots).toEqual([null, null]);
    expect(mappingPills(slots).map((p) => `${p.token} = ${p.field}`)).toEqual(["{{1}} = Not set", "{{2}} = Not set"]);
    const one = assignNext(slots, "first_name");
    const two = assignNext(one, "departure_date");
    expect(completeAssignment(one)).toBeNull();
    expect(completeAssignment(two)).toEqual(["first_name", "departure_date"]);
    expect(assignNext(two, "destination")).toEqual(two);
    expect(clearAssignment(two, 0)).toEqual([null, "departure_date"]);
    expect(mappingPills(two)[0]).toEqual({ token: "{{1}}", field: "First name", set: true });
  });
});

describe("checklist", () => {
  const ok = { ...NEW_EDITOR, name: "balance_reminder", body: "Hello {{1}}, your balance is due soon. Thanks", details: ["first_name" as const] };
  it("passes a good template", () => {
    const rows = buildChecklist(ok, [], null, false);
    expect(rows.every((r) => r.ok)).toBe(true);
    expect(sendBlockReason("connected", rows)).toBeNull();
  });
  it("fails a bad name, edge detail and missing opt-out", () => {
    const rows = buildChecklist({ ...ok, name: "Bad Name", body: "{{1}} hi", category: "MARKETING" }, [], null, false);
    const failing = rows.filter((r) => !r.ok).map((r) => r.id);
    expect(failing).toEqual(["name", "edges", "opt-out"]);
    expect(rows.find((r) => r.id === "edges")?.problem).toMatch(/start or end/);
  });
  it("flags a name already used, ignoring the template being edited, and skips the row when locked", () => {
    const other = item({ key: "live:2", name: "balance_reminder" });
    expect(buildChecklist(ok, [other], null, false).find((r) => r.id === "name-free")?.ok).toBe(false);
    expect(buildChecklist(ok, [other], other, false).find((r) => r.id === "name-free")?.ok).toBe(true);
    expect(buildChecklist(ok, [other], null, true).some((r) => r.id === "name-free")).toBe(false);
  });
  it("matches names ignoring case and also against unsent versions", () => {
    expect(nameInUse("QUOTE_READY", [item()], null)).toBe(true);
    expect(nameInUse("quote_ready_v2", [item({ pendingChange: { ...change, name: "quote_ready_v2" } })], null)).toBe(true);
    expect(nameInUse("", [item()], null)).toBe(false);
  });
  it("blocks sending while not connected, with a plain reason", () => {
    expect(sendBlockReason("needs_reconnect", [])).toMatch(/Reconnect WhatsApp/);
    expect(sendBlockReason(undefined, [])).toMatch(/Reconnect WhatsApp/);
  });
  it("blocks sending while a check fails", () => {
    expect(sendBlockReason("connected", [{ id: "x", label: "x", ok: false, problem: "p" }])).toMatch(/Fix the points/);
  });
});

describe("labels and boxes", () => {
  it("names the send button for each case", () => {
    expect(sendButtonLabel(null, { kind: "new" })).toBe("Send to Meta for approval");
    expect(sendButtonLabel(item(), editorMode(item()))).toBe("Send changes to Meta");
    const rejected = item({ key: "draft:1", liveTemplateId: null, draftId: "1", status: "rejected" });
    expect(sendButtonLabel(rejected, editorMode(rejected))).toBe("Send to Meta again");
  });
  it("shows the rejection box with or without a reason", () => {
    expect(rejectionBox(item())).toBeNull();
    expect(rejectionBox(item({ status: "rejected", rejectionReason: "Body too promotional" }))).toEqual({ reason: "Body too promotional" });
    expect(rejectionBox(item({ pendingChange: { ...change, state: "rejected", rejectionReason: null } }))).toEqual({ reason: null });
  });
  it("shows the blocked note only for a blocked change, with the server sentence and the advice", () => {
    expect(blockedChangeNote(null)).toBeNull();
    expect(blockedChangeNote(item())).toBeNull();
    expect(blockedChangeNote(item({ pendingChange: change }))).toBeNull();
    const sentence = "Approved, but it can't replace the current version in: Birthday wishes.";
    expect(blockedChangeNote(item({ pendingChange: { ...change, state: "blocked", rejectionReason: sentence } }))).toEqual({
      reason: sentence,
      advice: BLOCKED_CHANGE_ADVICE,
      draftId: "d1",
    });
  });
  it("shows the language in words", () => {
    expect(languageLabel("en_GB")).toBe("English (UK)");
    expect(languageLabel("fr_FR")).toBe("fr_FR");
  });
});

describe("toDraftInput", () => {
  const e = { ...NEW_EDITOR, name: " t_one ", body: "Hi {{1}}", details: ["first_name" as const], footer: " ", buttonText: "Pay" };
  it("trims, nulls empty optionals and omits replacesTemplateName for new drafts", () => {
    const input = toDraftInput(e, "ch1", { kind: "new" });
    expect(input).toEqual({
      channelId: "ch1", name: "t_one", category: "UTILITY", header: null, body: "Hi {{1}}", footer: null, buttonText: "Pay", details: ["first_name"],
    });
  });
  it("names the template being replaced for a live edit", () => {
    expect(toDraftInput(e, "ch1", { kind: "live-edit", replacesTemplateName: "quote_ready", draftId: null }).replacesTemplateName).toBe("quote_ready");
  });
});
