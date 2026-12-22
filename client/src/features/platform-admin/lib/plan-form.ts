import {
  PLAN_CODE_PATTERN,
  defaultYearlyCents,
  type CreatePlanInput,
  type PlanAllowances,
  type PlanCatalogueEntry,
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
    seatLimit: "", branchLimit: "", whatsappMonthly: "", smsMonthly: "", isellCheck: true, isPublic: true, sortOrder: "0",
  };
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
    whatsappMonthly: plan.allowances.whatsappMonthly === undefined ? "" : String(plan.allowances.whatsappMonthly),
    smsMonthly: plan.allowances.smsMonthly === undefined ? "" : String(plan.allowances.smsMonthly),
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

function wholeNumber(text: string, label: string, min: number): number | null | string {
  const t = text.trim();
  if (t === "") return null;
  if (!/^\d+$/.test(t)) return `${label} must be a whole number`;
  const n = Number(t);
  if (n < min) return `${label} must be at least ${min}`;
  return n;
}

interface Fields {
  name: string;
  tagline: string | null;
  priceCents: number;
  priceCentsYearly: number | null;
  seatLimit: number | null;
  branchLimit: number | null;
  allowances: PlanAllowances;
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
  const whatsapp = wholeNumber(form.whatsappMonthly, "WhatsApp allowance", 0);
  if (typeof whatsapp === "string") return { ok: false, error: whatsapp };
  const sms = wholeNumber(form.smsMonthly, "Text allowance", 0);
  if (typeof sms === "string") return { ok: false, error: sms };
  const sortOrder = wholeNumber(form.sortOrder, "Sort order", 0);
  if (typeof sortOrder === "string") return { ok: false, error: sortOrder };

  const allowances: PlanAllowances = {};
  if (whatsapp !== null) allowances.whatsappMonthly = whatsapp;
  if (sms !== null) allowances.smsMonthly = sms;

  return {
    ok: true,
    input: {
      name,
      tagline: form.tagline.trim() === "" ? null : form.tagline.trim(),
      priceCents,
      priceCentsYearly,
      seatLimit,
      branchLimit,
      allowances,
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
  return fields.ok ? { ok: true, input: { code, ...fields.input } } : fields;
}

/** The code is not editable, so it is never sent. */
export function buildUpdateInput(form: PlanFormState): PlanFormResult<UpdatePlanInput> {
  return parseFields(form);
}

/** "£49.00" for display. */
export function formatPlanPrice(cents: number | null): string {
  return cents === null ? "-" : `£${(cents / 100).toFixed(2)}`;
}
