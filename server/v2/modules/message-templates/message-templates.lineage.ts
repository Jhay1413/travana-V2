import { isMessageDetailKey } from "@shared/messages/details";
import type {
  MessageDetailKey,
  MessageTemplateItem,
  TemplateContent,
  TemplateStatus,
  TemplateUse,
} from "@shared/messages/message-centre.contract";
import type { WhatsappTemplateVariableSource } from "@shared/schema";
import type { SsWhatsappTemplate } from "../whatsapp-templates/whatsapp-templates.types";
import { DEFAULT_TEMPLATE_LANGUAGE, type WhatsappTemplateDraft } from "./message-templates.types";

// Pure helpers: version names, lineage (which edit belongs to which live template) and the list the page shows.

const VERSION_SUFFIX = /^(.*)_v(\d+)$/;

/** `trip_hello_v3` -> base `trip_hello`, version 3. Anything else is version 1 of itself. */
export function splitVersion(name: string): { baseName: string; version: number } {
  const m = VERSION_SUFFIX.exec(name);
  if (m && Number(m[2]) >= 2) return { baseName: m[1], version: Number(m[2]) };
  return { baseName: name, version: 1 };
}

/** The next free `_vN` name for a base: one more than the highest version seen among these names. */
export function nextVersionName(baseName: string, takenNames: Iterable<string>, knownVersions: Iterable<number> = []): { name: string; version: number } {
  const taken = new Set<string>();
  let highest = 1;
  for (const n of takenNames) {
    taken.add(n.toLowerCase());
    const parts = splitVersion(n.toLowerCase());
    if (parts.baseName === baseName.toLowerCase()) highest = Math.max(highest, parts.version);
  }
  for (const v of knownVersions) highest = Math.max(highest, v);
  let version = highest + 1;
  while (taken.has(`${baseName}_v${version}`.toLowerCase())) version += 1;
  return { name: `${baseName}_v${version}`, version };
}

/** How many different {{n}} a body holds. */
export function placeholderCount(body: string): number {
  return new Set(Array.from(body.matchAll(/\{\{(\d+)\}\}/g)).map((m) => m[1])).size;
}

/** The stored detail for each {{n}} becomes the variable source the sender already understands. null = cannot be filled yet. */
export const SOURCE_FOR_DETAIL: Record<MessageDetailKey, WhatsappTemplateVariableSource | null> = {
  first_name: "client_first_name",
  destination: "destination",
  departure_date: "departure_date",
  quote_valid_until: "quote_valid_until",
  days_to_go: "days_to_go",
  agent_name: "agent_name",
  agency_name: "agency_name",
  shop_phone: null,
  quote_link: "quote_link",
  portal_link: "portal_link",
  sign_in_link: "sign_in_link",
  booking_reference: "booking_reference",
  balance_amount: "balance_amount",
  balance_due_date: "balance_due_date",
};

export function statusFromProvider(status: string | undefined): TemplateStatus {
  switch ((status ?? "").toUpperCase()) {
    case "APPROVED":
      return "approved";
    case "REJECTED":
      return "rejected";
    case "PAUSED":
      return "paused";
    case "DISABLED":
      return "disabled";
    default:
      return "pending";
  }
}

