import { DETAIL_LABELS, SAMPLE_VALUES } from "@shared/messages/details";
import { insertDetail, renumber, templateChecks, type TemplateIssue } from "@shared/messages/placeholders";
import type {
  MessageDetailKey,
  MessageTemplateItem,
  TemplateContent,
  TemplateDraftInput,
  WhatsappConnectionState,
} from "../types";

/** The chips offered in the templates editor (no balance details, decision 15; no days_to_go, nothing can fill it). */
export const TEMPLATE_DETAIL_KEYS: readonly MessageDetailKey[] = [
  "first_name",
  "destination",
  "departure_date",
  "quote_valid_until",
  "agent_name",
  "agency_name",
  "booking_reference",
];

/** The two money details, offered only on templates for the four staff-sent balance messages. */
export const BALANCE_DETAIL_KEYS: readonly MessageDetailKey[] = ["balance_amount", "balance_due_date"];

const BALANCE_USES: readonly string[] = ["balance_chase_1", "balance_chase_2", "balance_chase_final", "balance_new_date"];

/** A template is a balance one when a balance message already uses it, or it already holds a balance detail. */
export function isBalanceTemplate(item: Pick<MessageTemplateItem, "usedBy"> | null, details: readonly MessageDetailKey[]): boolean {
  return (item?.usedBy ?? []).some((u) => BALANCE_USES.includes(u)) || details.some((d) => BALANCE_DETAIL_KEYS.includes(d));
}

/** The chips to offer: the usual ones, plus the two balance ones for a balance template. */
export function detailKeysFor(forBalance: boolean): readonly MessageDetailKey[] {
  return forBalance ? [...TEMPLATE_DETAIL_KEYS, ...BALANCE_DETAIL_KEYS] : TEMPLATE_DETAIL_KEYS;
}

export type TemplateCategory = TemplateContent["category"];

/** What the editor form holds. Always numbered form: body has {{1}}, {{2}} and details[i] is {{i+1}}. */
export interface EditorState {
  name: string;
  category: TemplateCategory;
  header: string;
  body: string;
  footer: string;
  buttonText: string;
  details: MessageDetailKey[];
}

export const NEW_EDITOR: EditorState = {
  name: "",
  category: "UTILITY",
  header: "",
  body: "",
  footer: "",
  buttonText: "",
  details: [],
};

export function editorFromContent(content: TemplateContent): EditorState {
  return {
    name: content.name,
    category: content.category,
    header: content.header ?? "",
    body: content.body,
    footer: content.footer ?? "",
    buttonText: content.buttonText ?? "",
    details: content.details ?? [],
  };
}

/** The version the editor opens: the unsent edit when there is one, otherwise the template itself. */
export function sourceContent(item: MessageTemplateItem): TemplateContent {
  return item.pendingChange ?? item;
}

export function editorFromItem(item: MessageTemplateItem | null): EditorState {
  return item ? editorFromContent(sourceContent(item)) : NEW_EDITOR;
}

/** Stable text for "did the saved content change", used to reset the editor after a save or sync. */
export function contentFingerprint(item: MessageTemplateItem | null): string {
  return item ? JSON.stringify([item.key, item.pendingChange?.draftId ?? null, editorFromItem(item)]) : "new";
}

export type EditorMode =
  | { kind: "new" }
  /** An existing draft or rejected draft: save with PUT, send with submit. */
  | { kind: "draft"; draftId: string }
  /** A live (approved / paused / disabled / rejected) template: an edit becomes a new draft that replaces it. */
  | { kind: "live-edit"; replacesTemplateName: string; draftId: string | null }
  /** A live template whose mapping is unknown (details null): only the details can be set. */
  | { kind: "details-only"; templateId: string }
  /** With Meta right now: nothing can be changed until Meta replies. */
  | { kind: "readonly" };

export function editorMode(item: MessageTemplateItem | null): EditorMode {
  if (!item) return { kind: "new" };
  if (item.pendingChange) {
    // Waiting for Meta, or approved but unable to replace the live version: the server refuses edits in both.
    if (item.pendingChange.state === "waiting" || item.pendingChange.state === "blocked") return { kind: "readonly" };
    return { kind: "live-edit", replacesTemplateName: item.name, draftId: item.pendingChange.draftId };
  }
  if (item.liveTemplateId) {
    if (item.status === "pending") return { kind: "readonly" };
    if (item.details === null) return { kind: "details-only", templateId: item.liveTemplateId };
    return { kind: "live-edit", replacesTemplateName: item.name, draftId: null };
  }
  if (item.draftId) {
    return item.status === "pending" ? { kind: "readonly" } : { kind: "draft", draftId: item.draftId };
  }
  return { kind: "readonly" };
}

