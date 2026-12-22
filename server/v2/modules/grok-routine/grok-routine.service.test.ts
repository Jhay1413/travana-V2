import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  repo: { findByOrg: vi.fn(), upsert: vi.fn(), recordTrigger: vi.fn() },
  counts: vi.fn(),
  recordEntity: vi.fn(),
}));
vi.mock("./grok-routine.repository", () => ({ grokRoutineRepository: mocks.repo }));
vi.mock("../isell-check/isell-check.service", () => ({ isellCheckService: { requestCounts: mocks.counts } }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: mocks.recordEntity } }));

import { decrypt, encrypt } from "../../utils/encryption";
import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";
import { assertWebhookUrl, buildSignedWebhook, grokRoutineService, maskWebhookUrl, readStoredUrl, signWebhook } from "./grok-routine.service";
import type { WebhookSender } from "./grok-routine.types";

process.env.EMAIL_ENCRYPTION_KEY = "unit-test-key-for-grok-routine";

const scope = { orgId: "org-1" } as Scope;
const SECRET = "s3cret-signing-key-0123456789";
const PUBLIC_URL = "https://93.184.216.34/hooks/abc"; // a public literal address: no DNS in unit tests
const NOW = new Date("2026-12-18T07:00:00Z");

const row = (over: Record<string, unknown> = {}) => ({
  orgId: "org-1",
  webhookUrl: PUBLIC_URL,
  encryptedSecret: encrypt(SECRET),
  enabled: true,
  lastTriggeredAt: null,
  lastStatus: null,
  lastError: null,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.counts.mockResolvedValue({ pending: 2, noReply: 1 });
  mocks.repo.recordTrigger.mockResolvedValue(undefined);
  mocks.repo.upsert.mockResolvedValue(undefined);
});

describe("signature", () => {
  it("is the hex HMAC-SHA256 of `${timestamp}.${exact body}` with the secret", () => {
    const req = buildSignedWebhook(PUBLIC_URL, SECRET, { date: "2026-12-18", refs: [{ hays_ref: "HAY-6765189", reason: "after_booking", target_date: "2026-12-16" }] }, NOW);
    const ts = String(Math.floor(NOW.getTime() / 1000));
    expect(req.headers["X-Travana-Timestamp"]).toBe(ts);
    expect(req.headers["X-Travana-Signature"]).toBe(createHmac("sha256", SECRET).update(`${ts}.${req.body}`).digest("hex"));
    expect(req.headers["X-Travana-Signature"]).toBe(signWebhook(SECRET, ts, req.body));
  });

  it("also carries the GitHub-style X-Hub-Signature-256 Grok Bot's webhook trigger verifies: sha256=<hex HMAC of the exact body>", () => {
    const req = buildSignedWebhook(PUBLIC_URL, SECRET, { test: true, date: "2026-12-18" }, NOW);
    expect(req.headers["X-Hub-Signature-256"]).toBe(`sha256=${createHmac("sha256", SECRET).update(req.body).digest("hex")}`);
    expect(req.headers["Content-Type"]).toBe("application/json");
    expect(req.headers.Authorization).toBe(`Bearer ${SECRET}`);
  });

  it("changes when the body, the timestamp or the secret changes", () => {
    const a = signWebhook(SECRET, "1", "{}");
    expect(signWebhook(SECRET, "1", "{ }")).not.toBe(a);
    expect(signWebhook(SECRET, "2", "{}")).not.toBe(a);
    expect(signWebhook("other-secret-other-secret", "1", "{}")).not.toBe(a);
  });

  it("the body is HAY references only: no names or secrets", () => {
    const req = buildSignedWebhook(PUBLIC_URL, SECRET, { date: "2026-12-18", refs: [{ hays_ref: "HAY-6765189", reason: "pre_balance", target_date: "2027-01-30" }] }, NOW);
    expect(JSON.parse(req.body)).toEqual({ date: "2026-12-18", refs: [{ hays_ref: "HAY-6765189", reason: "pre_balance", target_date: "2027-01-30" }] });
    // The key travels only as Grok's Bearer header (https, the agency's own checked URL): never in the body or another header.
    expect(req.body).not.toContain(SECRET);
    const { Authorization, ...otherHeaders } = req.headers;
    expect(Authorization).toBe(`Bearer ${SECRET}`);
    expect(JSON.stringify(otherHeaders)).not.toContain(SECRET);
  });
});

