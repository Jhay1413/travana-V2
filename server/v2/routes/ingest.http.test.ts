import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// Real HTTP stack: express.json with the same rawBody capture as server/index.ts, the REAL v2 router (real mount
// order, real staff auth chain) and the REAL ingest router and signature middleware. Only the ingest SERVICE is
// replaced, so nothing reaches the database, S3 or the scraper's hosts.
const mocks = vi.hoisted(() => ({ upsert: vi.fn(), withdraw: vi.fn(), upsertBatch: vi.fn() }));
vi.mock("../modules/community-post-ingest/community-post-ingest.service", () => ({
  communityPostIngestService: { upsert: mocks.upsert, withdraw: mocks.withdraw, upsertBatch: mocks.upsertBatch },
}));

import express from "express";
import v2Routes from "./index";
import { resetIngestReplayCache } from "../middlewares/auth/require-ingest-signature";

const SECRET = "http-test-secret";
const BASE = "/api/v2/ingest/community-posts";
let server: Server;
let origin = "";

function sign(method: string, url: string, body: string, ts = Math.floor(Date.now() / 1000), secret = SECRET) {
  const signature = "sha256=" + crypto.createHmac("sha256", secret).update(`${ts}.${method}.${url}.${body}`).digest("hex");
  return { "X-Travana-Timestamp": String(ts), "X-Travana-Signature": signature };
}

async function call(method: string, url: string, body?: string, headers: Record<string, string> = {}) {
  const res = await fetch(origin + url, { method, body, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers } });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null; // express's default 404 page
  }
  return { status: res.status, text, json };
}

