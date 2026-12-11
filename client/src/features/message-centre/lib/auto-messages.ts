import { isGsmSafe } from "@shared/messages/details";
import type { AutoMessageItem, AutoMessageKey, AutoMessageUpdate, AutoStateReason, AutoTiming, TemplateStatus, UpcomingSends } from "../types";

/** The tab's plain-English wording and small rules. No React in here so it can be unit tested. */

export const SMS_BODY_MAX = 480;
export const SMS_BODY_MIN = 1;

export const REASON_TEXT: Record<Exclude<AutoStateReason, null>, string> = {
  pick_template: "Pick an approved template",
  template_not_approved: "Template is not approved yet",
  template_missing: "The chosen template can't be found. Pick another",
  mapping_mismatch: "The template's details don't match. Set them in WhatsApp templates",
  needs_reconnect: "WhatsApp needs reconnecting",
  not_connected: "WhatsApp is not connected",
  scheduler_off: "Reminders are switched off on the server",
  sms_not_configured: "Text messaging is not set up",
  org_suspended: "This account is suspended",
  no_opening_hours: "Add the shop's opening hours first",
};

export function reasonText(reason: AutoStateReason): string {
  return reason ? REASON_TEXT[reason] : "";
}

export const SCHEDULER_OFF_LINE = "Reminders are switched off on the server, so timed messages are paused.";
export const APPROVED_ONLY_NOTE = "Only templates Meta has approved can send on their own.";
export const AGENCY_WIDE_NOTE = "Applies to every automatic message";
export const NOTHING_DUE = "Nothing due in the next 7 days";
export const SENDS_WHEN_IT_HAPPENS = "Sends when it happens";
export const NOT_AVAILABLE_YET = "Not available yet";

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

export function timingText(timing: AutoTiming): string {
  switch (timing.kind) {
    case "event":
      return timing.text;
    case "days_before":
      return `${plural(timing.days, "day")} before departure`;
    case "days_after":
      return timing.anchor === "quote_sent"
        ? `${plural(timing.days, "day")} after the quote is sent`
        : `${plural(timing.days, "day")} after they return home`;
    case "on_date":
      return "On the client's birthday";
  }
}

export function hasDays(timing: AutoTiming): timing is Extract<AutoTiming, { days: number }> {
  return timing.kind === "days_before" || timing.kind === "days_after";
}

export function daysLabel(timing: AutoTiming): string {
  if (timing.kind === "days_before") return "Days before departure";
  if (timing.kind === "days_after") return timing.anchor === "quote_sent" ? "Days after the quote is sent" : "Days after they return";
  return "Days";
}

/** What the server accepts, per message (the server checks again and says so in plain words). */
export function daysRange(key: AutoMessageKey): { min: number; max: number } {
  if (key === "quote_follow_up") return { min: 1, max: 30 };
  if (key === "welcome_home") return { min: 0, max: 14 };
  return { min: 0, max: 365 };
}

/** The days text typed in the box, as a whole number in range, or the problem. */
export function daysProblem(key: AutoMessageKey, text: string): string | null {
  const { min, max } = daysRange(key);
  const wrong = `Enter a number of days from ${min} to ${max}`;
  if (!/^\d+$/.test(text.trim())) return wrong;
  const n = Number(text.trim());
  return n < min || n > max ? wrong : null;
}

export const channelLabel = (channel: "whatsapp" | "sms"): string => (channel === "whatsapp" ? "WhatsApp" : "Text message");

export type NoteTone = "green" | "grey" | "amber" | "red";

export interface StateNote {
  text: string;
  tone: NoteTone;
}

/**
 * "On" green ("On request" for an always-on message, which only goes out when someone asks for it), "Off" grey,
 * "Paused: <reason>" amber, the plain reason in red when blocked.
 */
export function stateNote(item: AutoMessageItem): StateNote {
  if (item.state === "sending") return { text: item.alwaysOn ? "On request" : "On", tone: "green" };
  if (item.state === "paused") return { text: `Paused: ${lowerFirst(reasonText(item.stateReason))}`, tone: "amber" };
  if (item.state === "blocked") return { text: reasonText(item.stateReason), tone: "red" };
  return { text: "Off", tone: "grey" };
}