/** The name belongs to a template that already exists at Meta, so it cannot be changed. */
export function isNameLocked(mode: EditorMode): boolean {
  return mode.kind === "live-edit" || mode.kind === "details-only";
}

export function toDraftInput(editor: EditorState, channelId: string, mode: EditorMode): TemplateDraftInput {
  const input: TemplateDraftInput = {
    channelId,
    name: editor.name.trim(),
    category: editor.category,
    header: editor.header.trim() === "" ? null : editor.header,
    body: editor.body,
    footer: editor.footer.trim() === "" ? null : editor.footer,
    buttonText: editor.buttonText.trim() === "" ? null : editor.buttonText,
    details: editor.details,
  };
  if (mode.kind === "live-edit") input.replacesTemplateName = mode.replacesTemplateName;
  return input;
}

/** Typing in the message box: keep {{n}} in order and the details list in step. */
export function applyBodyEdit(editor: EditorState, body: string): EditorState {
  const next = renumber(body, editor.details);
  return { ...editor, body: next.body, details: next.details };
}

/** A chip pressed: insert the detail at the cursor. Returns the new state and where the cursor goes. */
export function applyDetailPick(editor: EditorState, cursor: number, key: MessageDetailKey): { editor: EditorState; cursor: number } {
  const next = insertDetail(editor.body, editor.details, cursor, key);
  return { editor: { ...editor, body: next.body, details: next.details }, cursor: next.cursor };
}

/** Sample text for the phone: {{n}} replaced by the example for its detail. */
export function previewBody(body: string, details: readonly (MessageDetailKey | null)[]): string {
  return body.replace(/\{\{(\d+)\}\}/g, (whole, n: string) => {
    const key = details[Number(n) - 1];
    return key ? SAMPLE_VALUES[key] : whole;
  });
}

/** How many different {{n}} the message holds. */
export function placeholderNumbers(body: string): number[] {
  const seen: number[] = [];
  for (const m of body.matchAll(/\{\{(\d+)\}\}/g)) {
    const n = Number(m[1]);
    if (!seen.includes(n)) seen.push(n);
  }
  return seen;
}

export interface MappingPill {
  token: string;
  field: string;
  set: boolean;
}

/** The "{{1}} = First name" pills. `assigned` has one slot per placeholder; null slots read "Not set". */
export function mappingPills(assigned: readonly (MessageDetailKey | null)[]): MappingPill[] {
  return assigned.map((key, i) => ({
    token: `{{${i + 1}}}`,
    field: key ? DETAIL_LABELS[key] : "Not set",
    set: key !== null,
  }));
}

/** Details-only mode: one slot per placeholder in the body, empty when the mapping is unknown. */
export function emptyAssignment(body: string): (MessageDetailKey | null)[] {
  return placeholderNumbers(body).map(() => null);
}

/** Chip pressed in details-only mode: fill the first empty slot. */
export function assignNext(assigned: readonly (MessageDetailKey | null)[], key: MessageDetailKey): (MessageDetailKey | null)[] {
  const at = assigned.findIndex((slot) => slot === null);
  if (at === -1) return [...assigned];
  return assigned.map((slot, i) => (i === at ? key : slot));
}

export function clearAssignment(assigned: readonly (MessageDetailKey | null)[], index: number): (MessageDetailKey | null)[] {
  return assigned.map((slot, i) => (i === index ? null : slot));
}

/** Null until every slot is filled, then the list to save. */
export function completeAssignment(assigned: readonly (MessageDetailKey | null)[]): MessageDetailKey[] | null {
  const out: MessageDetailKey[] = [];
  for (const slot of assigned) {
    if (slot === null) return null;
    out.push(slot);
  }
  return out;
}

export function languageLabel(code: string): string {
  const labels: Record<string, string> = { en_GB: "English (UK)", en_US: "English (US)", en: "English" };
  return labels[code] ?? code;
}

