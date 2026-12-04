import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The HTTP contract of the portal-inbox routes: real router + validators + controller + error middleware over a real
// socket, with the service mocked. The caller's org and user come from the request scope the auth middleware sets.

vi.mock("./portal-inbox.service", () => ({
  portalInboxService: {
    listConversations: vi.fn(),
    getConversation: vi.fn(),
    listMessages: vi.fn(),
    reply: vi.fn(),
    markRead: vi.fn(),
    markUnread: vi.fn(),
    assign: vi.fn(),
    unassign: vi.fn(),
    snooze: vi.fn(),
    unsnooze: vi.fn(),
    done: vi.fn(),
    reopen: vi.fn(),
    setType: vi.fn(),
    badgeCounts: vi.fn(),
  },
}));

import { AppError } from "../../utils/error-handler";
import { errorHandler } from "../../middlewares/error.middleware";
import { portalInboxService } from "./portal-inbox.service";
import portalInboxRoutes from "./portal-inbox.routes";

const svc = vi.mocked(portalInboxService);
const CLIENT = "11111111-1111-4111-8111-111111111111";
const CONV = `portal:${CLIENT}`;
const ENC = encodeURIComponent(CONV);

let server: Server;
let base: string;

beforeAll(() => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    // What the auth + org-scope middleware sets for an agency member.
    Object.assign(req, { orgId: "org-a", orgRole: "agent", orgRoles: ["agent"], branchId: null, user: { authType: "password", userId: "user-1" } });
    next();
  });
  app.use("/api/v2/portal-conversations", portalInboxRoutes);
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2/portal-conversations`;
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  vi.resetAllMocks();
});

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: { success: boolean; message: string; data?: unknown } }> {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as never };
}

describe("GET /", () => {
  it("passes the scope's org and user and the parsed filters to the service, and wraps the page in the usual envelope", async () => {
    const page = { items: [], pagination: { total: 0 } };
    svc.listConversations.mockResolvedValue(page as never);
    const res = await call("GET", "/?status=closed&assigned_to=me&unread=true&search=sam&page=2&page_size=10");
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ success: true, message: "Portal conversations retrieved", data: page });
    expect(svc.listConversations).toHaveBeenCalledWith("org-a", "user-1", { page: 2, pageSize: 10, status: "done", assignedTo: "me", unread: true, search: "sam", clientId: undefined });
  });

  it("rejects an invalid query with 400 before the service", async () => {
    const res = await call("GET", "/?status=archived");
    expect(res.status).toBe(400);
    expect(svc.listConversations).not.toHaveBeenCalled();
  });
});

describe("GET /badge-counts", () => {
  it("is a static path, not read as a conversation id", async () => {
    svc.badgeCounts.mockResolvedValue({ open_count: 3 } as never);
    const res = await call("GET", "/badge-counts");
    expect(res.status).toBe(200);
    expect(svc.badgeCounts).toHaveBeenCalledWith("org-a", "user-1");
    expect(svc.getConversation).not.toHaveBeenCalled();
  });
});

describe("single conversation", () => {
  it("GET /:id (id percent-encoded) reads it for the caller's org", async () => {
    svc.getConversation.mockResolvedValue({ id: CONV } as never);
    const res = await call("GET", `/${ENC}`);
    expect(res.status).toBe(200);
    expect(svc.getConversation).toHaveBeenCalledWith("org-a", CONV);
  });

  it("a malformed id is 400 and the service is never called", async () => {
    for (const bad of ["abc", "portal%3Anope"]) {
      expect((await call("GET", `/${bad}`)).status).toBe(400);
    }
    expect(svc.getConversation).not.toHaveBeenCalled();
  });

  it("a service 404 (another agency's id) is a 404 with the message", async () => {
    svc.getConversation.mockRejectedValue(new AppError("Conversation not found", 404));
    const res = await call("GET", `/${ENC}`);
    expect(res.status).toBe(404);
    expect(res.json).toEqual({ success: false, message: "Conversation not found" });
  });

  it("GET /:id/messages passes limit and the before cursor", async () => {
    svc.listMessages.mockResolvedValue({ items: [], pagination: { page_size: 20, has_more: false, next_cursor: null } });
    const before = "22222222-2222-4222-8222-222222222222";
    expect((await call("GET", `/${ENC}/messages?limit=20&before=${before}`)).status).toBe(200);
    expect(svc.listMessages).toHaveBeenCalledWith("org-a", CONV, 20, before);
    expect((await call("GET", `/${ENC}/messages?limit=500`)).status).toBe(400);
  });

  it("POST /:id/messages replies as the signed-in user and answers 201", async () => {
    svc.reply.mockResolvedValue({ id: "m1" } as never);
    const res = await call("POST", `/${ENC}/messages`, { text: "Hello" });
    expect(res.status).toBe(201);
    expect(svc.reply).toHaveBeenCalledWith("org-a", "user-1", CONV, "Hello");
  });

  it("POST /:id/messages rejects empty and over-long text with 400", async () => {
    expect((await call("POST", `/${ENC}/messages`, { text: "  " })).status).toBe(400);
    expect((await call("POST", `/${ENC}/messages`, { text: "x".repeat(5001) })).status).toBe(400);
    expect((await call("POST", `/${ENC}/messages`, {})).status).toBe(400);
    expect(svc.reply).not.toHaveBeenCalled();
  });

  it("read, unread, close, reopen and unsnooze are POST/DELETE with no body", async () => {
    for (const [method, suffix, fn] of [
      ["POST", "read", svc.markRead],
      ["POST", "unread", svc.markUnread],
      ["POST", "close", svc.done],
      ["POST", "reopen", svc.reopen],
      ["DELETE", "snooze", svc.unsnooze],
      ["DELETE", "assign", svc.unassign],
    ] as const) {
      fn.mockResolvedValue({ id: CONV } as never);
      expect((await call(method, `/${ENC}/${suffix}`)).status).toBe(200);
      expect(fn).toHaveBeenCalledWith("org-a", CONV);
    }
  });

  it("POST /:id/assign/:user_id", async () => {
    svc.assign.mockResolvedValue({ id: CONV } as never);
    expect((await call("POST", `/${ENC}/assign/user-2`)).status).toBe(200);
    expect(svc.assign).toHaveBeenCalledWith("org-a", CONV, "user-2");
  });

  it("POST /:id/snooze parses the end time; a bad one is 400", async () => {
    svc.snooze.mockResolvedValue({ id: CONV } as never);
    expect((await call("POST", `/${ENC}/snooze`, { snoozed_until: "2026-12-05T09:00:00.000Z" })).status).toBe(200);
    expect(svc.snooze).toHaveBeenCalledWith("org-a", CONV, new Date("2026-12-05T09:00:00.000Z"));
    expect((await call("POST", `/${ENC}/snooze`, { snoozed_until: "soon" })).status).toBe(400);
    expect((await call("POST", `/${ENC}/snooze`, {})).status).toBe(400);
  });

  it("PATCH /:id/type sets sales/admin and turns '' into null", async () => {
    svc.setType.mockResolvedValue({ id: CONV } as never);
    expect((await call("PATCH", `/${ENC}/type`, { conversation_type: "sales" })).status).toBe(200);
    expect(svc.setType).toHaveBeenLastCalledWith("org-a", CONV, "sales");
    expect((await call("PATCH", `/${ENC}/type`, { conversation_type: "" })).status).toBe(200);
    expect(svc.setType).toHaveBeenLastCalledWith("org-a", CONV, null);
    expect((await call("PATCH", `/${ENC}/type`, { conversation_type: "support" })).status).toBe(400);
  });
});
