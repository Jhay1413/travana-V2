import { plural } from "./money";

/** Industry benchmark commission rate the Average commission rate bar is scaled to. */
export const BENCHMARK_COMMISSION_RATE = 12.5;

function viewsPerQuote(views: number, quotesSent: number): string {
  return quotesSent > 0 ? (views / quotesSent).toFixed(1) : "0";
}

export function viewsSub(views: number, quotesSent: number): string {
  return `From ${plural(quotesSent, "quote")} sent, so ${viewsPerQuote(views, quotesSent)} views per quote`;
}

export function rateBarPct(rate: number): number {
  return Math.min(100, Math.max(0, (rate / BENCHMARK_COMMISSION_RATE) * 100));
}
