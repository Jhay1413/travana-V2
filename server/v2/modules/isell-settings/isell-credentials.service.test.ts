import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  repo: { findByOrg: vi.fn(), upsert: vi.fn(), findOrgName: vi.fn(), findUserName: vi.fn(), updateSessionIfUnchanged: vi.fn() },
  settings: { resolve: vi.fn(), pause: vi.fn(), planAllows: vi.fn() },
  record: vi.fn(),
  audit: vi.fn(),
}));
vi.mock("./isell-settings.repository", () => ({ isellSettingsRepository: mocks.repo }));
vi.mock("./isell-settings.service", () => ({ isellSettingsService: mocks.settings }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { record: mocks.record } }));
vi.mock("../platform-admin/platform-admin-audit.service", () => ({ recordPlatformAudit: mocks.audit }));

import type { OrgIsellSettingsRow } from "@shared/schema";
import type { RequestActor } from "../../utils/request-actor";
import type { IsellClient } from "../isell-reader/isell-reader.client";
import { IsellReaderError } from "../isell-reader/isell-reader.errors";
import { openSecret, sealSecret } from "../isell-reader/isell-reader.secret";
import { isellCredentialsService, maskUsername, type CredentialsCaller, type CredentialsDeps } from "./isell-credentials.service";

process.env.EMAIL_ENCRYPTION_KEY = "unit-test-secret";

const NOW = new Date("2026-12-21T12:00:00Z");
const actor: RequestActor = { userId: "user-1", ipAddress: "1.2.3.4", userAgent: "ua", impersonating: false };
const owner: CredentialsCaller = { kind: "owner", actor };
const platform: CredentialsCaller = { kind: "platform", actor: { ...actor, userId: "admin-1" } };

const SECRETS = ["agency.user", "right-password"];

function row(over: Partial<OrgIsellSettingsRow> = {}): OrgIsellSettingsRow {
  return {
    orgId: "org-1",
    mode: "off",
    platformStatus: "not_connected",
    pausedReason: null,
    pausedAt: null,
    connectedAt: null,
    usernameEnc: sealSecret("agency.user"),
    passwordEnc: sealSecret("right-password"),
    modeExplicit: false,
    usernameHint: "ag***r",
    credentialsSetAt: new Date("2026-12-20T10:00:00Z"),
    credentialsSetBy: "user-1",
    sessionEnc: null,
    sessionExpiresAt: null,
    lastLoginOkAt: null,
    tradingNameSeen: null,
    tradingNameExpected: null,
    tradingNameConfirmedAt: null,
    ...over,
  } as OrgIsellSettingsRow;
}

const resolved = (r: OrgIsellSettingsRow | null, mode: string = r?.mode ?? "off") => ({ mode, explicit: r !== null, ownGrokSetUp: false, row: r });

function deps(login: () => Promise<{ tradingName: string | null }>): CredentialsDeps {
  return { now: () => NOW, createClient: () => ({ login, exportCookies: () => ({ sid: "s1" }) }) as unknown as IsellClient };
}

/** Everything every call wrote or logged, as one string, to prove no secret leaks. */
function everythingRecorded(): string {
  return JSON.stringify([mocks.record.mock.calls, mocks.audit.mock.calls]);
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.repo.findOrgName.mockResolvedValue({ name: "Acme", isActive: true });
  mocks.repo.findUserName.mockResolvedValue("Olivia Owner");
  mocks.repo.upsert.mockImplementation(async (_org: string, patch: Partial<OrgIsellSettingsRow>) => row({ ...patch }));
  mocks.settings.resolve.mockResolvedValue(resolved(null));
  mocks.settings.pause.mockResolvedValue(undefined);
  mocks.settings.planAllows.mockResolvedValue(true);
  mocks.repo.updateSessionIfUnchanged.mockResolvedValue(true);
  mocks.audit.mockResolvedValue(undefined);
});

