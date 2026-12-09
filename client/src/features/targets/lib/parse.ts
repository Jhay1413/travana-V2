/** Whole number from typed text: anything from the first "." is dropped, then non-digits are stripped. "£40,000.00" is 40000. */
export function parseWhole(value: string): number {
  const whole = String(value).split(".")[0];
  return parseInt(whole.replace(/\D/g, ""), 10) || 0;
}

export type BonusParse = { ok: true; value: number | null } | { ok: false };

/** A bonus percentage: blank is "not set"; otherwise 0 to 100 with at most two decimals. */
export function parseBonus(value: string): BonusParse {
  const text = value.trim();
  if (text === "") return { ok: true, value: null };
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return { ok: false };
  const n = Number(text);
  return n >= 0 && n <= 100 ? { ok: true, value: n } : { ok: false };
}