/** The reason SendSeven gives for a rejection, if any. */
export function providerReason(template: SsWhatsappTemplate): string | null {
  for (const key of ["rejected_reason", "rejection_reason", "reason"]) {
    const v = template[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

export const REJECTED_FALLBACK = "Meta rejected this template.";

function detailsFrom(raw: readonly string[]): MessageDetailKey[] {
  return raw.filter(isMessageDetailKey);
}

function categoryOf(value: string | undefined): TemplateContent["category"] {
  return value === "MARKETING" ? "MARKETING" : "UTILITY";
}

export function contentFromProvider(t: SsWhatsappTemplate, details: MessageDetailKey[] | null): TemplateContent {
  const button = (t.buttons ?? []).find((b) => b.type === "URL") ?? (t.buttons ?? [])[0];
  return {
    name: t.name,
    category: categoryOf(t.category),
    language: t.language ?? DEFAULT_TEMPLATE_LANGUAGE,
    header: t.header_text ?? null,
    body: t.body_text ?? "",
    footer: t.footer_text ?? null,
    buttonText: button?.text ?? null,
    details,
  };
}

export function contentFromDraft(d: WhatsappTemplateDraft): TemplateContent {
  return {
    name: d.name,
    category: categoryOf(d.category),
    language: d.language,
    header: d.headerText,
    body: d.bodyText,
    footer: d.footerText,
    buttonText: d.buttonText,
    details: detailsFrom(d.details),
  };
}

const OPEN_STATES: readonly string[] = ["draft", "submitted", "rejected", "promotion_blocked"];
const SENT_STATES: readonly string[] = ["submitted", "rejected", "promotion_blocked", "live"];

const PENDING_STATE = {
  draft: "not_sent",
  submitted: "waiting",
  rejected: "rejected",
  promotion_blocked: "blocked",
} as const;

export interface TemplateUsage {
  use: TemplateUse;
  templateName: string | null;
  channelId: string | null;
}

export function usedByFor(name: string, channelId: string, usage: readonly TemplateUsage[]): TemplateUse[] {
  const lower = name.toLowerCase();
  return usage
    .filter((u) => u.templateName?.toLowerCase() === lower && (!u.channelId || u.channelId === channelId))
    .map((u) => u.use);
}

/** The draft (if any) that this provider template is the submitted copy of. */
function claimingDraft(t: SsWhatsappTemplate, drafts: readonly WhatsappTemplateDraft[]): WhatsappTemplateDraft | undefined {
  const byId = drafts.find((d) => d.submittedTemplateId !== null && d.submittedTemplateId === t.id);
  if (byId) return byId;
  const lower = t.name.toLowerCase();
  return drafts.find((d) => SENT_STATES.includes(d.state) && d.name.toLowerCase() === lower);
}

/**
 * The list the page shows for one WhatsApp number: the provider's templates merged with the versions authored here.
 * An edit of a live template becomes that template's `pendingChange`; hidden (superseded) names are left out.
 */
export function buildItems(args: {
  channelId: string;
  provider: readonly SsWhatsappTemplate[];
  drafts: readonly WhatsappTemplateDraft[];
  supersededNames: readonly string[];
  usage: readonly TemplateUsage[];
}): MessageTemplateItem[] {
  const { channelId, provider, drafts, usage } = args;
  const hidden = new Set(args.supersededNames.map((n) => n.toLowerCase()));
  const visible = provider.filter((t) => !hidden.has(t.name.toLowerCase()));
  const providerNames = new Set(visible.map((t) => t.name.toLowerCase()));
  const open = drafts.filter((d) => d.replacesTemplateName && OPEN_STATES.includes(d.state));
  const editOf = (name: string): WhatsappTemplateDraft | undefined =>
    open.find((d) => d.replacesTemplateName?.toLowerCase() === name.toLowerCase());
  const isEdit = (d: WhatsappTemplateDraft): boolean =>
    Boolean(d.replacesTemplateName) && OPEN_STATES.includes(d.state) && providerNames.has((d.replacesTemplateName ?? "").toLowerCase());

  const items: MessageTemplateItem[] = [];
  const shownDrafts = new Set<string>();

  for (const t of visible) {
    const claim = claimingDraft(t, drafts);
    if (claim && OPEN_STATES.includes(claim.state) && isEdit(claim)) continue; // shown beside its live template
    if (claim && claim.state === "draft") continue; // an edit of a rejected one is in progress: the draft shows instead
    if (claim) shownDrafts.add(claim.id);

    const status = statusFromProvider(t.status);
    // Written here, so Travana knows what fills each number: live, waiting at Meta, rejected, or blocked after approval.
    const live = claim && SENT_STATES.includes(claim.state) ? claim : null;
    const edit = editOf(t.name);
    if (edit) shownDrafts.add(edit.id);
    items.push({
      ...contentFromProvider(t, live ? detailsFrom(live.details) : null),
      key: `live:${t.id}`,
      status,
      liveTemplateId: t.id,
      draftId: claim?.id ?? null,
      rejectionReason: status === "rejected" ? (claim?.rejectionReason ?? providerReason(t) ?? REJECTED_FALLBACK) : null,
      usedBy: usedByFor(t.name, channelId, usage),
      pendingChange: edit
        ? {
            ...contentFromDraft(edit),
            draftId: edit.id,
            state: PENDING_STATE[edit.state as keyof typeof PENDING_STATE],
            rejectionReason: edit.state === "rejected" ? (edit.rejectionReason ?? REJECTED_FALLBACK) : null,
          }
        : null,
    });
  }

  for (const d of drafts) {
    if (shownDrafts.has(d.id) || d.state === "superseded" || d.state === "live") continue;
    if (isEdit(d)) continue;
    const status: TemplateStatus = d.state === "submitted" ? "pending" : d.state === "rejected" ? "rejected" : "draft";
    items.push({
      ...contentFromDraft(d),
      key: `draft:${d.id}`,
      status,
      liveTemplateId: null,
      draftId: d.id,
      rejectionReason: d.state === "rejected" ? (d.rejectionReason ?? REJECTED_FALLBACK) : null,
      usedBy: [],
      pendingChange: null,
    });
  }
  return items;
}
