import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "node:crypto";
import { isValidIngestSignature, requireIngestSignature, resetIngestReplayCache } from "./require-ingest-signature";

const SECRET = "test-secret";
const NOW = 1_800_000_000;
const URL_PATH = "/api/v2/ingest/community-posts/e1";

function sign(body: string, ts: number | string, opts: { method?: string; url?: string; secret?: string } = {}): string {
  const { method = "PUT", url = URL_PATH, secret = SECRET } = opts;
  return "sha256=" + crypto.createHmac("sha256", secret).update(`${ts}.${method}.${url}.${body}`).digest("hex");
}

function run(over: { body?: string; ts?: string; sig?: string; rawBody?: unknown; method?: string; url?: string }) {
  const headers: Record<string, string | undefined> = { "x-travana-timestamp": over.ts, "x-travana-signature": over.sig };
  const req = {
    rawBody: over.rawBody ?? Buffer.from(over.body ?? ""),
    method: over.method ?? "PUT",
    originalUrl: over.url ?? URL_PATH,
    header: (n: string) => headers[n.toLowerCase()],
  } as never;
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const next = vi.fn();
  requireIngestSignature(req, res as never, next);
  return { res, next };
}

const check = (body: string, ts: number, sig: string, method = "PUT", url = URL_PATH, now = NOW * 1000) =>
  isValidIngestSignature(SECRET, method, url, Buffer.from(body), String(ts), sig, now);

describe("isValidIngestSignature", () => {
  it("accepts a correct signature inside the window", () => {
    expect(check('{"title":"x"}', NOW, sign('{"title":"x"}', NOW))).toBe(true);
    expect(check('{"title":"x"}', NOW - 299, sign('{"title":"x"}', NOW - 299))).toBe(true);
  });
  it("is bound to the method and the path: a signature for one does not verify on another", () => {
    const sig = sign("{}", NOW);
    expect(check("{}", NOW, sig, "PUT", URL_PATH)).toBe(true);
    expect(check("{}", NOW, sig, "DELETE", URL_PATH)).toBe(false);
    expect(check("{}", NOW, sig, "POST", URL_PATH)).toBe(false);
    expect(check("{}", NOW, sig, "PUT", "/api/v2/ingest/community-posts/e2")).toBe(false);
    expect(check("{}", NOW, sig, "PUT", `${URL_PATH}?x=1`)).toBe(false);
    expect(check("{}", NOW, sig, "PUT", "/api/v2/ingest/community-posts/batch")).toBe(false);
  });
  it("treats the method case-insensitively and the hex as lower-case only", () => {
    expect(check("{}", NOW, sign("{}", NOW), "put")).toBe(true);
    const upper = "sha256=" + sign("{}", NOW).slice(7).toUpperCase();
    expect(check("{}", NOW, upper)).toBe(false);
  });
  it("refuses a wrong secret, tampered body, missing parts and bad format", () => {
    expect(check('{"title":"x"}', NOW, sign('{"title":"x"}', NOW, { secret: "other" }))).toBe(false);
    expect(check("{}", NOW, sign('{"title":"x"}', NOW))).toBe(false);
    expect(isValidIngestSignature(SECRET, "PUT", URL_PATH, Buffer.from(""), undefined, sign("", NOW), NOW * 1000)).toBe(false);
    expect(isValidIngestSignature(SECRET, "PUT", URL_PATH, Buffer.from(""), String(NOW), undefined, NOW * 1000)).toBe(false);
    expect(check("", NOW, "abc")).toBe(false);
    expect(isValidIngestSignature(SECRET, "PUT", URL_PATH, Buffer.from(""), "12abc", sign("", "12abc"), NOW * 1000)).toBe(false);
  });
  it("refuses a stale or future timestamp (300 s skew)", () => {
    expect(check("{}", NOW - 301, sign("{}", NOW - 301))).toBe(false);
    expect(check("{}", NOW + 301, sign("{}", NOW + 301))).toBe(false);
  });
});

describe("requireIngestSignature", () => {
  beforeEach(() => {
    vi.stubEnv("COMMUNITY_INGEST_SECRET", SECRET);
    resetIngestReplayCache();
  });
  afterEach(() => vi.unstubAllEnvs());
  const nowTs = () => String(Math.floor(Date.now() / 1000));

  it("refuses everything with 503 when no secret is configured", () => {
    vi.stubEnv("COMMUNITY_INGEST_SECRET", "");
    const ts = nowTs();
    const { res, next } = run({ body: "{}", ts, sig: sign("{}", ts) });
    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });
  it("lets a correctly signed request through", () => {
    const ts = nowTs();
    const { next, res } = run({ body: '{"a":1}', ts, sig: sign('{"a":1}', ts) });
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });
  it("accepts a signed empty body (DELETE)", () => {
    const ts = nowTs();
    const { next } = run({ method: "DELETE", rawBody: undefined, body: "", ts, sig: sign("", ts, { method: "DELETE" }) });
    expect(next).toHaveBeenCalled();
  });
  it("refuses an exact replay of an accepted request", () => {
    const ts = nowTs();
    const sig = sign("{}", ts);
    expect(run({ body: "{}", ts, sig }).next).toHaveBeenCalled();
    const again = run({ body: "{}", ts, sig });
    expect(again.next).not.toHaveBeenCalled();
    expect(again.res.status).toHaveBeenCalledWith(401);
  });
  it("refuses a signature made for another path or method with a generic 401", () => {
    const ts = nowTs();
    const forDelete = run({ method: "PUT", body: "", ts, sig: sign("", ts, { method: "DELETE" }) });
    expect(forDelete.res.status).toHaveBeenCalledWith(401);
    const forOtherPath = run({ url: "/api/v2/ingest/community-posts/e9", body: "{}", ts, sig: sign("{}", ts) });
    expect(forOtherPath.res.status).toHaveBeenCalledWith(401);
    expect(forOtherPath.res.json).toHaveBeenCalledWith({ success: false, message: "Unauthorized" });
  });
  it("does not remember a refused signature (a bad one cannot lock out the real one)", () => {
    const ts = nowTs();
    const good = sign("{}", ts);
    run({ method: "DELETE", body: "{}", ts, sig: good });
    expect(run({ body: "{}", ts, sig: good }).next).toHaveBeenCalled();
  });
  it("answers a generic 401 for a wrong secret or an old timestamp", () => {
    const ts = nowTs();
    const bad = run({ body: "{}", ts, sig: sign("{}", ts, { secret: "wrong" }) });
    expect(bad.res.status).toHaveBeenCalledWith(401);
    const old = String(Math.floor(Date.now() / 1000) - 1000);
    expect(run({ body: "{}", ts: old, sig: sign("{}", old) }).res.status).toHaveBeenCalledWith(401);
  });
});
