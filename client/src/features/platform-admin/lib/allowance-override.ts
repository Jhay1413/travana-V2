// The agency's WhatsApp and text figures are overrides: empty = follow the plan.

export const MAX_OVERRIDE = 2_147_483_647;

/** What was typed in an override field; null = follow the plan. */
export function parseOverrideInput(raw: string): number | null | "invalid" {
  const trimmed = raw.trim().replace(/,/g, "");
  if (trimmed === "") return null;
  const n = Number(trimmed);
  return Number.isInteger(n) && n >= 0 && n <= MAX_OVERRIDE ? n : "invalid";
}

/** Placeholder of an empty override field: what the agency gets by following the plan. */
export function followPlanHint(planFigure: number | null, withoutPlanFigure: string): string {
  return `Follow plan (${planFigure === null ? withoutPlanFigure : planFigure.toLocaleString("en-GB")})`;
}

export function allowanceSourceLabel(override: number | null, planFigure: number | null): string {
  if (override !== null) return "Agency override";
  return planFigure === null ? "Plan sets none" : "From plan";
}
