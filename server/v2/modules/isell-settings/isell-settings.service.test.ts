import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  repo: {
    findByOrg: vi.fn(),
    findByVaultLabel: vi.fn(),
    findLabelOwnerOtherThan: vi.fn(),
    upsert: vi.fn(),
    findOrgName: vi.fn(),
    hasRecentPausedNotice: vi.fn(),
    findPlanFeatures: vi.fn(),
    listOwnerUserIds: vi.fn(),
    listPlatformAdminUserIds: vi.fn(),
  },
  checks: { countReceivedOnDay: vi.fn(), latestCheckedAtForOrg: vi.fn() },
  requests: { isGrokSetUp: vi.fn(), countsForOrg: vi.fn() },
  notify: vi.fn(),
  record: vi.fn(),
  audit: vi.fn(),
  botAudit: vi.fn(),
}));
vi.mock("./isell-settings.repository", () => ({ isellSettingsRepository: mocks.repo }));
vi.mock("../isell-check/isell-check.repository", () => ({ isellCheckRepository: mocks.checks }));
vi.mock("../isell-check/isell-check-request.repository", () => ({ isellCheckRequestRepository: mocks.requests }));
vi.mock("../notification/notification.service", () => ({ notificationService: { create: mocks.notify } }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { record: mocks.record } }));
vi.mock("../platform-admin/platform-admin-audit.service", () => ({ recordPlatformAudit: mocks.audit, recordPlatformBotAudit: mocks.botAudit }));

import type { RequestActor } from "../../utils/request-actor";
import type { Scope } from "../../utils/scope";
import { isellSettingsService } from "./isell-settings.service";

const NOW = new Date("2026-12-18T10:00:00Z");
const actor: RequestActor = { userId: "admin-1", ipAddress: null, userAgent: null, impersonating: false };
const scope = (over: Partial<Scope> = {}): Scope => ({ orgId: "org-1", userId: "u1", orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null, branchType: null, ownsHomeworkerBranch: false, ...over }) as Scope;

const row = (over: Record<string, unknown> = {}) => ({
  orgId: "org-1",
  mode: "platform",
  modeExplicit: true,
  platformStatus: "connected",
  vaultLabel: "iSell - Acme",
  pausedReason: null,
  pausedAt: null,
  connectedAt: new Date("2026-12-10T09:00:00Z"),
  connectedBy: "admin-1",
  dailyCap: 200,
  createdAt: NOW,
  updatedAt: NOW,
  updatedBy: "admin-1",
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.repo.findOrgName.mockResolvedValue({ name: "Acme Travel", isActive: true });
  mocks.repo.hasRecentPausedNotice.mockResolvedValue(false);
  mocks.botAudit.mockResolvedValue(undefined);
  mocks.repo.findByOrg.mockResolvedValue(null);
  mocks.repo.findPlanFeatures.mockResolvedValue({});
  mocks.repo.upsert.mockResolvedValue(row());
  mocks.repo.findLabelOwnerOtherThan.mockResolvedValue(null);
  mocks.repo.listOwnerUserIds.mockResolvedValue(["owner-1", "owner-2"]);
  mocks.repo.listPlatformAdminUserIds.mockResolvedValue(["sa-1"]);
  mocks.requests.isGrokSetUp.mockResolvedValue(false);
  mocks.requests.countsForOrg.mockResolvedValue({ pending: 2, noReply: 1 });
  mocks.checks.countReceivedOnDay.mockResolvedValue(new Map([["org-1", 5]]));
  mocks.checks.latestCheckedAtForOrg.mockResolvedValue(new Date("2026-12-17T10:00:00Z"));
  mocks.notify.mockResolvedValue({});
  mocks.audit.mockResolvedValue(undefined);
});

describe("the default mode (no saved row) is derived at read time, never written", () => {
  it("an agency with its own Grok set up is byo_grok, one without is off", async () => {
    mocks.requests.isGrokSetUp.mockResolvedValue(true);
    expect(await isellSettingsService.resolve("org-1")).toMatchObject({ mode: "byo_grok", explicit: false });
    mocks.requests.isGrokSetUp.mockResolvedValue(false);
    expect(await isellSettingsService.resolve("org-1")).toMatchObject({ mode: "off", explicit: false });
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
  });

  it("a saved row wins over the derived default", async () => {
    mocks.requests.isGrokSetUp.mockResolvedValue(true);
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "platform", modeExplicit: true }));
    expect(await isellSettingsService.resolve("org-1")).toMatchObject({ mode: "platform", explicit: true });
  });

  it("a row created by saving a login (mode off, not chosen by a Super Admin) is NOT an explicit off", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "off", modeExplicit: false }));
    expect(await isellSettingsService.resolve("org-1")).toMatchObject({ mode: "off", explicit: false });
  });

  it("the first write for an agency with no row carries the derived mode, so a label change cannot switch its Grok off", async () => {
    mocks.requests.isGrokSetUp.mockResolvedValue(true);
    await isellSettingsService.update("org-1", { dailyCap: 50 }, actor);
    expect(mocks.repo.upsert).toHaveBeenCalledWith("org-1", expect.objectContaining({ mode: "byo_grok", dailyCap: 50 }));
  });
});

