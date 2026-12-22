import { describe, expect, it } from "vitest";
import { LOGIN_CARD_INTRO, PAUSE_MEANINGS, TEST_FAILURE_MESSAGES, loginCardKind, loginFormProblem, loginStatus, loginUsageLines, savedLine, testLoginOutcome } from "./isell-login";
import { ISELL_PAUSE_REASONS } from "@shared/isell-check/isell-settings.contract";
import { ISELL_READER_ERROR_CODES } from "@shared/isell-check/isell-reader.contract";

describe("loginCardKind", () => {
  it("only an explicit off by a Super Admin shows the explainer", () => {
    expect(loginCardKind({ mode: "off", explicit: true })).toBe("off");
    expect(loginCardKind({ mode: "off", explicit: false })).toBe("login");
  });
  it("every other mode (reader and the old Grok modes) shows the login card", () => {
    for (const mode of ["reader", "byo_grok", "platform"] as const) expect(loginCardKind({ mode, explicit: true })).toBe("login");
    expect(loginCardKind(undefined)).toBe("login");
  });
});

describe("loginStatus", () => {
  const base = { hasCredentials: true, pausedReason: null } as const;
  it("no login saved", () => {
    expect(loginStatus({ hasCredentials: false, status: "not_connected", pausedReason: null })).toMatchObject({ label: "Not set", tone: "neutral" });
  });
  it("saved but never tested", () => {
    expect(loginStatus({ ...base, status: "not_connected" })).toMatchObject({ label: "Not tested yet", tone: "warn" });
  });
  it("connected", () => {
    expect(loginStatus({ ...base, status: "connected" })).toMatchObject({ label: "Connected", tone: "ok" });
  });
  it("a legacy awaiting_confirm row shows as connected (there is no approval step any more)", () => {
    expect(loginStatus({ ...base, status: "awaiting_confirm" })).toMatchObject({ label: "Connected", tone: "ok" });
  });
  it("paused says what to do for every reason", () => {
    for (const reason of ISELL_PAUSE_REASONS) {
      const s = loginStatus({ ...base, status: "paused", pausedReason: reason });
      expect(s).toMatchObject({ label: "Paused", tone: "bad", meaning: PAUSE_MEANINGS[reason] });
      expect(s.meaning.length).toBeGreaterThan(10);
    }
    expect(loginStatus({ ...base, status: "paused" }).meaning).toMatch(/paused/i);
  });
});

describe("testLoginOutcome", () => {
  it("success names the trading name", () => {
    expect(testLoginOutcome({ ok: true, errorCode: null, tradingNameSeen: "Tinas Travel Deals" })).toEqual({ ok: true, text: "Logged in as Tinas Travel Deals" });
    expect(testLoginOutcome({ ok: true, errorCode: null, tradingNameSeen: null }).text).toBe("Logged in to iSell");
  });
  it("failure gives the reason in plain English, for every error code", () => {
    for (const code of ISELL_READER_ERROR_CODES) {
      const o = testLoginOutcome({ ok: false, errorCode: code, tradingNameSeen: null });
      expect(o).toEqual({ ok: false, text: TEST_FAILURE_MESSAGES[code] });
    }
    expect(testLoginOutcome({ ok: false, errorCode: "bad_login", tradingNameSeen: null }).text).toBe("iSell refused the username or password.");
    expect(testLoginOutcome({ ok: false, errorCode: "mystery", tradingNameSeen: null }).text).toBe("The iSell login could not be tested.");
    expect(testLoginOutcome({ ok: false, errorCode: null, tradingNameSeen: null }).ok).toBe(false);
  });
});

describe("loginFormProblem", () => {
  it("needs both; the password is not trimmed", () => {
    expect(loginFormProblem("", "x")).toBe("Enter the iSell username");
    expect(loginFormProblem("  ", "x")).toBe("Enter the iSell username");
    expect(loginFormProblem("u", "")).toBe("Enter the iSell password");
    expect(loginFormProblem("u", " ")).toBeNull();
  });
});

describe("savedLine and usage", () => {
  it("says when and by whom", () => {
    expect(savedLine({ setAt: "2026-12-21T09:00:00.000Z", setBy: "Tina" })).toBe("Saved 21 Dec 2026 by Tina");
    expect(savedLine({ setAt: "2026-12-21T09:00:00.000Z", setBy: null })).toBe("Saved 21 Dec 2026");
    expect(savedLine({ setAt: null, setBy: null })).toBe("");
  });
  it("usage lines", () => {
    expect(loginUsageLines(null)).toBeNull();
    const p = { status: "connected", connectedAt: null, pausedReason: null, pausedAt: null, dailyCap: 20, checksToday: 1, lastCheckAt: "2026-12-21T10:51:00.000Z" } as const;
    expect(loginUsageLines(p)).toEqual({ capLine: "Checks today 1 of 20", lastCheckLine: "Last successful check 21 Dec 2026, 10:51" });
    expect(loginUsageLines({ ...p, lastCheckAt: null })?.lastCheckLine).toBe("No checks yet");
  });
  it("the intro never claims the password is shown and says read only", () => {
    expect(LOGIN_CARD_INTRO).toMatch(/read/i);
    expect(LOGIN_CARD_INTRO).toMatch(/never shown again/);
  });
});
