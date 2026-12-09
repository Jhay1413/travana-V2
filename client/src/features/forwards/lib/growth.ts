export type GrowthTone = "up" | "down";

export interface Growth {
  /** Whole percent, signed. */
  pct: number;
  tone: GrowthTone;
}

/** Change on last year; null when there is no usable last-year figure (missing or 0). */
export function growthOnLastYear(current: number, lastYear: number | null): Growth | null {
  if (lastYear === null || !(lastYear > 0)) return null;
  const pct = Math.round((current / lastYear - 1) * 100);
  return { pct, tone: pct >= 0 ? "up" : "down" };
}

/** "+21%" / "−8%" (true minus sign). */
export function signedPct(growth: Growth): string {
  return growth.pct >= 0 ? `+${growth.pct}%` : `−${Math.abs(growth.pct)}%`;
}

/** "▲ 21%" / "▼ 8%". */
export function arrowPct(growth: Growth): string {
  return `${growth.tone === "up" ? "▲" : "▼"} ${Math.abs(growth.pct)}%`;
}