describe("requestState / requestBlock: why 'Check iSell now' is blocked", () => {
  it("an agency still on the platform bot or its own Grok Bot is told to save its iSell login (checks pause until then)", async () => {
    for (const mode of ["platform", "byo_grok"]) {
      mocks.repo.findByOrg.mockResolvedValue(row({ mode }));
      expect(await isellSettingsService.requestBlock("org-1")).toEqual({ code: "ISELL_LOGIN_NEEDED", message: "Save your iSell login on Integrations to switch on iSell checks" });
    }
  });

  it("no saved row (derived mode) asks for the login too; a Super Admin's explicit off says it is switched off", async () => {
    mocks.repo.findByOrg.mockResolvedValue(null);
    expect((await isellSettingsService.requestBlock("org-1"))?.code).toBe("ISELL_LOGIN_NEEDED");
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "off", modeExplicit: true }));
    expect((await isellSettingsService.requestBlock("org-1"))?.code).toBe("ISELL_OFF");
  });

  it("a plan that switches the feature off blocks every mode", async () => {
    mocks.repo.findPlanFeatures.mockResolvedValue({ isellCheck: false });
    expect(await isellSettingsService.requestBlock("org-1")).toEqual({ code: "ISELL_PLAN_DISABLED", message: expect.stringContaining("plan") });
  });

  it("a plan with no switch (missing key, or no features at all) allows it", async () => {
    mocks.repo.findPlanFeatures.mockResolvedValue(null);
    expect(await isellSettingsService.planAllows("org-1")).toBe(true);
    mocks.repo.findPlanFeatures.mockResolvedValue({ somethingElse: true });
    expect(await isellSettingsService.planAllows("org-1")).toBe(true);
  });
});

describe("platformReadiness (the gate of submit_platform_checks)", () => {
  it("is ready only for a connected platform agency on a plan with the feature", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    expect(await isellSettingsService.platformReadiness("org-1")).toBe("ready");
    mocks.repo.findByOrg.mockResolvedValue(row({ platformStatus: "paused" }));
    expect(await isellSettingsService.platformReadiness("org-1")).toBe("paused");
    mocks.repo.findByOrg.mockResolvedValue(row({ platformStatus: "not_connected" }));
    expect(await isellSettingsService.platformReadiness("org-1")).toBe("not_connected");
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "byo_grok" }));
    expect(await isellSettingsService.platformReadiness("org-1")).toBe("not_platform");
    mocks.repo.findByOrg.mockResolvedValue(row());
    mocks.repo.findPlanFeatures.mockResolvedValue({ isellCheck: false });
    expect(await isellSettingsService.platformReadiness("org-1")).toBe("plan_disabled");
  });
});

