import { LIMITS, type MessageDetailKey, type TemplateContent } from "./message-centre.contract";
import { DETAIL_KEYS, DETAIL_LABELS } from "./details";

/**
 * Two text forms are used:
 *  - numbered (Meta templates): body holds {{1}}, {{2}} in order of appearance and an ordered `details` list
 *    where index i is {{i+1}}.
 *  - named (quote message, ready-made replies): body holds {{first_name}} style keys.
 * Staff always see the display form: {First name}.
 */

const NUMBERED = /\{\{(\d+)\}\}/g;
const NAMED = /\{\{([a-z_]+)\}\}/g;

export interface DetailEdit {
  body: string;
  details: MessageDetailKey[];
  /** Cursor position in `body` after the edit. */
  cursor: number;
}

/**
 * Renumbers {{n}} placeholders by order of appearance (the same old number keeps the same new number) and
 * keeps `details` aligned. Details whose placeholder is gone are dropped; placeholders with no detail stay as is.
 */
const renumberWithCursor = (body: string, details: MessageDetailKey[], cursor: number): DetailEdit => {
  const oldToNew = new Map<number, number>();
  const next: MessageDetailKey[] = [];
  let out = "";
  let last = 0;
  let newCursor = cursor;
  for (const m of body.matchAll(NUMBERED)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const old = Number(m[1]);
    let mapped = oldToNew.get(old);
    if (mapped === undefined) {
      const key = details[old - 1];
      if (key === undefined) {
        // No detail behind this number: leave the token untouched.
        out += body.slice(last, end);
        last = end;
        continue;
      }
      next.push(key);
      mapped = next.length;
      oldToNew.set(old, mapped);
    }
    const token = `{{${mapped}}}`;
    out += body.slice(last, start) + token;
    last = end;
    if (end <= cursor) newCursor += token.length - m[0].length;
  }
  out += body.slice(last);
  return { body: out, details: next, cursor: Math.max(0, Math.min(newCursor, out.length)) };
};

export const renumber = (body: string, details: MessageDetailKey[]): { body: string; details: MessageDetailKey[] } => {
  const { body: b, details: d } = renumberWithCursor(body, details, 0);
  return { body: b, details: d };
};

/** Inserts a detail at the cursor, then renumbers so {{n}} stay in order of appearance. */
export const insertDetail = (
  body: string,
  details: MessageDetailKey[],
  cursor: number,
  key: MessageDetailKey,
): DetailEdit => {
  const at = Math.max(0, Math.min(cursor, body.length));
  const token = `{{${details.length + 1}}}`;
  const withToken = body.slice(0, at) + token + body.slice(at);
  return renumberWithCursor(withToken, [...details, key], at + token.length);
};

