import {
  MAX_EXTRA_PRICE_PENCE,
  MAX_PLAN_ALLOWANCE,
  PLAN_CODE_PATTERN,
  defaultYearlyCents,
  type CreatePlanInput,
  type PlanAllowances,
  type PlanCatalogueEntry,
  type PlanExtraPrices,
  type PlanFeatures,
  type UpdatePlanInput,
} from "@shared/billing/plan.contract";
import { planAllowsIsell } from "@shared/isell-check/isell-settings.contract";

/** Everything the Super Admin plan form edits, as the strings the inputs hold. */
export interface PlanFormState {
  code: string;
  name: string;
  tagline: string;
  /** Pounds, e.g. "49.00". */
  monthly: string;
  /** Pounds. Blank = no yearly option. */
  yearly: string;
  /** True once the admin typed in the yearly box, so changing the monthly price stops overwriting it. */
  yearlyEdited: boolean;
  /** Blank = unlimited. */
  seatLimit: string;
  branchLimit: string;
  /** Blank = not set. */
  whatsappMonthly: string;
  smsMonthly: string;
  socialMonthly: string;
  scrapeMonthly: string;
  /** iSell checks per day. Blank = the default. */
  isellDaily: string;
  /** Price per extra in pence (an estimate shown to agencies, never billed). Blank = not set. */
  whatsappPence: string;
  smsPence: string;
  socialPence: string;
  scrapePence: string;
  /** The "iSell booking check" switch (plans.features.isellCheck). On unless the plan says otherwise. */
  isellCheck: boolean;
  isPublic: boolean;
  sortOrder: string;
}

export type PlanFormResult<T> = { ok: true; input: T } | { ok: false; error: string };

const POUNDS = /^\d{1,7}(\.\d{1,2})?$/;

/** "49" or "49.50" to pence; null for blank; undefined when it is not a valid non-negative amount. */
export function poundsToCents(text: string): number | null | undefined {
  const t = text.trim().replace(/^£/, "");
  if (t === "") return null;
  if (!POUNDS.test(t)) return undefined;
  return Math.round(Number(t) * 100);
}

export function centsToPounds(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2);
}

export function emptyPlanForm(): PlanFormState {
  return {
    code: "", name: "", tagline: "", monthly: "", yearly: "", yearlyEdited: false,
    seatLimit: "", branchLimit: "", whatsappMonthly: "", smsMonthly: "", socialMonthly: "", scrapeMonthly: "", isellDaily: "",
    whatsappPence: "", smsPence: "", socialPence: "", scrapePence: "", isellCheck: true, isPublic: true, sortOrder: "0",
  };
}

function numberText(n: number | undefined): string {
  return n === undefined ? "" : String(n);
}

export function planToForm(plan: PlanCatalogueEntry): PlanFormState {
  return {
    code: plan.code,
    name: plan.name,
    tagline: plan.tagline ?? "",
    monthly: centsToPounds(plan.priceCents),
    yearly: centsToPounds(plan.priceCentsYearly),
    yearlyEdited: true,
    seatLimit: plan.seatLimit === null ? "" : String(plan.seatLimit),
    branchLimit: plan.branchLimit === null ? "" : String(plan.branchLimit),
    whatsappMonthly: numberText(plan.allowances.whatsappMonthly),
    smsMonthly: numberText(plan.allowances.smsMonthly),
    socialMonthly: numberText(plan.allowances.socialMonthly),
    scrapeMonthly: numberText(plan.allowances.scrapeMonthly),
    isellDaily: numberText(plan.allowances.isellDaily),
    whatsappPence: numberText(plan.extraPrices.whatsappPence),
    smsPence: numberText(plan.extraPrices.smsPence),
    socialPence: numberText(plan.extraPrices.socialPence),
    scrapePence: numberText(plan.extraPrices.scrapePence),
    isellCheck: planAllowsIsell(plan.features),
    isPublic: plan.isPublic,
    sortOrder: String(plan.sortOrder),
  };
}

/** Changing the monthly price prefills the yearly one at 10x until the admin edits the yearly box themselves. */
export function withMonthly(form: PlanFormState, monthly: string): PlanFormState {
  const next = { ...form, monthly };
  if (form.yearlyEdited) return next;
  const cents = poundsToCents(monthly);
  return { ...next, yearly: typeof cents === "number" ? centsToPounds(defaultYearlyCents(cents)) : "" };
}

export function withYearly(form: PlanFormState, yearly: string): PlanFormState {
  return { ...form, yearly, yearlyEdited: true };
}

function wholeNumber(text: string, label: string, min: number, max?: number): number | null | string {
  const t = text.trim();
  if (t === "") return null;
  if (!/^\d+$/.test(t)) return `${label} must be a whole number`;
  const n = Number(t);
  if (n < min) return `${label} must be at least ${min}`;
  if (max !== undefined && n > max) return `${label} must be at most ${max}`;
  return n;
}