describe("owner view: read only, no secrets", () => {
  it("platform: status, since, cap, today's count and last check, with no vault label or token", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    const v = await isellSettingsService.ownerView(scope(), NOW);
    expect(v).toEqual({
      mode: "platform",
      explicit: true,
      ownGrokSetUp: false,
      platform: { status: "connected", connectedAt: "2026-12-10T09:00:00.000Z", pausedReason: null, pausedAt: null, dailyCap: 200, checksToday: 5, lastCheckAt: "2026-12-17T10:00:00.000Z" },
    });
    expect(JSON.stringify(v)).not.toContain("iSell - Acme");
  });

  it("paused shows the reason; byo/off carry no platform block; the default says explicit false", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row({ platformStatus: "paused", pausedReason: "captcha", pausedAt: new Date("2026-12-18T09:00:00Z") }));
    expect((await isellSettingsService.ownerView(scope(), NOW)).platform).toMatchObject({ status: "paused", pausedReason: "captcha" });
    mocks.repo.findByOrg.mockResolvedValue(null);
    expect(await isellSettingsService.ownerView(scope(), NOW)).toEqual({ mode: "off", explicit: false, ownGrokSetUp: false, platform: null });
  });

  it("fails closed without an agency", async () => {
    await expect(isellSettingsService.ownerView(scope({ orgId: "" }), NOW)).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("Super Admin changes (all audited)", () => {
  it("setMode saves the mode with the acting admin and audits from/to", async () => {
    mocks.repo.findByOrg.mockResolvedValueOnce(null).mockResolvedValue(row());
    await isellSettingsService.setMode("org-1", "platform", actor);
    expect(mocks.repo.upsert).toHaveBeenCalledWith("org-1", { mode: "platform", modeExplicit: true, updatedBy: "admin-1" });
    expect(mocks.audit).toHaveBeenCalledWith(actor, "isell.mode.set", "org-1", { from: "off", to: "platform" });
  });

  it("an unknown agency is a 404 and nothing is written", async () => {
    mocks.repo.findOrgName.mockResolvedValue(null);
    await expect(isellSettingsService.setMode("nope", "platform", actor)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
  });

  it("the vault label is a trimmed name; another agency's label is a 409; changing it un-connects the agency", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    mocks.repo.findLabelOwnerOtherThan.mockResolvedValueOnce({ orgId: "org-2" });
    await expect(isellSettingsService.update("org-1", { vaultLabel: "iSell - Other" }, actor)).rejects.toMatchObject({ statusCode: 409 });
    await isellSettingsService.update("org-1", { vaultLabel: "  iSell - New  " }, actor);
    expect(mocks.repo.upsert).toHaveBeenCalledWith("org-1", expect.objectContaining({ vaultLabel: "iSell - New", platformStatus: "not_connected", connectedAt: null }));
    expect(mocks.audit).toHaveBeenCalledWith(actor, "isell.settings.update", "org-1", expect.objectContaining({ disconnected: true }));
  });

  it("the daily cap must be a whole number from 1 to 1000", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    for (const bad of [0, -1, 1001, 2.5]) await expect(isellSettingsService.update("org-1", { dailyCap: bad }, actor)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
    await isellSettingsService.update("org-1", { dailyCap: 80 }, actor);
    expect(mocks.repo.upsert).toHaveBeenCalledWith("org-1", expect.objectContaining({ dailyCap: 80 }));
  });

  it("an unchanged value writes and audits nothing", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    await isellSettingsService.update("org-1", { vaultLabel: "iSell - Acme", dailyCap: 200 }, actor);
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("markConnected needs the platform mode and a vault label", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "byo_grok" }));
    await expect(isellSettingsService.markConnected("org-1", actor, NOW)).rejects.toMatchObject({ statusCode: 409 });
    mocks.repo.findByOrg.mockResolvedValue(row({ platformStatus: "not_connected", vaultLabel: null }));
    await expect(isellSettingsService.markConnected("org-1", actor, NOW)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
    mocks.repo.findByOrg.mockResolvedValue(row({ platformStatus: "not_connected" }));
    await isellSettingsService.markConnected("org-1", actor, NOW);
    expect(mocks.repo.upsert).toHaveBeenCalledWith("org-1", expect.objectContaining({ platformStatus: "connected", connectedAt: NOW, connectedBy: "admin-1" }));
    expect(mocks.audit).toHaveBeenCalledWith(actor, "isell.connect", "org-1", expect.anything());
  });

  it("resume only works on a paused agency and clears the reason", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    await expect(isellSettingsService.resume("org-1", actor)).rejects.toMatchObject({ statusCode: 409 });
    mocks.repo.findByOrg.mockResolvedValue(row({ platformStatus: "paused", pausedReason: "needs_mfa", pausedAt: NOW }));
    await isellSettingsService.resume("org-1", actor);
    expect(mocks.repo.upsert).toHaveBeenCalledWith("org-1", expect.objectContaining({ platformStatus: "connected", pausedReason: null, pausedAt: null }));
    expect(mocks.audit).toHaveBeenCalledWith(actor, "isell.resume", "org-1", { reason: "needs_mfa" });
  });
});