describe("maskUsername", () => {
  it("shows a hint, never the name", () => {
    expect(maskUsername("jsmith")).toBe("js***h");
    expect(maskUsername("ab")).toBe("a***");
    expect(maskUsername(" agency.user ")).toBe("ag***r");
  });
});

describe("view (write-only)", () => {
  it("returns only the allowed fields", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row({ platformStatus: "paused", pausedReason: "captcha", tradingNameSeen: "Test Travel Deals", tradingNameExpected: "Test Travel Deals" }));
    const view = await isellCredentialsService.view("org-1");
    expect(Object.keys(view).sort()).toEqual(["hasCredentials", "pausedReason", "setAt", "setBy", "status", "tradingNameConfirmedAt", "tradingNameConfirmedBy", "tradingNameExpected", "tradingNameSeen", "usernameHint"]);
    expect(view).toMatchObject({ hasCredentials: true, usernameHint: "ag***r", setBy: "Olivia Owner", status: "paused", pausedReason: "captcha", setAt: "2026-12-20T10:00:00.000Z" });
    const text = JSON.stringify(view);
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(text).not.toContain("v1:");
  });

  it("an agency with no row has no credentials and is not connected", async () => {
    mocks.repo.findByOrg.mockResolvedValue(null);
    expect(await isellCredentialsService.view("org-1")).toMatchObject({ hasCredentials: false, usernameHint: null, status: "not_connected", setBy: null });
  });

  it("an unknown agency is 404", async () => {
    mocks.repo.findOrgName.mockResolvedValue(null);
    await expect(isellCredentialsService.view("nope")).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("save", () => {
  it("stores both encrypted with the v1: prefix, a hint, who and when, and clears the old session and error", async () => {
    const view = await isellCredentialsService.save("org-1", { username: " agency.user ", password: "right-password" }, owner, deps(vi.fn()));
    const patch = mocks.repo.upsert.mock.calls[0][1];
    expect(patch.usernameEnc.startsWith("v1:")).toBe(true);
    expect(patch.passwordEnc.startsWith("v1:")).toBe(true);
    expect(openSecret(patch.usernameEnc)).toBe("agency.user");
    expect(openSecret(patch.passwordEnc)).toBe("right-password");
    expect(patch).toMatchObject({ usernameHint: "ag***r", credentialsSetAt: NOW, credentialsSetBy: "user-1", sessionEnc: null, lastErrorCode: null, tradingNameSeen: null });
    expect(view.hasCredentials).toBe(true);
    expect(JSON.stringify(view)).not.toContain("right-password");
  });

  it("keeps the derived mode when the agency had no row yet, and never switches the mode itself", async () => {
    mocks.settings.resolve.mockResolvedValue({ ...resolved(null), mode: "byo_grok" });
    await isellCredentialsService.save("org-1", { username: "u", password: "p" }, owner, deps(vi.fn()));
    expect(mocks.repo.upsert.mock.calls[0][1].mode).toBe("byo_grok");
    mocks.settings.resolve.mockResolvedValue(resolved(row()));
    await isellCredentialsService.save("org-1", { username: "u", password: "p" }, owner, deps(vi.fn()));
    expect(mocks.repo.upsert.mock.calls[1][1].mode).toBeUndefined();
  });

  it("audits without any secret: activity log for the owner, plus the Super Admin audit for a Super Admin", async () => {
    await isellCredentialsService.save("org-1", { username: "agency.user", password: "right-password" }, owner, deps(vi.fn()));
    expect(mocks.record).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1", userId: "user-1" }), expect.objectContaining({ action: "isell.login.set" }));
    expect(mocks.audit).not.toHaveBeenCalled();
    await isellCredentialsService.save("org-1", { username: "agency.user", password: "right-password" }, platform, deps(vi.fn()));
    expect(mocks.audit).toHaveBeenCalledWith(platform.actor, "isell.login.set", "org-1", { replaced: false });
    const text = everythingRecorded();
    for (const secret of SECRETS) expect(text).not.toContain(secret);
  });

  it("refuses an empty or too long login", async () => {
    await expect(isellCredentialsService.save("org-1", { username: " ", password: "p" }, owner)).rejects.toMatchObject({ statusCode: 400 });
    await expect(isellCredentialsService.save("org-1", { username: "u", password: "" }, owner)).rejects.toMatchObject({ statusCode: 400 });
    await expect(isellCredentialsService.save("org-1", { username: "u", password: "x".repeat(51) }, owner)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
  });
});

describe("remove", () => {
  it("wipes the login and session, and disconnects a reader agency", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "connected" })));
    const view = await isellCredentialsService.remove("org-1", owner);
    expect(mocks.repo.upsert.mock.calls[0][1]).toMatchObject({ usernameEnc: null, passwordEnc: null, usernameHint: null, sessionEnc: null, platformStatus: "not_connected" });
    expect(view.hasCredentials).toBe(false);
    expect(mocks.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "isell.login.removed" }));
  });
  it("does nothing when there is no login", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(null));
    await isellCredentialsService.remove("org-1", owner);
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
  });
});