export interface ChecklistRow {
  id: string;
  label: string;
  ok: boolean;
  /** Why it fails, from the shared checks. */
  problem: string | null;
}

const NAME_IN_USE_LABEL = "Name isn’t used by another template";

/** Compares names ignoring case, as the server's unique rule does. */
export function nameInUse(name: string, items: readonly MessageTemplateItem[], editing: MessageTemplateItem | null): boolean {
  const wanted = name.trim().toLowerCase();
  if (wanted === "") return false;
  return items.some((item) => {
    if (editing && item.key === editing.key) return false;
    return item.name.toLowerCase() === wanted || item.pendingChange?.name.toLowerCase() === wanted;
  });
}

/** The live checklist under the preview: the design's five rows, plus "name not in use". */
export function buildChecklist(editor: EditorState, items: readonly MessageTemplateItem[], editing: MessageTemplateItem | null, nameLocked: boolean): ChecklistRow[] {
  const issues: TemplateIssue[] = templateChecks({
    name: editor.name,
    category: editor.category,
    header: editor.header,
    body: editor.body,
    footer: editor.footer,
    buttonText: editor.buttonText,
    details: editor.details,
  });
  const problemFor = (...rules: TemplateIssue["rule"][]): string | null => issues.find((i) => rules.includes(i.rule))?.message ?? null;
  const row = (id: string, label: string, ...rules: TemplateIssue["rule"][]): ChecklistRow => {
    const problem = problemFor(...rules);
    return { id, label, ok: problem === null, problem };
  };
  const rows: ChecklistRow[] = [
    row("name", "Name uses lower case, numbers and underscores", "name"),
    row("length", "Message is between 1 and 1,024 characters", "body_length"),
    row("order", "Details are numbered {{1}}, {{2}} and so on, in order", "placeholder_order", "details_count"),
    row("edges", "Message doesn’t start or end with a detail", "edge_detail", "touching_details"),
    row("opt-out", "Marketing messages tell clients how to opt out", "marketing_opt_out"),
  ];
  if (!nameLocked) {
    const used = nameInUse(editor.name, items, editing);
    rows.push({ id: "name-free", label: NAME_IN_USE_LABEL, ok: !used, problem: used ? `A template called ${editor.name.trim()} already exists.` : null });
  }
  return rows;
}

/** Plain reason the Send button is off, or null when it can be pressed. */
export function sendBlockReason(connection: WhatsappConnectionState | undefined, checklist: readonly ChecklistRow[]): string | null {
  if (connection !== "connected") return "Reconnect WhatsApp first (top of this tab).";
  if (checklist.some((row) => !row.ok)) return "Fix the points marked ! first. Meta will reject it otherwise.";
  return null;
}

export function sendButtonLabel(item: MessageTemplateItem | null, mode: EditorMode): string {
  if (mode.kind === "live-edit" && item?.status === "rejected" && !item.pendingChange) return "Send to Meta again";
  if (mode.kind === "live-edit") return "Send changes to Meta";
  if (item?.status === "rejected" || item?.pendingChange?.state === "rejected") return "Send to Meta again";
  return "Send to Meta for approval";
}

/** Reason Meta gave, or the box text on its own. Null when the box should not show. */
export function rejectionBox(item: MessageTemplateItem | null): { reason: string | null } | null {
  if (!item) return null;
  if (item.pendingChange?.state === "rejected") return { reason: item.pendingChange.rejectionReason };
  if (item.status === "rejected") return { reason: item.rejectionReason };
  return null;
}

export const BLOCKED_CHANGE_ADVICE = "The current version keeps sending. Change those messages to another template, or abandon this change.";

/** A change Meta approved that could not replace the current version: the sentence to show, or null when there is none. */
export function blockedChangeNote(item: MessageTemplateItem | null): { reason: string | null; advice: string; draftId: string } | null {
  const change = item?.pendingChange;
  if (!change || change.state !== "blocked") return null;
  return { reason: change.rejectionReason, advice: BLOCKED_CHANGE_ADVICE, draftId: change.draftId };
}

/** The draft to update when saving again: the unsent edit's draft, or the draft itself. */
export function draftIdOf(item: MessageTemplateItem): string | null {
  return item.pendingChange?.draftId ?? item.draftId;
}
