import { ISELL_MODE_LABELS, ISELL_PAUSE_LABELS } from "@shared/isell-check/isell-settings.contract";
import type { AdminIsellPanel, IsellCredentialsView, IsellMode, IsellPauseReason } from "@/features/isell-check";

// Pure rules behind the Super Admin's iSell tab of one agency (no React): which buttons make sense, and the wording.

/** The modes a Super Admin can pick now. The old Grok modes are shown read-only when an agency is still on one (see legacyModeNote). */
export const MODE_CHOICES: { value: IsellMode; label: string; hint: string }[] = [
  { value: "off", label: ISELL_MODE_LABELS.off, hint: "No iSell checks for this agency. The owner sees that checks are switched off." },
  { value: "reader", label: ISELL_MODE_LABELS.reader, hint: "Travana logs into iSell with the agency's own login and reads balances and receipts (read only)." },
];

export const PAUSE_CHOICES: { value: IsellPauseReason; label: string }[] = (Object.keys(ISELL_PAUSE_LABELS) as IsellPauseReason[]).map((value) => ({ value, label: ISELL_PAUSE_LABELS[value] }));

/** For an agency still on a Grok mode: a read-only line saying so (it moves to the reader when a login passes Test login). Null otherwise. */
export function legacyModeNote(mode: IsellMode): string | null {
  if (mode !== "byo_grok" && mode !== "platform") return null;
  return `Currently set to "${ISELL_MODE_LABELS[mode]}" (old mode, read only). Checks are paused until a login passes Test login, then the agency moves to the Travana iSell reader.`;
}

export interface PanelActions {
  /** The Grok vault label only matters in the old platform mode (never for the reader or off). */
  showVaultLabel: boolean;
  /** Login, Test login, trading name, pause and cap: everything of the reader (also shown for agencies still on an old mode, so a login can be set). */
  showReaderControls: boolean;
  canConnect: boolean;
  canPause: boolean;
  canResume: boolean;
  /** Why Mark connected is off, shown beside it (old platform mode only). */
  connectHint: string | null;
}

export function panelActions(panel: Pick<AdminIsellPanel, "mode" | "platformStatus" | "vaultLabel" | "explicit">): PanelActions {
  const platform = panel.mode === "platform";
  const reader = panel.mode === "reader";
  const offOnPurpose = panel.mode === "off" && panel.explicit;
  const hasLabel = Boolean(panel.vaultLabel && panel.vaultLabel.trim() !== "");
  return {
    showVaultLabel: platform,
    showReaderControls: !offOnPurpose,
    canConnect: platform && hasLabel && panel.platformStatus === "not_connected",
    canPause: (platform || reader) && panel.platformStatus === "connected",
    canResume: (platform || reader) && panel.platformStatus === "paused",
    connectHint: platform && !hasLabel && panel.platformStatus === "not_connected" ? "Save the vault label first" : null,
  };
}

export function statusText(panel: Pick<AdminIsellPanel, "mode" | "platformStatus" | "pausedReason">): string {
  if (panel.mode === "off") return "Off";
  if (panel.mode === "byo_grok") return "Own Grok Bot";
  if (panel.platformStatus === "paused") return `Paused: ${panel.pausedReason ? ISELL_PAUSE_LABELS[panel.pausedReason] : "needs attention"}`;
  return panel.platformStatus === "connected" || panel.platformStatus === "awaiting_confirm" ? "Connected" : "Not connected";
}

export interface TradingNameState {
  /** "Trading name seen: Tinas Travel Deals" or "Trading name not seen yet (run Test login)". */
  seenLine: string;
  /** "confirmed by Olivia Owner on 22 Dec 2026" (a passing Test login confirms the name), or null when it was never confirmed. */
  confirmedLine: string | null;
  canReset: boolean;
}

const dayText = (iso: string): string => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });

/** A passing Test login learns and confirms the name; Reset forgets it (and the confirmation) so the next Test login learns it again. */
export function tradingNameState(c: Pick<IsellCredentialsView, "tradingNameSeen" | "tradingNameExpected" | "tradingNameConfirmedAt"> & { tradingNameConfirmedBy?: string | null }): TradingNameState {
  const name = c.tradingNameSeen ?? c.tradingNameExpected;
  return {
    seenLine: name ? `Trading name seen: ${name}` : "Trading name not seen yet (run Test login)",
    confirmedLine: c.tradingNameExpected && c.tradingNameConfirmedAt ? `confirmed${c.tradingNameConfirmedBy ? ` by ${c.tradingNameConfirmedBy}` : ""} on ${dayText(c.tradingNameConfirmedAt)}` : null,
    canReset: Boolean(c.tradingNameExpected || c.tradingNameSeen),
  };
}

/** Client-side hint only (the server decides): a whole number of checks per day, 1 to 1000. */
export function dailyCapProblem(text: string): string | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return "Enter a whole number";
  const n = Number(t);
  return n < 1 || n > 1000 ? "The daily cap must be from 1 to 1000" : null;
}
