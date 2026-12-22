import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  repo: { find: vi.fn(), upsert: vi.fn(), recordTrigger: vi.fn(), recordTestOutcome: vi.fn(), claimWake: vi.fn() },
  requests: { countPlatformOpen: vi.fn(), countPlatformOpenSince: vi.fn() },
  audit: vi.fn(),
  assertPublicHttpUrl: vi.fn(),
}));
vi.mock("./grok-routine-platform.repository", () => ({ grokRoutinePlatformRepository: mocks.repo }));
vi.mock("../isell-check/isell-check-request.repository", () => ({ isellCheckRequestRepository: mocks.requests }));
vi.mock("../platform-admin/platform-admin-audit.service", () => ({ recordPlatformAudit: mocks.audit }));
vi.mock("../../utils/safe-fetch-url", () => ({ assertPublicHttpUrl: mocks.assertPublicHttpUrl, createPublicOnlyAgents: () => ({}) }));
// The agency routine service imports the iSell check service (for counts): not needed here.
vi.mock("../isell-check/isell-check.service", () => ({ isellCheckService: {} }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: vi.fn() } }));

import { createHmac } from "node:crypto";
import { encrypt } from "../../utils/encryption";
import type { RequestActor } from "../../utils/request-actor";
import { grokRoutinePlatformService } from "./grok-routine-platform.service";

const NOW = new Date("2026-12-18T10:00:00Z");
const actor: RequestActor = { userId: "admin-1", ipAddress: null, userAgent: null, impersonating: false };
const URL_ = "https://api2.cursor.sh/automations/webhook/abc123";
const KEY = "a-long-webhook-key-123456";
const original = process.env.EMAIL_ENCRYPTION_KEY;

function saved(over: Record<string, unknown> = {}) {
  return { key: "isell", webhookUrl: encrypt(URL_), encryptedSecret: encrypt(KEY), enabled: true, lastTriggeredAt: null, lastStatus: null, lastError: null, ...over };
}

beforeEach(() => {
  process.env.EMAIL_ENCRYPTION_KEY = "unit-test-secret";
  vi.resetAllMocks();
  mocks.assertPublicHttpUrl.mockResolvedValue(undefined);
  mocks.repo.find.mockResolvedValue(saved());
  mocks.repo.recordTrigger.mockResolvedValue(undefined);
  mocks.repo.claimWake.mockResolvedValue(true);
  mocks.repo.upsert.mockResolvedValue(saved());
  mocks.requests.countPlatformOpen.mockResolvedValue(4);
  mocks.audit.mockResolvedValue(undefined);
});