function lowerFirst(text: string): string {
  if (!text || text.startsWith("WhatsApp") || text.charAt(1) !== text.charAt(1).toLowerCase()) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export const NOTE_COLOR: Record<NoteTone, string> = { green: "#047857", grey: "#4B5563", amber: "#B45309", red: "#B91C1C" };

type Channel = "whatsapp" | "sms";

/**
 * Why an OFF message can't be switched on. The server says so in `stateReason` (the reason the switch-on check would
 * give). Only when it sends none is the reason guessed from what the item shows: no template chosen, template not
 * approved, no text written. Null when nothing explains it.
 */
export function heldReason(item: AutoMessageItem, channel: Channel): string | null {
  if (item.on || item.canSwitchOn || item.alwaysOn) return null;
  if (item.stateReason) return reasonText(item.stateReason);
  // Fallback inference (the server gave no reason).
  if (item.key === "out_of_hours" || channel === "sms") return (item.smsBody ?? "").trim() ? null : "Write the message first";
  if (!item.template) return REASON_TEXT.pick_template;
  if (item.template.status !== "approved") return REASON_TEXT.template_not_approved;
  return null;
}

/** Cannot be switched on and neither the server's reason nor the local fallback explains it: not built yet. */
export function isUnavailable(item: AutoMessageItem, channel: Channel): boolean {
  if (item.alwaysOn || item.on || item.canSwitchOn || item.stateReason) return false;
  return heldReason(item, channel) === null;
}

/**
 * Messages whose "Send as" choice changes what goes out. The server reads it only for the quote follow-up and
 * welcome home (it fills the agent-name detail with the deal's owner); the other seven ignore it.
 */
export const SEND_AS_KEYS: readonly AutoMessageKey[] = ["quote_follow_up", "welcome_home"];

/**
 * Messages the server can send a test of: the four built-in ones that use a purpose. The sign-in link, the three
 * scheduled messages and the out-of-hours reply register no test, so the server would answer "not available".
 */
export const TEST_SEND_KEYS: readonly AutoMessageKey[] = ["booking_confirmation", "portal_ready", "balance_reminder", "departure_reminder"];

export const showsSendAs = (key: AutoMessageKey): boolean => SEND_AS_KEYS.includes(key);
export const hasTestSend = (key: AutoMessageKey): boolean => TEST_SEND_KEYS.includes(key);

export type SwitchView =
  | { kind: "locked" }
  | { kind: "unavailable"; text: string }
  | { kind: "switch"; checked: boolean; disabled: boolean; reason: string };

/** An item that is on can always be switched off; an off one is held back with the reason when it can't go on. */
export function switchView(item: AutoMessageItem, channel: Channel): SwitchView {
  if (item.alwaysOn) return { kind: "locked" };
  if (isUnavailable(item, channel)) return { kind: "unavailable", text: NOT_AVAILABLE_YET };
  const disabled = !item.on && !item.canSwitchOn;
  return { kind: "switch", checked: item.on, disabled, reason: disabled ? heldReason(item, channel) ?? "" : "" };
}

export function switchLabel(item: AutoMessageItem): string {
  return `Turn ${item.name} ${item.on ? "off" : "on"}`;
}

/** Why a switch-on was refused: the server's own words on a 409, else null. */
export function refusalText(status: number | undefined, message: string | undefined): string | null {
  return status === 409 && message ? message : null;
}

export function thisMonthText(sent: number): string {
  return sent > 0 ? `${sent} sent` : "—";
}

export function templateStatusSuffix(status: TemplateStatus): string {
  switch (status) {
    case "approved":
      return "";
    case "pending":
      return "waiting for Meta";
    default:
      return status;
  }
}

// ── editing ──

export interface TemplateChoice {
  name: string;
  channelId: string;
  language: string;
}

export interface AutoDraft {
  days: string;
  template: TemplateChoice | null;
  smsBody: string;
  sendAs: "shop" | "agent";
}

export function draftFromItem(item: AutoMessageItem): AutoDraft {
  return {
    days: hasDays(item.timing) ? String(item.timing.days) : "",
    template: item.template ? { name: item.template.name, channelId: item.template.channelId, language: item.template.language } : null,
    smsBody: item.smsBody ?? "",
    sendAs: item.sendAs,
  };
}

/** Which of the editor's fields apply to this message. */
export interface EditorFields {
  days: boolean;
  chips: boolean;
  textarea: boolean;
}

export function editorFields(item: AutoMessageItem, channel: "whatsapp" | "sms"): EditorFields {
  const signIn = item.key === "portal_sign_in";
  const textOnly = item.key === "out_of_hours";
  return {
    days: hasDays(item.timing),
    chips: !textOnly && channel === "whatsapp",
    textarea: !signIn && (textOnly || channel === "sms"),
  };
}

export function smsBodyProblem(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length < SMS_BODY_MIN) return "Write the message first";
  if (trimmed.length > SMS_BODY_MAX) return `A message can be up to ${SMS_BODY_MAX} characters`;
  if (!isGsmSafe(trimmed)) return "Use plain characters only (no emoji or curly quotes) so it sends as a normal text";
  return null;
}