const labelPattern = (): RegExp => {
  const labels = DETAIL_KEYS.map((k) => DETAIL_LABELS[k].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  labels.sort((a, b) => b.length - a.length);
  return new RegExp(`(?<!\\{)\\{(${labels.join("|")})\\}(?!\\})`, "g");
};

const keyForLabel = (label: string): MessageDetailKey | undefined =>
  DETAIL_KEYS.find((k) => DETAIL_LABELS[k] === label);

/** Stored text -> what staff see. Named keys always convert; {{n}} converts when `details` is given. */
export const toDisplay = (text: string, details?: MessageDetailKey[]): string =>
  text
    .replace(NAMED, (whole, name: string) => {
      const key = DETAIL_KEYS.find((k) => k === name);
      return key ? `{${DETAIL_LABELS[key]}}` : whole;
    })
    .replace(NUMBERED, (whole, n: string) => {
      const key = details?.[Number(n) - 1];
      return key ? `{${DETAIL_LABELS[key]}}` : whole;
    });

/** What staff typed -> stored named form ({First name} -> {{first_name}}). */
export const fromDisplay = (text: string): string =>
  text.replace(labelPattern(), (whole, label: string) => {
    const key = keyForLabel(label);
    return key ? `{{${key}}}` : whole;
  });

/** What staff typed -> numbered Meta form plus the ordered details list (same label reuses its number). */
export const fromDisplayNumbered = (text: string): { body: string; details: MessageDetailKey[] } => {
  const details: MessageDetailKey[] = [];
  const body = text.replace(labelPattern(), (whole, label: string) => {
    const key = keyForLabel(label);
    if (!key) return whole;
    let idx = details.indexOf(key);
    if (idx === -1) {
      details.push(key);
      idx = details.length - 1;
    }
    return `{{${idx + 1}}}`;
  });
  return { body, details };
};

/** Named keys found in stored text, in order of appearance, without repeats. */
export const namedDetailsIn = (text: string): MessageDetailKey[] => {
  const found: MessageDetailKey[] = [];
  for (const m of text.matchAll(NAMED)) {
    const key = DETAIL_KEYS.find((k) => k === m[1]);
    if (key && !found.includes(key)) found.push(key);
  }
  return found;
};

export type TemplateCheckRule =
  | "name" | "body_length" | "header_length" | "footer_length" | "button_length"
  | "placeholder_order" | "details_count" | "edge_detail" | "touching_details" | "marketing_opt_out";

export interface TemplateIssue { rule: TemplateCheckRule; message: string }

export const TEMPLATE_NAME_PATTERN = /^[a-z0-9_]{1,512}$/;
const OPT_OUT = /\b(stop|unsubscribe|opt[\s-]?out)\b/i;

export type TemplateCheckInput = Pick<TemplateContent, "name" | "category" | "header" | "body" | "footer" | "buttonText" | "details">;

/** Live checks for a numbered-form template. Empty list = ready to send to Meta. */
export const templateChecks = (content: TemplateCheckInput): TemplateIssue[] => {
  const issues: TemplateIssue[] = [];
  const add = (rule: TemplateCheckRule, message: string): void => { issues.push({ rule, message }); };

  if (!TEMPLATE_NAME_PATTERN.test(content.name)) {
    add("name", "Use only lowercase letters, numbers and underscores in the name.");
  }
  const body = content.body;
  if (body.trim().length < 1 || body.length > LIMITS.body) {
    add("body_length", `The message must be between 1 and ${LIMITS.body} characters.`);
  }
  if (content.header && content.header.length > LIMITS.header) add("header_length", `The header can be up to ${LIMITS.header} characters.`);
  if (content.footer && content.footer.length > LIMITS.footer) add("footer_length", `The footer can be up to ${LIMITS.footer} characters.`);
  if (content.buttonText && content.buttonText.length > LIMITS.button) add("button_length", `The button can be up to ${LIMITS.button} characters.`);

  const numbers = [...body.matchAll(NUMBERED)].map((m) => Number(m[1]));
  const distinct: number[] = [];
  for (const n of numbers) if (!distinct.includes(n)) distinct.push(n);
  if (distinct.some((n, i) => n !== i + 1)) {
    add("placeholder_order", "Details must be numbered in order, starting from 1.");
  }
  if (content.details && content.details.length !== distinct.length) {
    add("details_count", "Every detail in the message needs a matching detail chip.");
  }

  const trimmed = body.trim();
  if (/^\{\{\d+\}\}/.test(trimmed) || /\{\{\d+\}\}$/.test(trimmed)) {
    add("edge_detail", "A message cannot start or end with a detail. Add some words before or after it.");
  }
  if (/\}\}\{\{/.test(body)) {
    add("touching_details", "Two details cannot sit right next to each other. Put a word or space between them.");
  }
  if (content.category === "MARKETING" && !OPT_OUT.test(`${body} ${content.footer ?? ""}`)) {
    add("marketing_opt_out", "Marketing messages must tell people how to opt out, for example 'Reply STOP to opt out'.");
  }
  return issues;
};
