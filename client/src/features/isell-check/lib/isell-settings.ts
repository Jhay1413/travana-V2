import { SEND_LOGIN_MESSAGE, pausedMessage } from "@shared/isell-check/isell-settings.contract";
import type { OwnerIsellSettingsView } from "../types";
import { shortDay, stamp } from "./isell-panel";

// Pure wording and rules behind the owner's iSell card (no React).

/**
 * Which card the owner sees. The agency's own Grok Bot cards (token, connector, routine) show when it reads iSell itself, and
 * also while no one has chosen a mode yet (a new agency can still set up its own Grok Bot). A mode a Super Admin saved wins.
 */
export function cardKind(view: Pick<OwnerIsellSettingsView, "mode" | "explicit">): "own" | "managed" | "off" {
  if (view.mode === "byo_grok") return "own";
  if (view.mode === "platform") return "managed";
  return view.explicit ? "off" : "own";
}

export interface ManagedCardText {
  /** "Connected since 10 Dec 2026", "Not connected", "Paused". */
  headline: string;
  tone: "ok" | "warn" | "bad";
  /** The sentence under it: how to connect, or what the pause needs. Null when there is nothing to add. */
  detail: string | null;
  /** "Today 5 of 200 checks". */
  capLine: string;
  /** "Last check 17 Dec 2026, 10:00" or "No checks yet". */
  lastCheckLine: string;
}

type Platform = NonNullable<OwnerIsellSettingsView["platform"]>;

export function managedCardText(p: Platform): ManagedCardText {
  const capLine = `Today ${p.checksToday} of ${p.dailyCap} checks`;
  const last = p.lastCheckAt ? stamp(p.lastCheckAt) : "";
  const lastCheckLine = last ? `Last check ${last}` : "No checks yet";
  if (p.status === "paused") {
    return { headline: "Paused", tone: "bad", detail: pausedMessage(p.pausedReason), capLine, lastCheckLine };
  }
  if (p.status === "connected") {
    const since = shortDay(p.connectedAt);
    return { headline: since ? `Connected since ${since}` : "Connected", tone: "ok", detail: null, capLine, lastCheckLine };
  }
  return { headline: "Not connected", tone: "warn", detail: SEND_LOGIN_MESSAGE, capLine, lastCheckLine };
}

export const OFF_EXPLAINER = "iSell checks are switched off for your agency. Contact Travana support to switch them on.";

/** Shown when the agency still has its own Grok tokens or routine but Travana (or nobody) reads iSell: they are refused, not deleted. */
export const OWN_GROK_INACTIVE_NOTE = "Your own Grok Bot tokens and trigger are inactive while this is not set to your own Grok Bot. They are kept, not deleted.";

export const MANAGED_EXPLAINER =
  "Travana's Grok Bot checks your bookings against iSell for you, read only. There is nothing for you to set up here. Travana support manages the connection.";