export interface DraftProblems {
  days: string | null;
  message: string | null;
}

export function draftProblems(item: AutoMessageItem, draft: AutoDraft, fields: EditorFields): DraftProblems {
  return {
    days: fields.days ? daysProblem(item.key, draft.days) : null,
    message: fields.textarea ? smsBodyProblem(draft.smsBody) : null,
  };
}

export const hasProblems = (p: DraftProblems): boolean => p.days !== null || p.message !== null;

const sameTemplate = (a: TemplateChoice | null, b: TemplateChoice | null): boolean =>
  a === b || (!!a && !!b && a.name === b.name && a.channelId === b.channelId && a.language === b.language);

/** Only what changed, in the body the server expects. Null when nothing changed. */
export function toUpdate(item: AutoMessageItem, draft: AutoDraft, fields: EditorFields): AutoMessageUpdate | null {
  const saved = draftFromItem(item);
  const update: AutoMessageUpdate = {};
  if (fields.days && draft.days.trim() !== saved.days) update.days = Number(draft.days.trim());
  if (fields.chips && draft.template && !sameTemplate(draft.template, saved.template)) update.template = draft.template;
  if (fields.textarea && draft.smsBody.trim() !== saved.smsBody.trim()) update.smsBody = draft.smsBody.trim();
  if (draft.sendAs !== saved.sendAs) update.sendAs = draft.sendAs;
  return Object.keys(update).length > 0 ? update : null;
}

/** The test sends what is saved, so it waits for a save or a fix. */
export function testBlockedReason(dirty: boolean, problems: DraftProblems): string | null {
  if (hasProblems(problems)) return "Fix the problems above first.";
  if (dirty) return "Save your changes first. The test sends the saved message.";
  return null;
}

/** Template chips: only approved ones can be picked; a template whose details were never set here can't be mapped. */
export interface ChipView {
  id: string;
  label: string;
  selected: boolean;
  disabled: boolean;
  title: string | undefined;
}

export interface ChipSource {
  name: string;
  language: string;
  status: TemplateStatus;
  /** null = authored outside the Messages page, so the server cannot map its details. */
  hasDetails: boolean;
}

export function chipViews(templates: ChipSource[], selected: TemplateChoice | null, channelId: string): ChipView[] {
  return templates.map((t) => {
    const isSelected = !!selected && selected.name === t.name && selected.language === t.language && selected.channelId === channelId;
    const suffix = templateStatusSuffix(t.status);
    const unapproved = t.status !== "approved";
    // A template already saved on this message keeps working without its details being re-read.
    const unmapped = !t.hasDetails && !isSelected;
    return {
      id: `${t.name}::${t.language}`,
      label: suffix ? `${t.name} (${suffix})` : t.name,
      selected: isSelected,
      disabled: unapproved || unmapped,
      title: unapproved ? `Not approved yet (${suffix || t.status})` : unmapped ? "Set what goes in this template's details in WhatsApp templates first" : undefined,
    };
  });
}

// ── coming up ──

const UK_DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" });
const UK_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "Tue 15 Dec at 09:00", in UK time. */
export function formatSendAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = UK_DAY.format(date).replace(/,/g, "");
  return `${day} at ${UK_TIME.format(date)}`;
}

export interface UpcomingRow {
  who: string;
  when: string;
}

export type UpcomingView = { kind: "event"; text: string } | { kind: "empty"; text: string } | { kind: "rows"; rows: UpcomingRow[] };

export function upcomingView(data: UpcomingSends): UpcomingView {
  if (data.kind === "event") return { kind: "event", text: SENDS_WHEN_IT_HAPPENS };
  if (data.items.length === 0) return { kind: "empty", text: NOTHING_DUE };
  return {
    kind: "rows",
    rows: data.items.slice(0, 3).map((i) => ({ who: i.destination ? `${i.who}, ${i.destination}` : i.who, when: formatSendAt(i.sendAt) })),
  };
}

/** The one key used to carry the agency-wide channel: the first message the server lets us update. */
export function channelCarrierKey(items: AutoMessageItem[], channel: Channel): AutoMessageKey | null {
  return items.find((i) => !isUnavailable(i, channel))?.key ?? null;
}
