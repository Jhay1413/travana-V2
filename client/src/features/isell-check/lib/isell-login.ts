import type { IsellCredentialsView, IsellPauseReason, IsellReaderErrorCode, IsellTestLoginResult, OwnerIsellSettingsView } from "../types";
import { shortDay, stamp } from "./isell-panel";

// Pure wording and rules behind the owner's "iSell login" card and the Super Admin's login controls (no React).
// The login is write-only: nothing here ever holds a saved username or password, only a hint and the connection state.

/** Shown on the card in every mode except an explicit "off". */
export const LOGIN_CARD_INTRO =
  "Travana logs into iSell with this login to read your booking balances and receipts. It only reads: it never changes anything in iSell. The same login is used for \"New booking from HAY\". The password is stored encrypted and is never shown again.";

export type LoginCardKind = "off" | "login";

/** "off" only when a Super Admin switched iSell checks off on purpose; every other mode (even the old Grok ones) shows the login card. */
export function loginCardKind(view: Pick<OwnerIsellSettingsView, "mode" | "explicit"> | undefined): LoginCardKind {
  return view && view.mode === "off" && view.explicit ? "off" : "login";
}

export type LoginTone = "ok" | "warn" | "bad" | "neutral";
export interface LoginStatusText {
  label: string;
  tone: LoginTone;
  /** One plain sentence saying what it means for the agency. */
  meaning: string;
}

/** What the owner can do about each pause: written for the agency, not for Travana support. */
export const PAUSE_MEANINGS: Record<IsellPauseReason, string> = {
  bad_login: "iSell refused the login. Check the username and password, then press Change login.",
  needs_mfa: "iSell asked for a login code, which Travana cannot enter. Contact Travana support.",
  captcha: "iSell showed a captcha, so Travana cannot log in. Contact Travana support.",
  locked: "iSell locked this login. Unlock it in iSell, then press Test login. Contact Travana support if it stays locked.",
  site_changed: "iSell's pages changed and Travana cannot read them yet. Travana support has been told.",
  wrong_agency: "This iSell login belongs to a different agency. Press Change login and enter your own.",
};

export function loginStatus(c: Pick<IsellCredentialsView, "hasCredentials" | "status" | "pausedReason">): LoginStatusText {
  if (!c.hasCredentials) return { label: "Not set", tone: "neutral", meaning: "Save your iSell login to switch on iSell checks." };
  // "awaiting_confirm" is a legacy status (no approval step exists any more): the agency is readable, so it shows as connected.
  if (c.status === "connected" || c.status === "awaiting_confirm") return { label: "Connected", tone: "ok", meaning: "Travana can read your iSell bookings." };
  if (c.status === "paused") {
    return { label: "Paused", tone: "bad", meaning: c.pausedReason ? PAUSE_MEANINGS[c.pausedReason] : "iSell checks are paused. Contact Travana support." };
  }
  return { label: "Not tested yet", tone: "warn", meaning: "Press Test login to check that the login works." };
}

/** Why a Test login failed, in plain English (by the reader's error code). */
export const TEST_FAILURE_MESSAGES: Record<IsellReaderErrorCode, string> = {
  bad_login: "iSell refused the username or password.",
  needs_mfa: "iSell asked for a login code, which Travana cannot enter.",
  captcha: "iSell showed a captcha, so Travana could not log in.",
  locked: "iSell says this login is locked.",
  wrong_agency: "This login belongs to a different agency from the one Travana saw before.",
  site_changed: "iSell's login page looks different from what Travana expects. Try again later.",
  not_found: "iSell could not find the booking.",
  wrong_booking: "iSell showed a different booking.",
  ambiguous_search: "iSell found more than one matching booking.",
  no_access: "iSell says this login may not open that booking (it may belong to another branch or agency).",
  network: "Travana could not reach iSell. Try again in a few minutes.",
  timeout: "iSell took too long to answer. Try again in a few minutes.",
  http_5xx: "iSell had a problem on its side. Try again in a few minutes.",
  rate_limited: "iSell asked Travana to slow down. Try again in a few minutes.",
  no_credentials: "There is no saved iSell login to test.",
  credentials_unreadable: "The saved login could not be read. Press Change login and enter it again.",
  awaiting_confirmation: "Press Test login first so Travana can see your iSell account.",
};

export interface TestLoginOutcome {
  ok: boolean;
  text: string;
}

/** The inline line under Test login: "Logged in as <trading name>" or the reason it failed. */
export function testLoginOutcome(r: Pick<IsellTestLoginResult, "ok" | "errorCode" | "tradingNameSeen">): TestLoginOutcome {
  if (r.ok) return { ok: true, text: r.tradingNameSeen ? `Logged in as ${r.tradingNameSeen}` : "Logged in to iSell" };
  const known = r.errorCode ? (TEST_FAILURE_MESSAGES as Record<string, string | undefined>)[r.errorCode] : undefined;
  return { ok: false, text: known ?? "The iSell login could not be tested." };
}

/** Client-side hint only (the server decides): both fields are needed. The password is not trimmed. */
export function loginFormProblem(username: string, password: string): string | null {
  if (username.trim() === "") return "Enter the iSell username";
  if (password === "") return "Enter the iSell password";
  return null;
}

/** "Saved 21 Dec 2026 by Tina"; "" when not saved. */
export function savedLine(c: Pick<IsellCredentialsView, "setAt" | "setBy">): string {
  const day = c.setAt ? shortDay(c.setAt) : "";
  if (!day) return "";
  return c.setBy ? `Saved ${day} by ${c.setBy}` : `Saved ${day}`;
}

export interface LoginUsageLines {
  /** "Checks today 5 of 200". */
  capLine: string;
  /** "Last successful check 17 Dec 2026, 10:00" or "No checks yet". */
  lastCheckLine: string;
}

/** Null when the server sent no usage figures (the agency is not on the reader yet). */
export function loginUsageLines(platform: OwnerIsellSettingsView["platform"] | undefined): LoginUsageLines | null {
  if (!platform) return null;
  const last = platform.lastCheckAt ? stamp(platform.lastCheckAt) : "";
  return {
    capLine: `Checks today ${platform.checksToday} of ${platform.dailyCap}`,
    lastCheckLine: last ? `Last successful check ${last}` : "No checks yet",
  };
}
