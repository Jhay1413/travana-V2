import type { IsellCheckAllResult } from "../types";

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** "about 6 minutes" (an estimate: the reader works 50 bookings every 2 minutes). */
export function minutesText(minutes: number): string {
  if (minutes <= 2) return "about 2 minutes";
  return `about ${minutes} minutes`;
}

/** What was left out, as short phrases; only the buckets that are not empty. */
export function skippedPhrases(r: IsellCheckAllResult): string[] {
  const s = r.skipped;
  const out: string[] = [];
  if (s.checkedToday > 0) out.push(`${s.checkedToday} checked today`);
  if (s.recentlyRequested > 0) out.push(`${s.recentlyRequested} requested in the last 10 minutes`);
  if (s.noHaysRef > 0) out.push(`${s.noHaysRef} without a HAY reference`);
  if (s.notLive > 0) out.push(`${s.notLive} lost or cancelled`);
  return out;
}

export interface IsellCheckAllSummary {
  headline: string;
  skipped: string;
  time: string;
  /** The confirm button is only offered when something would be queued and the cap is respected. */
  canConfirm: boolean;
}

/** The confirm dialog's text from the preview. */
export function previewSummary(r: IsellCheckAllResult): IsellCheckAllSummary {
  const skipped = skippedPhrases(r);
  const skippedText = skipped.length > 0 ? `Skipped: ${skipped.join(", ")}.` : "";
  if (r.overCap) {
    return {
      headline: `${r.queued} bookings would be checked, which is more than the ${r.maxPerPress} allowed at once.`,
      skipped: skippedText,
      time: "Check a shop at a time, or try again once more have been checked.",
      canConfirm: false,
    };
  }
  if (r.queued === 0) {
    return {
      headline: r.total === 0 ? "There are no unpaid bookings to check." : "Nothing needs checking right now.",
      skipped: skippedText,
      time: "",
      canConfirm: false,
    };
  }
  return {
    headline: `${r.queued} unpaid ${plural(r.queued, "booking", "bookings")} will be checked in iSell.`,
    skipped: skippedText,
    time: `This takes ${minutesText(r.estimatedMinutes)} (an estimate). Results appear on each booking as they come in.`,
    canConfirm: true,
  };
}

/** The toast after the press. */
export function resultToast(r: IsellCheckAllResult): { title: string; description: string } {
  if (r.queued === 0) return { title: "Nothing to check", description: "Every unpaid booking was already checked or can't be checked." };
  const skipped = skippedPhrases(r);
  return {
    title: `${r.queued} ${plural(r.queued, "booking", "bookings")} queued for iSell`,
    description: `Results appear in ${minutesText(r.estimatedMinutes)}.${skipped.length > 0 ? ` Skipped: ${skipped.join(", ")}.` : ""}`,
  };
}