describe("pause: pauses, logs and tells the owners and the Super Admins", () => {
  it("a bot report pauses the agency, notifies every owner and Super Admin and writes the agency's log (no secrets)", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    await isellSettingsService.pause("org-1", "needs_mfa", { kind: "bot", tokenId: "ptok-1" }, NOW, { problem: "needs_mfa" });
    expect(mocks.repo.upsert).toHaveBeenCalledWith("org-1", expect.objectContaining({ platformStatus: "paused", pausedReason: "needs_mfa", pausedAt: NOW, updatedBy: null }));
    const recipients = mocks.notify.mock.calls.map((c) => c[0].userId).sort();
    expect(recipients).toEqual(["owner-1", "owner-2", "sa-1"]);
    const ownerNote = mocks.notify.mock.calls.find((c) => c[0].userId === "owner-1")?.[0];
    expect(ownerNote).toMatchObject({ type: "isell_paused", link: "/agency/integrations" });
    expect(ownerNote.message).toContain("Travana needs a login code");
    const adminNote = mocks.notify.mock.calls.find((c) => c[0].userId === "sa-1")?.[0];
    expect(adminNote.link).toBe("/platform-admin/organizations/org-1");
    expect(mocks.record).toHaveBeenCalledWith({ orgId: "org-1", userId: null }, expect.objectContaining({ action: "isell.platform.paused" }));
    expect(JSON.stringify([mocks.notify.mock.calls, mocks.record.mock.calls])).not.toMatch(/password|secret|trv_/i);
  });

  it("a notification that fails never undoes the pause", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    mocks.notify.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(isellSettingsService.pause("org-1", "captcha", { kind: "bot", tokenId: "t" }, NOW)).resolves.toBeUndefined();
    expect(mocks.repo.upsert).toHaveBeenCalled();
  });

  it("a Super Admin pause is audited with the actor; pausing for the same reason twice tells nobody again", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    await isellSettingsService.pauseByAdmin("org-1", "bad_login", actor);
    expect(mocks.audit).toHaveBeenCalledWith(actor, "isell.pause", "org-1", expect.objectContaining({ reason: "bad_login", by: "admin" }));
    mocks.notify.mockClear();
    mocks.repo.findByOrg.mockResolvedValue(row({ platformStatus: "paused", pausedReason: "bad_login", pausedAt: NOW }));
    await isellSettingsService.pause("org-1", "bad_login", { kind: "bot", tokenId: "t" }, NOW);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("an agency that is not on the platform mode, or not connected, cannot be paused", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "byo_grok" }));
    await expect(isellSettingsService.pause("org-1", "captcha", { kind: "bot", tokenId: "t" }, NOW)).rejects.toMatchObject({ statusCode: 409 });
    mocks.repo.findByOrg.mockResolvedValue(row({ platformStatus: "not_connected" }));
    await expect(isellSettingsService.pause("org-1", "captcha", { kind: "bot", tokenId: "t" }, NOW)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});