beforeAll(async () => {
  const app = express();
  app.use(
    express.json({
      limit: "10mb",
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  // No login session exists in this app: this is what passport answers for a request without one.
  app.use((req, _res, next) => {
    Object.assign(req, { isAuthenticated: () => false });
    next();
  });
  app.use("/api/v2", v2Routes);
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("COMMUNITY_INGEST_SECRET", SECRET);
  resetIngestReplayCache();
  mocks.upsert.mockResolvedValue({ id: "p1", externalId: "e1", status: "active", outcome: "created" });
  mocks.withdraw.mockResolvedValue(undefined);
  mocks.upsertBatch.mockResolvedValue([]);
});

describe("ingest through the real stack", () => {
  const body = JSON.stringify({ title: "Costa Escape", price: 499 });

  it("accepts a signed PUT with no session: the signature, not staff auth, guards /ingest", async () => {
    const r = await call("PUT", `${BASE}/e1`, body, sign("PUT", `${BASE}/e1`, body));
    expect(r.status).toBe(201);
    expect(r.json).toEqual({ id: "p1", externalId: "e1", status: "active" });
    expect(mocks.upsert).toHaveBeenCalledWith("e1", expect.objectContaining({ title: "Costa Escape", price: "499.00" }), expect.anything());
  });

  it("signs the exact bytes sent (whitespace included) and a DELETE with an empty body", async () => {
    const spaced = '{ "title" :  "Spaced" }';
    expect((await call("PUT", `${BASE}/e1`, spaced, sign("PUT", `${BASE}/e1`, spaced))).status).toBe(201);
    const del = await call("DELETE", `${BASE}/e1`, undefined, sign("DELETE", `${BASE}/e1`, ""));
    expect(del.status).toBe(204);
    expect(mocks.withdraw).toHaveBeenCalledWith("e1");
  });

  it("answers 401 for no signature, a wrong secret, a tampered body, a stale timestamp", async () => {
    expect((await call("PUT", `${BASE}/e1`, body)).status).toBe(401);
    expect((await call("PUT", `${BASE}/e1`, body, sign("PUT", `${BASE}/e1`, body, undefined, "wrong"))).status).toBe(401);
    expect((await call("PUT", `${BASE}/e1`, body.replace("499", "1"), sign("PUT", `${BASE}/e1`, body))).status).toBe(401);
    const old = Math.floor(Date.now() / 1000) - 1000;
    expect((await call("PUT", `${BASE}/e1`, body, sign("PUT", `${BASE}/e1`, body, old))).status).toBe(401);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("refuses an exact replay, and a signature for one path or method on another", async () => {
    const headers = sign("PUT", `${BASE}/e1`, body);
    expect((await call("PUT", `${BASE}/e1`, body, headers)).status).toBe(201);
    expect((await call("PUT", `${BASE}/e1`, body, headers)).status).toBe(401);

    const other = sign("PUT", `${BASE}/e1`, body, Math.floor(Date.now() / 1000) + 1);
    expect((await call("PUT", `${BASE}/e2`, body, other)).status).toBe(401);
    expect((await call("POST", `${BASE}/batch`, body, other)).status).toBe(401);
    const forPut = sign("PUT", `${BASE}/e1`, "", Math.floor(Date.now() / 1000) + 2);
    expect((await call("DELETE", `${BASE}/e1`, undefined, forPut)).status).toBe(401);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.withdraw).not.toHaveBeenCalled();
  });

  it("refuses everything (503) when the secret is not configured", async () => {
    vi.stubEnv("COMMUNITY_INGEST_SECRET", "");
    expect((await call("PUT", `${BASE}/e1`, body, sign("PUT", `${BASE}/e1`, body))).status).toBe(503);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("validates a signed body (400) and runs a batch", async () => {
    const bad = JSON.stringify({ title: "T", post: "free text from the scraper" });
    expect((await call("PUT", `${BASE}/e1`, bad, sign("PUT", `${BASE}/e1`, bad))).status).toBe(400);
    expect(mocks.upsert).not.toHaveBeenCalled();
    const batch = JSON.stringify({ items: [{ externalId: "a", title: "A" }] });
    mocks.upsertBatch.mockResolvedValue([{ externalId: "a", outcome: "created", id: "p", status: "active" }]);
    const r = await call("POST", `${BASE}/batch`, batch, sign("POST", `${BASE}/batch`, batch));
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ results: [{ externalId: "a", outcome: "created", id: "p", status: "active" }] });
  });

  it("refuses a body over 1 MB", async () => {
    const big = JSON.stringify({ title: "T", subtitle: "x".repeat(1_100_000) });
    expect((await call("PUT", `${BASE}/e1`, big, sign("PUT", `${BASE}/e1`, big))).status).toBe(413);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});

describe("ingest does not open anything else", () => {
  const body = JSON.stringify({ title: "T" });

  it("staff routes still need a session, even with a perfectly valid ingest signature", async () => {
    for (const [method, url] of [
      ["GET", "/api/v2/community-posts"],
      ["POST", "/api/v2/community-posts/3f2b8c0e-5a4d-4c1e-9a53-0f6a9d1b7e21/add-to-social"],
      ["GET", "/api/v2/social-posts/general"],
      ["GET", "/api/v2/platform-admin/community-posts"],
      ["PATCH", "/api/v2/platform-admin/community-posts/3f2b8c0e-5a4d-4c1e-9a53-0f6a9d1b7e21"],
    ] as const) {
      const r = await call(method, url, method === "GET" ? undefined : body, sign(method, url, method === "GET" ? "" : body));
      expect(r.status, `${method} ${url}`).toBeGreaterThanOrEqual(401);
      expect(r.status, `${method} ${url}`).toBeLessThan(500);
    }
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("only the three ingest routes exist under /ingest (anything else is a 404 or 401, never staff data)", async () => {
    for (const [method, url] of [
      ["GET", `${BASE}`],
      ["GET", `${BASE}/e1`],
      ["PATCH", `${BASE}/e1`],
      ["PUT", `${BASE}`],
      ["GET", "/api/v2/ingest/users"],
      ["GET", "/api/v2/ingest"],
    ] as const) {
      const r = await call(method, url, method === "GET" ? undefined : body, sign(method, url, method === "GET" ? "" : body));
      expect([401, 404], `${method} ${url} -> ${r.status}`).toContain(r.status);
    }
  });
});
