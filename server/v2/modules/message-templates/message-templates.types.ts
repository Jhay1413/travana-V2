import type { MessageDetailKey, TemplateContent, TemplateDraftInput } from "@shared/messages/message-centre.contract";
import type { ScheduledKey } from "../auto-messages/scheduled/scheduled-messages.types";
import type { WhatsappTemplateDraft, WhatsappTemplateDraftState } from "@shared/schema";

export type { WhatsappTemplateDraft, WhatsappTemplateDraftState };

/** Language every template authored on the Messages page is submitted with (what the existing request dialog uses for English). */
export const DEFAULT_TEMPLATE_LANGUAGE = "en";

export interface DraftWriteFields {
  channelId: string;
  name: string;
  baseName: string;
  version: number;
  category: TemplateContent["category"];
  language: string;
  headerText: string | null;
  bodyText: string;
  footerText: string | null;
  buttonText: string | null;
  details: MessageDetailKey[];
  replacesTemplateName: string | null;
}

export type DraftInput = TemplateDraftInput;

export interface DraftPatch {
  name: string;
  baseName: string;
  version: number;
  category: TemplateContent["category"];
  headerText: string | null;
  bodyText: string;
  footerText: string | null;
  buttonText: string | null;
  details: MessageDetailKey[];
}

export interface DraftStateChange {
  state: WhatsappTemplateDraftState;
  submittedTemplateId?: string | null;
  rejectionReason?: string | null;
}

/** A running list of the places a template is chosen, keyed to the setting that has to be repointed. */
export type SettingSlot =
  | { kind: "quote" }
  | { kind: "update" }
  | { kind: "pinReset" }
  | { kind: "purpose"; purpose: "booking_confirmation" | "portal_ready" | "balance_reminder" | "departure_reminder" }
  /** A scheduled automatic message (quote follow-up, welcome home, birthday) that names its template on its rule. */
  | { kind: "rule"; ruleId: string; purpose: ScheduledKey };