describe("review fixes", () => {
  it("a suspended agency is 'suspended' (the platform bot never writes for it)", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    mocks.repo.findOrgName.mockResolvedValue({ name: "Acme Travel", isActive: false });
    expect(await isellSettingsService.platformReadiness("org-1")).toBe("suspended");
  });

  it("the agency's own token is refused unless the mode is the agency's own Grok Bot and the plan has the feature (nothing is revoked)", async () => {
    mocks.requests.isGrokSetUp.mockResolvedValue(true);
    await expect(isellSettingsService.assertOwnGrokAllowed("org-1")).resolves.toBeUndefined(); // no row: byo_grok by default
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "byo_grok" }));
    await expect(isellSettingsService.assertOwnGrokAllowed("org-1")).resolves.toBeUndefined();
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "platform" }));
    await expect(isellSettingsService.assertOwnGrokAllowed("org-1")).rejects.toMatchObject({ statusCode: 403, code: "ISELL_MANAGED_BY_TRAVANA" });
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "reader" }));
    await expect(isellSettingsService.assertOwnGrokAllowed("org-1")).rejects.toMatchObject({ statusCode: 403, code: "ISELL_MANAGED_BY_TRAVANA" });
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "off" }));
    await expect(isellSettingsService.assertOwnGrokAllowed("org-1")).rejects.toMatchObject({ statusCode: 403, code: "ISELL_OFF" });
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "byo_grok" }));
    mocks.repo.findPlanFeatures.mockResolvedValue({ isellCheck: false });
    await expect(isellSettingsService.assertOwnGrokAllowed("org-1")).rejects.toMatchObject({ statusCode: 403, code: "ISELL_PLAN_DISABLED" });
  });

  it("the owner view says whether the agency still has its own (now inactive) Grok set-up", async () => {
    mocks.requests.isGrokSetUp.mockResolvedValue(true);
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "platform" }));
    expect((await isellSettingsService.ownerView(scope(), NOW)).ownGrokSetUp).toBe(true);
  });

  it("leaving the platform mode forgets the connection (not connected, no pause, no connected-at); staying on it does not", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row({ platformStatus: "paused", pausedReason: "captcha", pausedAt: NOW }));
    await isellSettingsService.setMode("org-1", "off", actor);
    expect(mocks.repo.upsert).toHaveBeenCalledWith("org-1", { mode: "off", modeExplicit: true, updatedBy: "admin-1", platformStatus: "not_connected", pausedReason: null, pausedAt: null, connectedAt: null, connectedBy: null });
    expect(mocks.audit).toHaveBeenCalledWith(actor, "isell.mode.set", "org-1", { from: "platform", to: "off", connectionReset: true });
  });

  it("a vault label that another agency saved a moment earlier (unique index) is a 409, also when only the driver's cause carries the code", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    mocks.repo.upsert.mockRejectedValue(Object.assign(new Error("failed query"), { cause: { code: "23505" } }));
    await expect(isellSettingsService.update("org-1", { vaultLabel: "iSell - Clash" }, actor)).rejects.toMatchObject({ statusCode: 409, message: "Another agency already uses this vault label" });
    mocks.repo.upsert.mockRejectedValue(Object.assign(new Error("dup"), { code: "23505" }));
    await expect(isellSettingsService.update("org-1", { vaultLabel: "iSell - Clash" }, actor)).rejects.toMatchObject({ statusCode: 409 });
    mocks.repo.upsert.mockRejectedValue(new Error("db down"));
    await expect(isellSettingsService.update("org-1", { vaultLabel: "iSell - Clash" }, actor)).rejects.toThrow("db down");
  });

  it("a bot pause is audited with NO person (via the platform bot, naming its token) and the notices are sent once per 6 hours", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    await isellSettingsService.pause("org-1", "captcha", { kind: "bot", tokenId: "ptok-1" }, NOW, { problem: "captcha" });
    expect(mocks.botAudit).toHaveBeenCalledWith("isell.pause", "org-1", expect.objectContaining({ reason: "captcha", by: "bot", tokenId: "ptok-1" }));
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.notify).toHaveBeenCalledTimes(3);
    expect(mocks.repo.hasRecentPausedNotice).toHaveBeenCalledWith("owner-1", "iSell checks paused", expect.stringContaining("captcha"), new Date(NOW.getTime() - 6 * 3_600_000));
    // The same problem again (after a resume) within the window tells nobody twice.
    mocks.notify.mockClear();
    mocks.repo.hasRecentPausedNotice.mockResolvedValue(true);
    mocks.repo.findByOrg.mockResolvedValue(row());
    await isellSettingsService.pause("org-1", "captcha", { kind: "bot", tokenId: "ptok-1" }, NOW);
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.repo.upsert).toHaveBeenCalledTimes(2);
  });
});

describe("admin panel", () => {
  it("shows mode, status, label, cap, plan switch, job counts and the last check", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    mocks.repo.findPlanFeatures.mockResolvedValue({ isellCheck: false });
    const p = await isellSettingsService.adminPanel("org-1", NOW);
    expect(p).toMatchObject({ mode: "platform", platformStatus: "connected", vaultLabel: "iSell - Acme", dailyCap: 200, planAllows: false, jobs: { open: 2, noReply: 1, checksToday: 5 }, lastCheckAt: "2026-12-17T10:00:00.000Z" });
  });
});