describe("webhook URL guard (SSRF)", () => {
  it("accepts a public https address", async () => {
    await expect(assertWebhookUrl(PUBLIC_URL)).resolves.toBeUndefined();
    await expect(assertWebhookUrl("https://93.184.216.34:443/hook")).resolves.toBeUndefined();
  });

  it.each([
    ["http", "http://93.184.216.34/hook"],
    ["loopback", "https://127.0.0.1/hook"],
    ["private 10/8", "https://10.0.0.5/hook"],
    ["private 192.168/16", "https://192.168.1.10/hook"],
    ["cloud metadata", "https://169.254.169.254/latest"],
    ["IPv6 loopback", "https://[::1]/hook"],
    ["embedded credentials", "https://user:pass@93.184.216.34/hook"],
    ["not a URL", "not a url"],
    ["ftp", "ftp://93.184.216.34/hook"],
    ["a non-standard port", "https://93.184.216.34:8443/hook"],
  ])("refuses %s", async (_label, url) => {
    await expect(assertWebhookUrl(url)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("saveConfig", () => {
  it("encrypts the secret and never returns it", async () => {
    mocks.repo.findByOrg.mockResolvedValueOnce(null).mockResolvedValue(row());
    const view = await grokRoutineService.saveConfig(scope, { webhookUrl: PUBLIC_URL, secret: SECRET, enabled: true });
    const saved = mocks.repo.upsert.mock.calls[0][1];
    expect(saved.encryptedSecret).not.toContain(SECRET);
    expect(decrypt(saved.encryptedSecret)).toBe(SECRET);
    // The address is stored encrypted and only a masked preview comes back.
    expect(saved.webhookUrl).not.toContain("93.184.216.34");
    expect(decrypt(saved.webhookUrl)).toBe(PUBLIC_URL);
    expect(view).toMatchObject({ hasUrl: true, urlPreview: `https://93.184.216.34/…${PUBLIC_URL.slice(-4)}`, enabled: true, hasSecret: true, pendingRequests: 2, noReplyRequests: 1 });
    expect(JSON.stringify(view)).not.toContain(SECRET);
    expect(JSON.stringify(view)).not.toContain("hooks/abc");
    expect(JSON.stringify(view)).not.toContain("encrypted");
    expect(view).not.toHaveProperty("webhookUrl");
    // Audited without the address or the secret.
    const logged = JSON.stringify(mocks.recordEntity.mock.calls);
    expect(mocks.recordEntity).toHaveBeenCalledWith(scope, "isell.routine.update", expect.anything(), { metadata: { addressChanged: true, signingKeyChanged: true, enabled: true } });
    expect(logged).not.toContain(SECRET);
    expect(logged).not.toContain("93.184.216.34");
  });

  it("masks the address: host and last 4 characters only", () => {
    expect(maskWebhookUrl("https://hooks.example.com/services/T000/B000/abcd1234")).toBe("https://hooks.example.com/…1234");
  });

  it("reads a legacy plain-text address as it is and an encrypted one by decrypting; unreadable is null", () => {
    expect(readStoredUrl(PUBLIC_URL)).toBe(PUBLIC_URL);
    expect(readStoredUrl(encrypt(PUBLIC_URL))).toBe(PUBLIC_URL);
    expect(readStoredUrl("garbage:garbage:garbage")).toBeNull();
    expect(readStoredUrl(null)).toBeNull();
  });

  it("omitting the address keeps the saved one (and encrypts a legacy plain one); null clears it", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    await grokRoutineService.saveConfig(scope, { enabled: false });
    expect(decrypt(mocks.repo.upsert.mock.calls[0][1].webhookUrl)).toBe(PUBLIC_URL);
    await grokRoutineService.saveConfig(scope, { webhookUrl: null, enabled: false });
    expect(mocks.repo.upsert.mock.calls[1][1].webhookUrl).toBeNull();
  });

  it("keeps the stored secret when none is sent", async () => {
    const existing = row();
    mocks.repo.findByOrg.mockResolvedValue(existing);
    await grokRoutineService.saveConfig(scope, { webhookUrl: PUBLIC_URL, enabled: false });
    expect(mocks.repo.upsert.mock.calls[0][1].encryptedSecret).toBe(existing.encryptedSecret);
  });

  it("refuses a private URL and stores nothing", async () => {
    mocks.repo.findByOrg.mockResolvedValue(null);
    await expect(grokRoutineService.saveConfig(scope, { webhookUrl: "https://10.0.0.5/hook", secret: SECRET, enabled: false })).rejects.toBeInstanceOf(AppError);
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
  });

  it("will not switch on without a URL or a secret", async () => {
    mocks.repo.findByOrg.mockResolvedValue(null);
    await expect(grokRoutineService.saveConfig(scope, { webhookUrl: null, secret: SECRET, enabled: true })).rejects.toMatchObject({ statusCode: 400 });
    await expect(grokRoutineService.saveConfig(scope, { webhookUrl: PUBLIC_URL, enabled: true })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.repo.upsert).not.toHaveBeenCalled();
  });

  it("fails closed without an agency", async () => {
    await expect(grokRoutineService.getConfig({ orgId: "" } as Scope)).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("dispatch", () => {
  const refs = [{ hays_ref: "HAY-6765189", reason: "after_booking" as const, target_date: "2026-12-16" }];

  it("not_configured when there is no routine, it is off, or the URL or secret is missing: nothing is sent", async () => {
    const sender = vi.fn<WebhookSender>();
    for (const r of [null, row({ enabled: false }), row({ webhookUrl: null }), row({ encryptedSecret: null })]) {
      mocks.repo.findByOrg.mockResolvedValue(r);
      expect(await grokRoutineService.dispatch("org-1", refs, sender, NOW)).toEqual({ status: "not_configured", error: null });
    }
    expect(sender).not.toHaveBeenCalled();
  });

  it("sends one signed POST and records 'sent'", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    const sender = vi.fn<WebhookSender>().mockResolvedValue({ status: 204 });
    expect(await grokRoutineService.dispatch("org-1", refs, sender, NOW)).toEqual({ status: "sent", error: null });
    expect(sender).toHaveBeenCalledTimes(1);
    const sent = sender.mock.calls[0][0];
    expect(sent.url).toBe(PUBLIC_URL);
    expect(JSON.parse(sent.body)).toEqual({ date: "2026-12-18", refs });
    const ts = sent.headers["X-Travana-Timestamp"];
    expect(sent.headers["X-Travana-Signature"]).toBe(signWebhook(SECRET, ts, sent.body));
    expect(mocks.repo.recordTrigger).toHaveBeenCalledWith("org-1", "sent", null);
  });

  it("a non-2xx answer is 'failed' with the status, never the URL", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    const sender = vi.fn<WebhookSender>().mockResolvedValue({ status: 502 });
    const out = await grokRoutineService.dispatch("org-1", refs, sender, NOW);
    expect(out).toEqual({ status: "failed", error: "Grok answered HTTP 502" });
    expect(mocks.repo.recordTrigger).toHaveBeenCalledWith("org-1", "failed", "Grok answered HTTP 502");
  });

  it("a network error is 'failed', never thrown, and the error text carries neither the URL nor the secret", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    const sender = vi.fn<WebhookSender>().mockRejectedValue(Object.assign(new Error(`connect failed ${PUBLIC_URL} ${SECRET}`), { code: "ECONNREFUSED" }));
    const out = await grokRoutineService.dispatch("org-1", refs, sender, NOW);
    expect(out.status).toBe("failed");
    expect(out.error).toBe("Request failed (ECONNREFUSED)");
    expect(JSON.stringify(mocks.repo.recordTrigger.mock.calls)).not.toContain(SECRET);
    expect(JSON.stringify(mocks.repo.recordTrigger.mock.calls)).not.toContain("93.184.216.34");
  });

  it("refuses a stored URL that has become private (re-checked at send time) without calling out", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row({ webhookUrl: "https://127.0.0.1/hook" }));
    const sender = vi.fn<WebhookSender>();
    const out = await grokRoutineService.dispatch("org-1", refs, sender, NOW);
    expect(out.status).toBe("failed");
    expect(sender).not.toHaveBeenCalled();
  });

  it("never throws, even when the database or decryption fails", async () => {
    mocks.repo.findByOrg.mockRejectedValue(new Error("db down"));
    await expect(grokRoutineService.dispatch("org-1", refs, vi.fn(), NOW)).resolves.toMatchObject({ status: "failed" });
    mocks.repo.findByOrg.mockResolvedValue(row({ encryptedSecret: "garbage" }));
    mocks.repo.recordTrigger.mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(grokRoutineService.dispatch("org-1", refs, vi.fn(), NOW)).resolves.toMatchObject({ status: "failed" });
  });
});

describe("sendTest", () => {
  it("sends a signed {test:true, date} and reports the result", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    const sender = vi.fn<WebhookSender>().mockResolvedValue({ status: 200 });
    expect(await grokRoutineService.sendTest(scope, sender, NOW)).toEqual({ ok: true, status: "sent", httpStatus: 200, error: null });
    expect(JSON.parse(sender.mock.calls[0][0].body)).toEqual({ test: true, date: "2026-12-18" });
    expect(mocks.repo.recordTrigger).toHaveBeenCalledWith("org-1", "sent", null);
  });

  it("reports a failed delivery instead of throwing", async () => {
    mocks.repo.findByOrg.mockResolvedValue(row());
    const sender = vi.fn<WebhookSender>().mockResolvedValue({ status: 401 });
    expect(await grokRoutineService.sendTest(scope, sender, NOW)).toMatchObject({ ok: false, status: "failed", httpStatus: 401 });
  });

  it("asks for a URL and secret first", async () => {
    mocks.repo.findByOrg.mockResolvedValue(null);
    await expect(grokRoutineService.sendTest(scope, vi.fn(), NOW)).rejects.toMatchObject({ statusCode: 400 });
  });
});