describe("testLogin", () => {
  it("needs a saved login", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(null));
    await expect(isellCredentialsService.testLogin("org-1", owner, deps(vi.fn()))).rejects.toMatchObject({ statusCode: 409 });
  });

  const CONFIRMED = { tradingNameExpected: "Test Travel Deals", tradingNameConfirmedAt: NOW };
  const passing = () => deps(vi.fn().mockResolvedValue({ tradingName: "Test Travel Deals" }));

  it("success: learns AND confirms the name at once (no Super Admin step), saves the session, switches a Grok agency to the reader as connected", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "byo_grok", modeExplicit: true })));
    const login = vi.fn().mockResolvedValue({ tradingName: "Test Travel Deals" });
    const out = await isellCredentialsService.testLogin("org-1", owner, deps(login));
    expect(login).toHaveBeenCalledWith("agency.user", "right-password");
    const patch = mocks.repo.upsert.mock.calls[0][1];
    expect(patch).toMatchObject({ mode: "reader", platformStatus: "connected", pausedReason: null, lastLoginOkAt: NOW, lastErrorCode: null, tradingNameSeen: "Test Travel Deals", tradingNameExpected: "Test Travel Deals", tradingNameConfirmedAt: NOW, tradingNameConfirmedBy: "user-1", connectedAt: NOW, connectedBy: "user-1" });
    expect(patch.sessionEnc).toBeUndefined();
    const [org, setAt, session] = mocks.repo.updateSessionIfUnchanged.mock.calls[0];
    expect(org).toBe("org-1");
    expect(setAt).toEqual(new Date("2026-12-20T10:00:00Z"));
    expect(JSON.parse(openSecret(session.sessionEnc))).toEqual({ sid: "s1" });
    expect(out).toMatchObject({ ok: true, errorCode: null, status: "connected" });
    expect(mocks.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "isell.login.tested", metadata: expect.objectContaining({ ok: true, switchedToReader: true, previousMode: "byo_grok" }) }));
  });

  it("a Super Admin's passing Test login confirms the name as the Super Admin", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "byo_grok" })));
    await isellCredentialsService.testLogin("org-1", platform, passing());
    expect(mocks.repo.upsert.mock.calls[0][1]).toMatchObject({ tradingNameConfirmedBy: "admin-1", platformStatus: "connected" });
  });

  it("the same confirmed name tested again keeps the original confirmation", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "connected", tradingNameExpected: "Test Travel Deals", tradingNameConfirmedAt: new Date("2026-12-21T00:00:00Z"), credentialsSetAt: new Date("2026-12-20T10:00:00Z") })));
    await isellCredentialsService.testLogin("org-1", owner, passing());
    const patch = mocks.repo.upsert.mock.calls[0][1];
    expect(patch.tradingNameConfirmedAt).toBeUndefined();
    expect(patch.platformStatus).toBe("connected");
  });

  it("a DIFFERENT name is accepted and re-confirmed when the login was changed since the last confirmation", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "connected", tradingNameExpected: "Old Agency", tradingNameConfirmedAt: new Date("2026-12-10T00:00:00Z"), credentialsSetAt: new Date("2026-12-20T10:00:00Z") })));
    const out = await isellCredentialsService.testLogin("org-1", owner, passing());
    expect(out.ok).toBe(true);
    expect(mocks.repo.upsert.mock.calls[0][1]).toMatchObject({ tradingNameExpected: "Test Travel Deals", tradingNameSeen: "Test Travel Deals", tradingNameConfirmedAt: NOW, tradingNameConfirmedBy: "user-1" });
  });

  it("a different name with the SAME login as when it was confirmed is wrong_agency", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "connected", tradingNameExpected: "Old Agency", tradingNameConfirmedAt: new Date("2026-12-21T00:00:00Z"), credentialsSetAt: new Date("2026-12-20T10:00:00Z") })));
    const out = await isellCredentialsService.testLogin("org-1", owner, passing());
    expect(out).toMatchObject({ ok: false, errorCode: "wrong_agency" });
    expect(mocks.settings.pause).toHaveBeenCalledWith("org-1", "wrong_agency", expect.anything(), NOW, expect.anything());
  });

  it("a legacy agency waiting for confirmation connects with its next passing Test login", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "awaiting_confirm", tradingNameExpected: "Test Travel Deals", tradingNameConfirmedAt: null })));
    const out = await isellCredentialsService.testLogin("org-1", owner, passing());
    expect(mocks.repo.upsert.mock.calls[0][1]).toMatchObject({ platformStatus: "connected", tradingNameConfirmedAt: NOW });
    expect(out.status).toBe("connected");
  });

  it("clears only owner-fixable pauses (bad_login, locked, wrong_agency); site_changed, captcha and needs_mfa stay paused", async () => {
    for (const reason of ["bad_login", "locked", "wrong_agency"]) {
      mocks.repo.upsert.mockClear();
      mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "paused", pausedReason: reason as never, ...CONFIRMED })));
      await isellCredentialsService.testLogin("org-1", owner, passing());
      expect(mocks.repo.upsert.mock.calls[0][1], reason).toMatchObject({ platformStatus: "connected", pausedReason: null });
    }
    for (const reason of ["site_changed", "captcha", "needs_mfa"]) {
      mocks.repo.upsert.mockClear();
      mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "paused", pausedReason: reason as never, ...CONFIRMED })));
      const out = await isellCredentialsService.testLogin("org-1", owner, passing());
      const patch = mocks.repo.upsert.mock.calls[0][1];
      expect(patch.platformStatus, reason).toBeUndefined();
      expect(patch.pausedReason, reason).toBeUndefined();
      expect(out.ok).toBe(true);
    }
  });

  it("never switches an agency a Super Admin set to off, nor one whose plan lacks iSell: the login is only verified", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "off", modeExplicit: true })));
    await isellCredentialsService.testLogin("org-1", owner, passing());
    expect(mocks.repo.upsert.mock.calls[0][1].mode).toBeUndefined();
    expect(mocks.repo.upsert.mock.calls[0][1].platformStatus).toBeUndefined();
    mocks.repo.upsert.mockClear();
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "byo_grok", modeExplicit: true })));
    mocks.settings.planAllows.mockResolvedValue(false);
    await isellCredentialsService.testLogin("org-1", owner, passing());
    expect(mocks.repo.upsert.mock.calls[0][1].mode).toBeUndefined();
  });

  it("an agency whose 'off' was only derived (no Super Admin choice) still moves to the reader", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "off", modeExplicit: false })));
    await isellCredentialsService.testLogin("org-1", owner, passing());
    expect(mocks.repo.upsert.mock.calls[0][1].mode).toBe("reader");
  });

  it("a login that cannot be decrypted is a normal credentials_unreadable failure (no 500), and pauses a reader agency as a bad login", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "connected", usernameEnc: "v1:garbage" })));
    const out = await isellCredentialsService.testLogin("org-1", owner, { now: () => NOW, createClient: () => ({ login: async () => ({ tradingName: "x" }), exportCookies: () => ({}) }) as unknown as IsellClient });
    expect(out).toMatchObject({ ok: false, errorCode: "credentials_unreadable" });
    expect(mocks.settings.pause).toHaveBeenCalledWith("org-1", "bad_login", { kind: "reader", userId: "user-1" }, NOW, { errorCode: "credentials_unreadable" });
  });

  it("another agency's login (trading name differs) fails as wrong_agency and never switches the mode", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "byo_grok", tradingNameExpected: "Test Travel Deals", tradingNameConfirmedAt: NOW })));
    const out = await isellCredentialsService.testLogin("org-1", owner, deps(vi.fn().mockResolvedValue({ tradingName: "Other Agency" })));
    expect(out).toMatchObject({ ok: false, errorCode: "wrong_agency" });
    expect(mocks.repo.upsert.mock.calls[0][1].mode).toBeUndefined();
    expect(mocks.settings.pause).not.toHaveBeenCalled();
  });

  it("a missing trading name is site_changed", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row()));
    expect(await isellCredentialsService.testLogin("org-1", owner, deps(vi.fn().mockResolvedValue({ tradingName: null })))).toMatchObject({ ok: false, errorCode: "site_changed" });
  });

  it.each([
    ["bad_login", "bad_login"],
    ["needs_mfa", "needs_mfa"],
    ["captcha", "captcha"],
    ["locked", "locked"],
  ] as const)("failure %s pauses an agency already on the reader with that reason", async (code, reason) => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "connected" })));
    const out = await isellCredentialsService.testLogin("org-1", owner, deps(vi.fn().mockRejectedValue(new IsellReaderError(code))));
    expect(out).toMatchObject({ ok: false, errorCode: code });
    expect(mocks.settings.pause).toHaveBeenCalledWith("org-1", reason, { kind: "reader", userId: "user-1" }, NOW, { errorCode: code });
    expect(mocks.repo.upsert.mock.calls[0][1]).toMatchObject({ sessionEnc: null, lastErrorCode: code, lastErrorAt: NOW });
  });

  it("failure of an agency not on the reader yet records the error but pauses nothing and keeps its mode", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "byo_grok" })));
    const out = await isellCredentialsService.testLogin("org-1", owner, deps(vi.fn().mockRejectedValue(new IsellReaderError("bad_login"))));
    expect(out.ok).toBe(false);
    expect(mocks.settings.pause).not.toHaveBeenCalled();
    expect(mocks.repo.upsert.mock.calls[0][1].mode).toBeUndefined();
  });

  it("a transient failure (network, timeout) never pauses", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "connected" })));
    await isellCredentialsService.testLogin("org-1", owner, deps(vi.fn().mockRejectedValue(new IsellReaderError("timeout"))));
    expect(mocks.settings.pause).not.toHaveBeenCalled();
  });

  it("an unexpected error is not swallowed", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row()));
    await expect(isellCredentialsService.testLogin("org-1", owner, deps(vi.fn().mockRejectedValue(new Error("boom"))))).rejects.toThrow("boom");
  });

  it("no secret ever reaches the audit or the activity log", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row()));
    await isellCredentialsService.testLogin("org-1", platform, deps(vi.fn().mockResolvedValue({ tradingName: "Test Travel Deals" })));
    await isellCredentialsService.testLogin("org-1", platform, deps(vi.fn().mockRejectedValue(new IsellReaderError("bad_login"))));
    const text = everythingRecorded();
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(text).not.toContain("v1:");
  });
});

