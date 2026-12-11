import { extractPlaceholders, mappingsComplete, resolveMappings } from "@/features/integrations/lib/template-placeholders";
import type { TemplateSettings, TemplateVariableMapping, TemplateVariableSource, WaTemplate } from "@/features/integrations/types";

/** What can fill a placeholder of the quote template. Same list the Integrations quote card used. */
export const QUOTE_SOURCES: { value: TemplateVariableSource; label: string }[] = [
  { value: "client_first_name", label: "Client's first name" },
  { value: "agent_name", label: "Agent's name" },
  { value: "agency_name", label: "Agency name" },
  { value: "quote_link", label: "Quote link" },
  { value: "custom", label: "Fixed text" },
];

type Named = Pick<WaTemplate, "name" | "language">;

export const templateKey = (t: Named): string => `${t.name}::${t.language}`;

/** What the chooser edits: which approved template (null = none) and what fills each placeholder. */
export interface TemplateChoice {
  key: string | null;
  mappings: Record<string, TemplateVariableMapping>;
}

export const NO_CHOICE: TemplateChoice = { key: null, mappings: {} };

export function approvedTemplates(templates: WaTemplate[]): WaTemplate[] {
  return templates.filter((t) => t.status === "APPROVED");
}

/** The saved choice, when it is an approved template of this number. Otherwise "none". */
export function savedChoice(saved: TemplateSettings | undefined, approved: WaTemplate[], channelId: string): TemplateChoice {
  if (!saved?.templateName || (saved.channelId && saved.channelId !== channelId)) return NO_CHOICE;
  const match = approved.find((t) => t.name === saved.templateName && (saved.templateLanguage == null || t.language === saved.templateLanguage));
  if (!match) return NO_CHOICE;
  return { key: templateKey(match), mappings: resolveMappings(extractPlaceholders(match.body_text), saved.variables, "quote") };
}

/** Picks a template (or none), keeping any saved mapping for it. */
export function chooseTemplate(key: string | null, approved: WaTemplate[], saved: TemplateSettings | undefined): TemplateChoice {
  const template = key ? approved.find((t) => templateKey(t) === key) : undefined;
  if (!template) return NO_CHOICE;
  return { key, mappings: resolveMappings(extractPlaceholders(template.body_text), saved?.variables, "quote") };
}

export function setMapping(choice: TemplateChoice, placeholder: string, patch: Partial<TemplateVariableMapping>): TemplateChoice {
  const current = choice.mappings[placeholder];
  if (!current) return choice;
  return { ...choice, mappings: { ...choice.mappings, [placeholder]: { ...current, ...patch } } };
}

/** A fixed-text placeholder left empty blocks saving. */
export function choiceProblem(choice: TemplateChoice): string | null {
  if (choice.key && !mappingsComplete(choice.mappings)) return "Fill in every fixed-text placeholder to save.";
  return null;
}

/** Settings body for the existing save endpoint. Choosing none clears the template. */
export function toTemplateSettings(choice: TemplateChoice, approved: WaTemplate[], channelId: string): TemplateSettings {
  const template = choice.key ? approved.find((t) => templateKey(t) === choice.key) : undefined;
  if (!template) return { templateName: null, templateLanguage: null, channelId, variables: {} };
  const variables: Record<string, TemplateVariableMapping> = {};
  for (const p of extractPlaceholders(template.body_text)) {
    const m = choice.mappings[p];
    if (!m) continue;
    variables[p] = m.source === "custom" ? { source: "custom", text: (m.text ?? "").trim() } : { source: m.source };
  }
  return { templateName: template.name, templateLanguage: template.language, channelId, variables };
}

/** True when the saved template lives on a different WhatsApp number than the one shown. */
export function savedOnOtherNumber(saved: TemplateSettings | undefined, channelId: string): boolean {
  return !!saved?.templateName && !!saved.channelId && saved.channelId !== channelId;
}

/** Name for the WhatsApp note: the saved template, else the one the settings report. */
export function noteTemplateName(saved: TemplateSettings | undefined, fromMessageSettings: string | null): string | null {
  return saved?.templateName ?? fromMessageSettings;
}