describe("dispatch: ONE signed platform call carrying a count only", () => {
  it("posts {date, pending} with the Bearer key, X-Hub-Signature-256 and the timestamped signature", async () => {
    const sender = vi.fn().mockResolvedValue({ status: 200 });
    const out = await grokRoutinePlatformService.dispatch(4, { manual: false }, sender, NOW);
    expect(out).toEqual({ status: "sent", error: null });
    const req = sender.mock.calls[0][0] as { url: string; body: string; headers: Record<string, string> };
    expect(req.url).toBe(URL_);
    expect(JSON.parse(req.body)).toEqual({ date: "2026-12-18", pending: 4 });
    expect(req.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(req.headers["X-Hub-Signature-256"]).toBe(`sha256=${createHmac("sha256", KEY).update(req.body).digest("hex")}`);
    expect(req.headers["X-Travana-Signature"]).toBe(createHmac("sha256", KEY).update(`${req.headers["X-Travana-Timestamp"]}.${req.body}`).digest("hex"));
    // Stamped with the app clock passed in (the same one claimWake uses), not the database's now().
    expect(mocks.repo.recordTrigger).toHaveBeenCalledWith("sent", null, NOW);
  });

  it("the body has no HAY reference, no agency and no name: a count only", async () => {
    const sender = vi.fn().mockResolvedValue({ status: 200 });
    await grokRoutinePlatformService.dispatch(2, { manual: false }, sender, NOW);
    expect(Object.keys(JSON.parse((sender.mock.calls[0][0] as { body: string }).body)).sort()).toEqual(["date", "pending"]);
  });

  it("not configured or switched off sends nothing", async () => {
    const sender = vi.fn();
    mocks.repo.find.mockResolvedValue(null);
    expect(await grokRoutinePlatformService.dispatch(1, { manual: false }, sender, NOW)).toEqual({ status: "not_configured", error: null });
    mocks.repo.find.mockResolvedValue(saved({ enabled: false }));
    expect((await grokRoutinePlatformService.dispatch(1, { manual: false }, sender, NOW)).status).toBe("not_configured");
    expect(sender).not.toHaveBeenCalled();
  });

  it("a manual wake is debounced to once per 2 minutes platform wide: a lost claim sends nothing", async () => {
    const sender = vi.fn().mockResolvedValue({ status: 200 });
    mocks.repo.claimWake.mockResolvedValue(false);
    // Inside the window: nothing sent, nothing recorded, "queued" (the sweeper sends it), never "not_configured".
    expect((await grokRoutinePlatformService.dispatch(1, { manual: true }, sender, NOW)).status).toBe("queued");
    expect(mocks.repo.recordTrigger).not.toHaveBeenCalled();
    expect(sender).not.toHaveBeenCalled();
    expect(mocks.repo.claimWake).toHaveBeenCalledWith(NOW, new Date(NOW.getTime() - 2 * 60_000));
    mocks.repo.claimWake.mockResolvedValue(true);
    expect((await grokRoutinePlatformService.dispatch(1, { manual: true }, sender, NOW)).status).toBe("sent");
  });

  it("a staff press that is the only check waiting wakes the bot at once, skipping the 2-minute window", async () => {
    const sender = vi.fn().mockResolvedValue({ status: 200 });
    mocks.repo.claimWake.mockResolvedValue(false);
    // pending 1 = only the pressed request: no claim, sent straight away and stamped (so the sweeper does not resend it).
    expect((await grokRoutinePlatformService.dispatch(1, { manual: true, immediateWhenAlone: true }, sender, NOW)).status).toBe("sent");
    expect(mocks.repo.claimWake).not.toHaveBeenCalled();
    expect(sender).toHaveBeenCalledOnce();
    expect(mocks.repo.recordTrigger).toHaveBeenCalledWith("sent", null, NOW);
  });

  it("a staff press while other checks are waiting stays inside the 2-minute window", async () => {
    const sender = vi.fn().mockResolvedValue({ status: 200 });
    mocks.repo.claimWake.mockResolvedValue(false);
    expect((await grokRoutinePlatformService.dispatch(3, { manual: true, immediateWhenAlone: true }, sender, NOW)).status).toBe("queued");
    expect(mocks.repo.claimWake).toHaveBeenCalledWith(NOW, new Date(NOW.getTime() - 2 * 60_000));
    expect(sender).not.toHaveBeenCalled();
  });

  it("the daily run is never debounced", async () => {
    const sender = vi.fn().mockResolvedValue({ status: 200 });
    await grokRoutinePlatformService.dispatch(1, { manual: false }, sender, NOW);
    expect(mocks.repo.claimWake).not.toHaveBeenCalled();
  });

  it("applies the same SSRF guard: a non-https or private address is a recorded failure, never a request", async () => {
    mocks.repo.find.mockResolvedValue(saved({ webhookUrl: encrypt("http://169.254.169.254/latest") }));
    const sender = vi.fn();
    const out = await grokRoutinePlatformService.dispatch(1, { manual: false }, sender, NOW);
    expect(out.status).toBe("failed");
    expect(sender).not.toHaveBeenCalled();
    mocks.repo.find.mockResolvedValue(saved({ webhookUrl: encrypt("https://example.com:8443/x") }));
    expect((await grokRoutinePlatformService.dispatch(1, { manual: false }, sender, NOW)).status).toBe("failed");
    mocks.repo.find.mockResolvedValue(saved());
    mocks.assertPublicHttpUrl.mockRejectedValue(new Error("private address"));
    expect((await grokRoutinePlatformService.dispatch(1, { manual: false }, sender, NOW)).status).toBe("failed");
    expect(sender).not.toHaveBeenCalled();
  });

  it("a non-2xx answer is failed, without the key or the address in the stored error", async () => {
    const out = await grokRoutinePlatformService.dispatch(1, { manual: false }, vi.fn().mockResolvedValue({ status: 401 }), NOW);
    expect(out).toEqual({ status: "failed", error: "Grok answered HTTP 401" });
    expect(JSON.stringify(mocks.repo.recordTrigger.mock.calls)).not.toContain(KEY);
  });
});

describe("wakeIfWaiting: the trailing edge of the debounce", () => {
  it("wakes the bot (with the waiting count) when a request was created after the bot was last woken", async () => {
    const lastWoken = new Date("2026-12-18T09:59:00Z");
    mocks.repo.find.mockResolvedValue(saved({ lastTriggeredAt: lastWoken }));
    mocks.requests.countPlatformOpenSince.mockResolvedValue(1);
    mocks.requests.countPlatformOpen.mockResolvedValue(5);
    const sender = vi.fn().mockResolvedValue({ status: 200 });
    expect(await grokRoutinePlatformService.wakeIfWaiting(sender, NOW)).toBe("sent");
    expect(mocks.requests.countPlatformOpenSince).toHaveBeenCalledWith("2026-12-18", lastWoken);
    expect(JSON.parse((sender.mock.calls[0][0] as { body: string }).body)).toEqual({ date: "2026-12-18", pending: 5 });
    // It goes through the same claim as a manual press, so two servers cannot both send.
    expect(mocks.repo.claimWake).toHaveBeenCalledWith(NOW, new Date(NOW.getTime() - 2 * 60_000));
  });

  it("does nothing when nothing is waiting, when the routine is off, and (still inside the window) when the claim is lost", async () => {
    const sender = vi.fn().mockResolvedValue({ status: 200 });
    mocks.requests.countPlatformOpenSince.mockResolvedValue(0);
    expect(await grokRoutinePlatformService.wakeIfWaiting(sender, NOW)).toBe("idle");
    mocks.repo.find.mockResolvedValue(saved({ enabled: false }));
    expect(await grokRoutinePlatformService.wakeIfWaiting(sender, NOW)).toBe("not_configured");
    mocks.repo.find.mockResolvedValue(saved());
    mocks.requests.countPlatformOpenSince.mockResolvedValue(2);
    mocks.requests.countPlatformOpen.mockResolvedValue(2);
    mocks.repo.claimWake.mockResolvedValue(false);
    expect(await grokRoutinePlatformService.wakeIfWaiting(sender, NOW)).toBe("queued");
    expect(sender).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.repo.find.mockRejectedValue(new Error("db down"));
    expect(await grokRoutinePlatformService.wakeIfWaiting(vi.fn(), NOW)).toBe("failed");
  });
});

describe("config: write-only address and key", () => {
  it("the view shows only a masked address and whether a key exists, with the waiting count", async () => {
    const view = await grokRoutinePlatformService.getConfig(NOW);
    expect(view).toMatchObject({ hasUrl: true, hasSecret: true, enabled: true, pendingJobs: 4 });
    expect(view.urlPreview).toBe("https://api2.cursor.sh/…c123");
    expect(JSON.stringify(view)).not.toContain(KEY);
    expect(JSON.stringify(view)).not.toContain("abc123");
    expect(mocks.requests.countPlatformOpen).toHaveBeenCalledWith("2026-12-18");
  });

  it("save stores both encrypted, audits what changed (never the values) and keeps a stored key when none is sent", async () => {
    await grokRoutinePlatformService.saveConfig({ webhookUrl: URL_, secret: KEY, enabled: true }, actor);
    const written = mocks.repo.upsert.mock.calls[0][0];
    expect(written.webhookUrl).not.toContain("api2.cursor.sh");
    expect(written.encryptedSecret).not.toContain(KEY);
    expect(mocks.audit).toHaveBeenCalledWith(actor, "isell.platform_routine.update", null, { addressChanged: false, signingKeyChanged: true, enabled: true });
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain(KEY);
    mocks.repo.upsert.mockClear();
    mocks.repo.find.mockResolvedValue(saved());
    await grokRoutinePlatformService.saveConfig({ enabled: true }, actor);
    expect(mocks.repo.upsert.mock.calls[0][0].encryptedSecret).toBe((await mocks.repo.find()).encryptedSecret);
  });

  it("refuses an unsafe address (not https, port other than 443, credentials) before saving", async () => {
    for (const bad of ["http://example.com/x", "https://example.com:8443/x", "https://user:pw@example.com/x", "not a url"]) {
      await expect(grokRoutinePlatformService.saveConfig({ webhookUrl: bad, secret: KEY, enabled: false }, actor)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
  });

  it("switching on needs an address and a key", async () => {
    mocks.repo.find.mockResolvedValue(null);
    await expect(grokRoutinePlatformService.saveConfig({ enabled: true }, actor)).rejects.toMatchObject({ statusCode: 400 });
    await expect(grokRoutinePlatformService.saveConfig({ webhookUrl: URL_, enabled: true }, actor)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("the test sends {test:true, date}, records the status (never the wake time) and audits it", async () => {
    const sender = vi.fn().mockResolvedValue({ status: 204 });
    const out = await grokRoutinePlatformService.sendTest(actor, sender, NOW);
    expect(out).toMatchObject({ ok: true, status: "sent", httpStatus: 204 });
    expect(JSON.parse((sender.mock.calls[0][0] as { body: string }).body)).toEqual({ test: true, date: "2026-12-18" });
    expect(mocks.repo.recordTestOutcome).toHaveBeenCalledWith("sent", null);
    // A test is not a wake: moving last_triggered_at would hide checks still waiting from the sweeper.
    expect(mocks.repo.recordTrigger).not.toHaveBeenCalled();
    expect(mocks.audit).toHaveBeenCalledWith(actor, "isell.platform_routine.test", null, { ok: true });
  });

  it("the test without a saved setup is a 400", async () => {
    mocks.repo.find.mockResolvedValue(null);
    await expect(grokRoutinePlatformService.sendTest(actor, vi.fn(), NOW)).rejects.toMatchObject({ statusCode: 400 });
  });
});

// restore the env after the file
import { afterAll } from "vitest";
afterAll(() => {
  if (original === undefined) delete process.env.EMAIL_ENCRYPTION_KEY;
  else process.env.EMAIL_ENCRYPTION_KEY = original;
});