describe("confirmTradingName", () => {
  it("needs a trading name seen first", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    await expect(isellCredentialsService.confirmTradingName("org-1", platform, deps(vi.fn()))).rejects.toMatchObject({ statusCode: 409 });
  });
  it("confirms, with who and when, and audits; a reader agency waiting for it becomes connected", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "reader", platformStatus: "awaiting_confirm", tradingNameExpected: "Test Travel Deals" }));
    const view = await isellCredentialsService.confirmTradingName("org-1", platform, deps(vi.fn()));
    expect(mocks.repo.upsert.mock.calls[0][1]).toMatchObject({ tradingNameConfirmedAt: NOW, tradingNameConfirmedBy: "admin-1", platformStatus: "connected", connectedAt: NOW });
    expect(view).toBeDefined();
    expect(mocks.audit).toHaveBeenCalledWith(platform.actor, "isell.trading_name.confirmed", "org-1", { tradingName: "Test Travel Deals", connected: true });
  });

  it("confirming an agency that is not waiting changes no status", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "byo_grok", tradingNameExpected: "Test Travel Deals" }));
    await isellCredentialsService.confirmTradingName("org-1", platform, deps(vi.fn()));
    expect(mocks.repo.upsert.mock.calls[0][1].platformStatus).toBeUndefined();
  });
  it("is idempotent", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row({ tradingNameExpected: "X", tradingNameConfirmedAt: NOW }));
    await isellCredentialsService.confirmTradingName("org-1", platform, deps(vi.fn()));
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
  });
});