const ALLOWANCE_FIELDS = [
  ["whatsappMonthly", "WhatsApp allowance"],
  ["smsMonthly", "Text allowance"],
  ["socialMonthly", "Social post allowance"],
  ["scrapeMonthly", "Deal scrape allowance"],
  ["isellDaily", "iSell checks per day"],
] as const;

const PRICE_FIELDS = [
  ["whatsappPence", "Price per extra WhatsApp message"],
  ["smsPence", "Price per extra text message"],
  ["socialPence", "Price per extra social post"],
  ["scrapePence", "Price per extra deal scrape"],
] as const;

/** Each box as a number, or null when it is blank. */
type Parsed<K extends string> = Record<K, number | null>;

function wholeNumbers<K extends keyof PlanFormState & string>(
  form: PlanFormState,
  fields: readonly (readonly [K, string])[],
  max: number,
): PlanFormResult<Parsed<K>> {
  const values = {} as Parsed<K>;
  for (const [key, label] of fields) {
    const n = wholeNumber(String(form[key]), label, 0, max);
    if (typeof n === "string") return { ok: false, error: n };
    values[key] = n;
  }
  return { ok: true, input: values };
}

/** A new plan has nothing to remove, so blank boxes are left out. */
function withoutBlanks<K extends string>(values: Parsed<K>): Partial<Record<K, number>> {
  return Object.fromEntries(Object.entries(values).filter(([, n]) => n !== null)) as Partial<Record<K, number>>;
}

interface Fields {
  name: string;
  tagline: string | null;
  priceCents: number;
  priceCentsYearly: number | null;
  seatLimit: number | null;
  branchLimit: number | null;
  allowances: Parsed<keyof PlanAllowances>;
  extraPrices: Parsed<keyof PlanExtraPrices>;
  features: PlanFeatures;
  isPublic: boolean;
  sortOrder: number;
}

function parseFields(form: PlanFormState): PlanFormResult<Fields> {
  const name = form.name.trim();
  if (!name) return { ok: false, error: "Name is required" };

  const priceCents = poundsToCents(form.monthly);
  if (priceCents === null || priceCents === undefined) return { ok: false, error: "Enter a monthly price, e.g. 49 or 49.50" };
  const priceCentsYearly = poundsToCents(form.yearly);
  if (priceCentsYearly === undefined) return { ok: false, error: "Enter a yearly price like 490 or 490.00, or leave it blank" };

  const seatLimit = wholeNumber(form.seatLimit, "Seat limit", 1);
  if (typeof seatLimit === "string") return { ok: false, error: seatLimit };
  const branchLimit = wholeNumber(form.branchLimit, "Branch limit", 1);
  if (typeof branchLimit === "string") return { ok: false, error: branchLimit };
  const allowances = wholeNumbers(form, ALLOWANCE_FIELDS, MAX_PLAN_ALLOWANCE);
  if (!allowances.ok) return allowances;
  const extraPrices = wholeNumbers(form, PRICE_FIELDS, MAX_EXTRA_PRICE_PENCE);
  if (!extraPrices.ok) return extraPrices;
  const sortOrder = wholeNumber(form.sortOrder, "Sort order", 0);
  if (typeof sortOrder === "string") return { ok: false, error: sortOrder };

  return {
    ok: true,
    input: {
      name,
      tagline: form.tagline.trim() === "" ? null : form.tagline.trim(),
      priceCents,
      priceCentsYearly,
      seatLimit,
      branchLimit,
      allowances: allowances.input,
      extraPrices: extraPrices.input,
      features: { isellCheck: form.isellCheck },
      isPublic: form.isPublic,
      sortOrder: sortOrder ?? 0,
    },
  };
}

export function buildCreateInput(form: PlanFormState): PlanFormResult<CreatePlanInput> {
  const code = form.code.trim();
  if (!PLAN_CODE_PATTERN.test(code)) {
    return { ok: false, error: "Code must be 2-32 lowercase letters, numbers or hyphens, starting with a letter" };
  }
  const fields = parseFields(form);
  if (!fields.ok) return fields;
  const { allowances, extraPrices, ...rest } = fields.input;
  return { ok: true, input: { code, ...rest, allowances: withoutBlanks(allowances), extraPrices: withoutBlanks(extraPrices) } };
}

/** The code is not editable, so it is never sent. A blank allowance or price is sent as null, which removes it. */
export function buildUpdateInput(form: PlanFormState): PlanFormResult<UpdatePlanInput> {
  return parseFields(form);
}

/** "£49.00" for display. */
export function formatPlanPrice(cents: number | null): string {
  return cents === null ? "-" : `£${(cents / 100).toFixed(2)}`;
}