describe("iSell reader mode (the agency's own login)", () => {
  const readerRow = (over: Record<string, unknown> = {}) => row({ mode: "reader", platformStatus: "connected", usernameEnc: "v1:u", passwordEnc: "v1:p", ...over });

  it("'Check iSell now' follows the connection status, like the platform mode", async () => {
    mocks.repo.findByOrg.mockResolvedValue(readerRow());
    expect((await isellSettingsService.requestState("org-1")).block).toBeNull();
    mocks.repo.findByOrg.mockResolvedValue(readerRow({ platformStatus: "paused", pausedReason: "site_changed" }));
    expect((await isellSettingsService.requestState("org-1")).block?.message).toContain("pages changed");
    mocks.repo.findByOrg.mockResolvedValue(readerRow({ platformStatus: "not_connected" }));
    expect((await isellSettingsService.requestState("org-1")).block?.code).toBe("ISELL_LOGIN_NEEDED");
    // No login saved at all, whatever the status says.
    mocks.repo.findByOrg.mockResolvedValue(readerRow({ usernameEnc: null, passwordEnc: null }));
    expect((await isellSettingsService.requestState("org-1")).block).toEqual({ code: "ISELL_LOGIN_NEEDED", message: "Save your iSell login on Integrations to switch on iSell checks" });
  });

  it("a reader agency can be paused (site_changed, locked) and the owners and Super Admins are told", async () => {
    mocks.repo.findByOrg.mockResolvedValue(readerRow());
    await isellSettingsService.pause("org-1", "site_changed", { kind: "reader", userId: null }, NOW);
    expect(mocks.repo.upsert).toHaveBeenCalledWith("org-1", expect.objectContaining({ platformStatus: "paused", pausedReason: "site_changed", updatedBy: null }));
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.notify).toHaveBeenCalledTimes(3);
  });

  it("the very first failed Test login (never connected) may pause a reader agency", async () => {
    mocks.repo.findByOrg.mockResolvedValue(readerRow({ platformStatus: "not_connected" }));
    await isellSettingsService.pause("org-1", "bad_login", { kind: "reader", userId: "u1" }, NOW);
    expect(mocks.repo.upsert).toHaveBeenCalledWith("org-1", expect.objectContaining({ platformStatus: "paused", pausedReason: "bad_login", updatedBy: "u1" }));
  });

  it("the bot still cannot pause a not-connected agency", async () => {
    mocks.repo.findByOrg.mockResolvedValue(readerRow({ platformStatus: "not_connected" }));
    await expect(isellSettingsService.pause("org-1", "bad_login", { kind: "bot", tokenId: "t" }, NOW)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("resume after bad_login / locked / wrong_agency needs a new login or a passing Test login", async () => {
    const pausedAt = new Date("2026-12-20T10:00:00Z");
    for (const reason of ["bad_login", "locked", "wrong_agency"]) {
      mocks.repo.findByOrg.mockResolvedValue(readerRow({ platformStatus: "paused", pausedReason: reason, pausedAt, credentialsSetAt: new Date("2026-12-19T10:00:00Z"), lastLoginOkAt: new Date("2026-12-19T10:00:00Z") }));
      await expect(isellSettingsService.resume("org-1", actor)).rejects.toMatchObject({ statusCode: 409 });
    }
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
    // A new login saved after the pause:
    mocks.repo.findByOrg.mockResolvedValue(readerRow({ platformStatus: "paused", pausedReason: "bad_login", pausedAt, credentialsSetAt: new Date("2026-12-20T11:00:00Z") }));
    await expect(isellSettingsService.resume("org-1", actor)).resolves.toBeDefined();
    // A Test login passed after the pause:
    mocks.repo.findByOrg.mockResolvedValue(readerRow({ platformStatus: "paused", pausedReason: "locked", pausedAt, lastLoginOkAt: new Date("2026-12-20T11:00:00Z") }));
    await expect(isellSettingsService.resume("org-1", actor)).resolves.toBeDefined();
  });

  it("other pauses (captcha, needs_mfa, site_changed) can be resumed by hand", async () => {
    for (const reason of ["captcha", "needs_mfa", "site_changed"]) {
      mocks.repo.findByOrg.mockResolvedValue(readerRow({ platformStatus: "paused", pausedReason: reason, pausedAt: NOW }));
      await expect(isellSettingsService.resume("org-1", actor)).resolves.toBeDefined();
    }
  });

  it("leaving the reader mode forgets the connection", async () => {
    mocks.repo.findByOrg.mockResolvedValue(readerRow());
    await isellSettingsService.setMode("org-1", "off", actor);
    expect(mocks.repo.upsert).toHaveBeenCalledWith("org-1", expect.objectContaining({ mode: "off", platformStatus: "not_connected", connectedAt: null }));
  });
});

describe("legacy awaiting_confirm (the Super Admin approval step no longer exists)", () => {
  it("'Check iSell now' is allowed once a trading name is known, and asks for Test login when it is not", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "reader", platformStatus: "awaiting_confirm", usernameEnc: "v1:u", passwordEnc: "v1:p", tradingNameExpected: "Test Travel Deals" }));
    expect((await isellSettingsService.requestState("org-1")).block).toBeNull();
    mocks.repo.findByOrg.mockResolvedValue(row({ mode: "reader", platformStatus: "awaiting_confirm", usernameEnc: "v1:u", passwordEnc: "v1:p", tradingNameExpected: null }));
    expect((await isellSettingsService.requestState("org-1")).block).not.toBeNull();
  });
});