describe("an unconfirmed learnt trading name belongs to the login that was seen", () => {
  it("save() forgets an unconfirmed expected name (and a waiting reader goes back to not connected), keeps a confirmed one", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "awaiting_confirm", tradingNameExpected: "Test Travel Deals" })));
    await isellCredentialsService.save("org-1", { username: "u", password: "p" }, owner, deps(vi.fn()));
    expect(mocks.repo.upsert.mock.calls[0][1]).toMatchObject({ tradingNameExpected: null, platformStatus: "not_connected" });
    mocks.repo.upsert.mockClear();
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "connected", tradingNameExpected: "Test Travel Deals", tradingNameConfirmedAt: NOW })));
    await isellCredentialsService.save("org-1", { username: "u", password: "p" }, owner, deps(vi.fn()));
    expect(mocks.repo.upsert.mock.calls[0][1].tradingNameExpected).toBeUndefined();
  });

  it("remove() forgets an unconfirmed expected name", async () => {
    mocks.settings.resolve.mockResolvedValue(resolved(row({ mode: "reader", platformStatus: "awaiting_confirm", tradingNameExpected: "Test Travel Deals" })));
    await isellCredentialsService.remove("org-1", owner);
    expect(mocks.repo.upsert.mock.calls[0][1]).toMatchObject({ tradingNameExpected: null, platformStatus: "not_connected" });
  });
});

describe("resetTradingName (Super Admin)", () => {
  it("clears the name and its confirmation, sends a reader agency back to not connected, and audits", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "reader", platformStatus: "connected", tradingNameSeen: "Test Travel Deals", tradingNameExpected: "Test Travel Deals", tradingNameConfirmedAt: NOW }));
    await isellCredentialsService.resetTradingName("org-1", platform);
    expect(mocks.repo.upsert.mock.calls[0][1]).toMatchObject({ tradingNameExpected: null, tradingNameSeen: null, tradingNameConfirmedAt: null, tradingNameConfirmedBy: null, platformStatus: "not_connected" });
    expect(mocks.audit).toHaveBeenCalledWith(platform.actor, "isell.trading_name.reset", "org-1", { hadConfirmed: true });
  });
  it("is refused for an owner", async () => {
    await expect(isellCredentialsService.resetTradingName("org-1", owner)).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
  });
  it("does nothing when no name was ever learnt", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    await isellCredentialsService.resetTradingName("org-1", platform);
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
  });
});
