import { describe, expect, it } from "vitest";
import { MODE_CHOICES, PAUSE_CHOICES, dailyCapProblem, legacyModeNote, panelActions, statusText, tradingNameState } from "./isell-admin";

const panel = (over: Partial<Parameters<typeof panelActions>[0]> = {}) => ({ mode: "reader" as const, platformStatus: "connected" as const, vaultLabel: null, explicit: true, ...over });

describe("MODE_CHOICES / PAUSE_CHOICES", () => {
  it("offers off and the Travana reader, and every pause reason", () => {
    expect(MODE_CHOICES.map((m) => m.value)).toEqual(["off", "reader"]);
    expect(PAUSE_CHOICES.map((p) => p.value)).toEqual(["needs_mfa", "bad_login", "captcha", "locked", "site_changed", "wrong_agency"]);
  });
  it("no choice invites a password in a free-text hint", () => {
    for (const text of [...MODE_CHOICES.map((m) => `${m.label} ${m.hint}`), ...PAUSE_CHOICES.map((p) => p.label)]) expect(text).not.toMatch(/password/i);
  });
});

describe("legacyModeNote", () => {
  it("old Grok modes are shown read-only; reader and off have no note", () => {
    expect(legacyModeNote("byo_grok")).toMatch(/Own Grok Bot.*old mode, read only/);
    expect(legacyModeNote("platform")).toMatch(/Travana platform Grok Bot/);
    expect(legacyModeNote("reader")).toBeNull();
    expect(legacyModeNote("off")).toBeNull();
  });
});

describe("panelActions", () => {
  it("the vault label shows only in the old platform mode, never for the reader or off", () => {
    expect(panelActions(panel({ mode: "platform" })).showVaultLabel).toBe(true);
    expect(panelActions(panel({ mode: "reader" })).showVaultLabel).toBe(false);
    expect(panelActions(panel({ mode: "off" })).showVaultLabel).toBe(false);
  });
  it("login controls show everywhere except an explicit off", () => {
    expect(panelActions(panel({ mode: "off", explicit: true })).showReaderControls).toBe(false);
    expect(panelActions(panel({ mode: "off", explicit: false })).showReaderControls).toBe(true);
    expect(panelActions(panel({ mode: "reader" })).showReaderControls).toBe(true);
    expect(panelActions(panel({ mode: "byo_grok" })).showReaderControls).toBe(true);
  });
  it("Mark connected is for the old platform mode with a label and a not-connected agency", () => {
    expect(panelActions(panel({ mode: "platform", platformStatus: "not_connected" }))).toMatchObject({ canConnect: false, connectHint: "Save the vault label first" });
    expect(panelActions(panel({ mode: "platform", platformStatus: "not_connected", vaultLabel: "   " })).canConnect).toBe(false);
    expect(panelActions(panel({ mode: "platform", platformStatus: "not_connected", vaultLabel: "iSell - Acme" }))).toMatchObject({ canConnect: true, connectHint: null });
    expect(panelActions(panel({ mode: "reader", platformStatus: "not_connected", vaultLabel: "x" })).canConnect).toBe(false);
  });
  it("Pause is for a connected agency, Resume for a paused one (reader too)", () => {
    expect(panelActions(panel({ platformStatus: "connected" }))).toMatchObject({ canPause: true, canResume: false });
    expect(panelActions(panel({ platformStatus: "paused" }))).toMatchObject({ canPause: false, canResume: true });
    expect(panelActions(panel({ platformStatus: "awaiting_confirm" }))).toMatchObject({ canPause: false, canResume: false });
    expect(panelActions(panel({ mode: "off", platformStatus: "connected" }))).toMatchObject({ canPause: false, canResume: false });
  });
});

describe("statusText", () => {
  it("says what is going on", () => {
    expect(statusText({ mode: "off", platformStatus: "not_connected", pausedReason: null })).toBe("Off");
    expect(statusText({ mode: "byo_grok", platformStatus: "not_connected", pausedReason: null })).toBe("Own Grok Bot");
    expect(statusText({ mode: "reader", platformStatus: "not_connected", pausedReason: null })).toBe("Not connected");
    expect(statusText({ mode: "reader", platformStatus: "awaiting_confirm", pausedReason: null })).toBe("Connected");
    expect(statusText({ mode: "reader", platformStatus: "connected", pausedReason: null })).toBe("Connected");
    expect(statusText({ mode: "reader", platformStatus: "paused", pausedReason: "needs_mfa" })).toBe("Paused: iSell asked for a login code");
    expect(statusText({ mode: "reader", platformStatus: "paused", pausedReason: "site_changed" })).toBe("Paused: iSell's pages changed");
  });
});

describe("tradingNameState", () => {
  it("nothing seen yet: only Test login can learn it", () => {
    expect(tradingNameState({ tradingNameSeen: null, tradingNameExpected: null, tradingNameConfirmedAt: null })).toEqual({
      seenLine: "Trading name not seen yet (run Test login)",
      confirmedLine: null,
      canReset: false,
    });
  });
  it("a legacy name that was never confirmed shows no confirmation line; Reset is available", () => {
    expect(tradingNameState({ tradingNameSeen: "Tinas Travel Deals", tradingNameExpected: "Tinas Travel Deals", tradingNameConfirmedAt: null })).toEqual({
      seenLine: "Trading name seen: Tinas Travel Deals",
      confirmedLine: null,
      canReset: true,
    });
  });
  it("confirmed by a passing Test login: shows who and when, and Reset", () => {
    expect(tradingNameState({ tradingNameSeen: "Tinas Travel Deals", tradingNameExpected: "Tinas Travel Deals", tradingNameConfirmedAt: "2026-12-21T10:00:00.000Z", tradingNameConfirmedBy: "Olivia Owner" })).toMatchObject({
      confirmedLine: "confirmed by Olivia Owner on 21 Dec 2026",
      canReset: true,
    });
  });
});

describe("dailyCapProblem", () => {
  it("accepts 1 to 1000 whole numbers", () => {
    for (const ok of ["1", "200", " 1000 "]) expect(dailyCapProblem(ok)).toBeNull();
    for (const bad of ["", "0", "1001", "2.5", "-3", "abc"]) expect(dailyCapProblem(bad)).not.toBeNull();
  });
});
