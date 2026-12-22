import { describe, expect, it } from "vitest";
import { MANAGED_EXPLAINER, OFF_EXPLAINER, cardKind, managedCardText } from "./isell-settings";
import type { OwnerIsellSettingsView } from "../types";

type Platform = NonNullable<OwnerIsellSettingsView["platform"]>;
const platform = (over: Partial<Platform> = {}): Platform => ({
  status: "connected",
  connectedAt: "2026-12-10T09:00:00.000Z",
  pausedReason: null,
  pausedAt: null,
  dailyCap: 200,
  checksToday: 5,
  lastCheckAt: "2026-12-17T10:00:00.000Z",
  ...over,
});

describe("cardKind: which card the owner sees", () => {
  it("own Grok Bot mode shows the existing cards", () => {
    expect(cardKind({ mode: "byo_grok", explicit: true })).toBe("own");
    expect(cardKind({ mode: "byo_grok", explicit: false })).toBe("own");
  });
  it("the platform mode shows the managed card, whatever else is set up", () => {
    expect(cardKind({ mode: "platform", explicit: true })).toBe("managed");
  });
  it("off saved by a Super Admin is the explainer; off by default (nothing chosen yet) still lets a new agency set up its own Grok Bot", () => {
    expect(cardKind({ mode: "off", explicit: true })).toBe("off");
    expect(cardKind({ mode: "off", explicit: false })).toBe("own");
  });
});

describe("managedCardText", () => {
  it("connected: since when, today's cap line and the last check", () => {
    expect(managedCardText(platform())).toEqual({
      headline: "Connected since 10 Dec 2026",
      tone: "ok",
      detail: null,
      capLine: "Today 5 of 200 checks",
      lastCheckLine: expect.stringMatching(/^Last check 17 Dec 2026, 10:00$/),
    });
  });

  it("not connected: how to connect, without inventing an address, never by chat or plain email", () => {
    const t = managedCardText(platform({ status: "not_connected", connectedAt: null, lastCheckAt: null, checksToday: 0 }));
    expect(t.headline).toBe("Not connected");
    expect(t.tone).toBe("warn");
    expect(t.detail).toBe("Send your iSell login to Travana support privately — never by chat or email in plain text.");
    expect(t.lastCheckLine).toBe("No checks yet");
    expect(t.detail).not.toMatch(/@|https?:/);
  });

  it.each([
    ["needs_mfa", "iSell paused: Travana needs a login code — contact support"],
    ["bad_login", "iSell paused: the iSell login was refused — contact support"],
    ["captcha", "iSell paused: iSell showed a captcha — contact support"],
  ] as const)("paused for %s says why", (reason, text) => {
    const t = managedCardText(platform({ status: "paused", pausedReason: reason }));
    expect(t).toMatchObject({ headline: "Paused", tone: "bad", detail: text });
  });
});

describe("explainers", () => {
  it("never mention a password, a token or a webhook", () => {
    for (const text of [OFF_EXPLAINER, MANAGED_EXPLAINER]) expect(text).not.toMatch(/password|token|webhook/i);
  });
});
