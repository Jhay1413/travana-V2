import { BALANCE_ERRORS, BALANCE_LIMITS } from "@shared/balances/balances.contract";

/** The most one payment can be (the server refuses more), in pence. */
export const MAX_PENCE = BALANCE_LIMITS.maxPaymentPence;

/** "£1,234" for whole pounds, "£1,234.50" otherwise. Negative amounts show with a minus sign. */
export function formatPence(pence: number): string {
  const sign = pence < 0 ? "-" : "";
  const abs = Math.abs(Math.round(pence));
  const pounds = Math.floor(abs / 100);
  const rest = abs % 100;
  const whole = pounds.toLocaleString("en-GB");
  return `${sign}£${whole}${rest === 0 ? "" : `.${String(rest).padStart(2, "0")}`}`;
}

/** The amount for the input box: "1234" or "1234.50", no symbol or commas. */
export function penceToInput(pence: number): string {
  const abs = Math.max(0, Math.round(pence));
  const pounds = Math.floor(abs / 100);
  const rest = abs % 100;
  return rest === 0 ? String(pounds) : `${pounds}.${String(rest).padStart(2, "0")}`;
}

export type ParsedAmount = { ok: true; pence: number } | { ok: false; error: string };

/** What was typed ("£1,234.50", " 250 ", ".5") as pence, or a plain-words reason it can't be used. */
export function parseAmountToPence(text: string): ParsedAmount {
  const cleaned = text.replace(/[£,\s]/g, "");
  const invalid = { ok: false, error: BALANCE_ERRORS.amountInvalid } as const;
  if (cleaned === "" || cleaned === ".") return invalid;
  if (!/^\d*\.?\d*$/.test(cleaned)) return invalid;
  const [whole = "", fraction = ""] = cleaned.split(".");
  if (fraction.length > 2) return invalid;
  const pence = Number(whole || "0") * 100 + Number(fraction.padEnd(2, "0") || "0");
  if (!Number.isFinite(pence) || pence < 1) return invalid;
  if (pence > MAX_PENCE) return { ok: false, error: BALANCE_ERRORS.amountTooBig };
  return { ok: true, pence };
}

/** Checks a parsed amount against what is still to pay; the server's wording. */
export function amountProblem(parsed: ParsedAmount, stillToPayPence: number): string | null {
  if (!parsed.ok) return parsed.error;
  if (parsed.pence > stillToPayPence) return BALANCE_ERRORS.overStillToPay(formatPence(stillToPayPence));
  return null;
}
