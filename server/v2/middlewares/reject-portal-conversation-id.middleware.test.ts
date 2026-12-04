import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express, { type RequestHandler, type Router } from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// A portal chat's Inbox id ("portal:<clientId>") must be refused with 400 BEFORE any SendSeven-backed handler runs.
// Every router that takes a SendSeven conversation id is mounted for real (controllers replaced by one recording stub),
// so a route added later without the guard shows up here.

const reached = vi.hoisted(() => ({ calls: 0 }));

vi.mock("../modules/conversations/conversations.controller", async () => ({ conversationsController: (await import("../test/recording-handlers")).recordingHandlers(reached) }));
vi.mock("../modules/messages/messages.controller", async () => ({
  messagesController: (await import("../test/recording-handlers")).recordingHandlers(reached),
  attachmentUpload: { single: () => ((_req, _res, next) => next()) as RequestHandler },
}));
vi.mock("../modules/whatsapp-updates/whatsapp-updates.controller", async () => ({ whatsappUpdatesController: (await import("../test/recording-handlers")).recordingHandlers(reached) }));
vi.mock("../modules/internal-chat/internal-chat.controller", async () => ({
  internalChatController: (await import("../test/recording-handlers")).recordingHandlers(reached),
  chatAttachmentUpload: { array: () => ((_req, _res, next) => next()) as RequestHandler },
}));

import { errorHandler } from "./error.middleware";
import { rejectPortalConversationId } from "./reject-portal-conversation-id.middleware";
import conversationsRoutes from "../modules/conversations/conversations.routes";
import messagesRoutes from "../modules/messages/messages.routes";
import whatsappUpdatesRoutes from "../modules/whatsapp-updates/whatsapp-updates.routes";
import internalChatRoutes from "../modules/internal-chat/internal-chat.routes";

const PORTAL = "portal:11111111-1111-4111-8111-111111111111";
const ENC = encodeURIComponent(PORTAL);
const REFUSAL = "Portal conversations are not handled by this endpoint";

let server: Server;
let base: string;

function mount(app: express.Express, path: string, router: Router): void {
  app.use(path, (req, _res, next) => {
    // The role middleware the real mount applies is not under test here.
    Object.assign(req, { orgId: "org-a", orgRole: "agent", orgRoles: ["agent"] });
    next();
  }, router);
}

beforeAll(() => {
  const app = express();
  app.use(express.json());
  mount(app, "/conversations", conversationsRoutes);
  mount(app, "/messages", messagesRoutes);
  mount(app, "/whatsapp-updates", whatsappUpdatesRoutes);
  mount(app, "/internal-chat", internalChatRoutes);
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

async function send(method: string, path: string, body?: unknown): Promise<{ status: number; message?: string }> {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { message?: string };
  return { status: res.status, message: json.message };
}

const CONVERSATION_ROUTES: Array<[string, string, unknown?]> = [
  ["GET", `/conversations/${ENC}`],
  ["PATCH", `/conversations/${ENC}`, { assigned_user_id: "u1" }],
  ["POST", `/conversations/${ENC}/assign/u1`],
  ["POST", `/conversations/${ENC}/close`, {}],
  ["POST", `/conversations/${ENC}/reopen`],
  ["POST", `/conversations/${ENC}/snooze`, { snoozed_until: "2026-12-05T09:00:00Z" }],
  ["DELETE", `/conversations/${ENC}/snooze`],
  ["POST", `/conversations/${ENC}/merge`, {}],
  ["POST", `/conversations/${ENC}/summarize`],
  ["GET", `/conversations/${ENC}/summary`],
  ["GET", `/conversations/${ENC}/previous`],
  ["POST", `/conversations/${ENC}/transcript`, {}],
  ["GET", `/conversations/${ENC}/transcript/job1`],
  ["GET", `/conversations/${ENC}/switchable-channels`],
  ["GET", `/conversations/${ENC}/sender-options`],
  ["POST", `/conversations/${ENC}/switch-channel`, {}],
  ["GET", `/conversations/${ENC}/bot-session`],
  ["GET", `/conversations/${ENC}/available-bots`],
  ["POST", `/conversations/${ENC}/bot-session/enable`],
  ["POST", `/conversations/${ENC}/bot-session/disable`],
  ["GET", `/conversations/${ENC}/ai-state`],
  ["POST", `/conversations/${ENC}/ai-suggest-reply`, {}],
  ["POST", `/conversations/${ENC}/typing`, {}],
  ["POST", `/conversations/${ENC}/ai-state/enable`],
  ["POST", `/conversations/${ENC}/ai-state/disable`],
  ["POST", `/conversations/bulk-close`, { conversation_ids: ["conv_1", PORTAL] }],
  ["GET", `/conversations?conversation_id=${ENC}`],
  ["POST", `/conversations/open-or-create`, { conversationId: PORTAL }],
];

const MESSAGE_ROUTES: Array<[string, string, unknown?]> = [
  ["GET", `/messages?conversation_id=${ENC}`],
  ["GET", `/messages?conversationId=${ENC}`],
  ["POST", `/messages`, { conversation_id: PORTAL, text: "hi" }],
  ["POST", `/messages/internal-notes`, { conversation_id: PORTAL, text: "note" }],
];

const OTHER_ROUTES: Array<[string, string, unknown?]> = [
  ["GET", `/whatsapp-updates/conversations/${ENC}/window`],
  ["POST", `/whatsapp-updates/conversations/${ENC}/send`, { text: "hi" }],
  ["POST", `/internal-chat/sessions/fork-from-conversation`, { conversationId: PORTAL }],
];

describe("a portal conversation id is refused with 400 before any SendSeven-backed handler", () => {
  for (const [method, path, body] of [...CONVERSATION_ROUTES, ...MESSAGE_ROUTES, ...OTHER_ROUTES]) {
    it(`${method} ${decodeURIComponent(path).replace(/[0-9a-f-]{36}/, "<uuid>")}`, async () => {
      reached.calls = 0;
      const res = await send(method, path, body);
      expect(res.status).toBe(400);
      expect(res.message).toBe(REFUSAL);
      expect(reached.calls).toBe(0);
    });
  }
});

describe("ids that are not portal ids still reach their handlers", () => {
  it("a SendSeven id passes the guard on a conversation, a message list and a WhatsApp window", async () => {
    for (const path of ["/conversations/conv_123", "/conversations/conv_123/summary", "/messages?conversation_id=conv_123", "/whatsapp-updates/conversations/conv_123/window"]) {
      reached.calls = 0;
      expect((await send("GET", path)).status).toBe(200);
      expect(reached.calls).toBe(1);
    }
  });

  it("an id that merely CONTAINS 'portal:' later is not a portal id", async () => {
    reached.calls = 0;
    expect((await send("GET", "/conversations/conv_portal:1")).status).toBe(200);
    expect(reached.calls).toBe(1);
  });
});

describe("rejectPortalConversationId on its own", () => {
  const run = (req: object): unknown => {
    let seen: unknown = "not-called";
    rejectPortalConversationId(req as never, {} as never, (err?: unknown) => {
      seen = err;
    });
    return seen;
  };

  it("passes a request with no ids", () => {
    expect(run({ path: "/", query: {}, body: undefined })).toBeUndefined();
  });

  it("looks at every conversation-named query and body field, single or list, but not other fields", () => {
    expect(run({ path: "/", query: { conversationIds: [PORTAL] }, body: {} })).toMatchObject({ statusCode: 400 });
    expect(run({ path: "/", query: {}, body: { conversation_id: ` ${PORTAL}` } })).toMatchObject({ statusCode: 400 });
    expect(run({ path: "/", query: {}, body: { note: PORTAL } })).toBeUndefined();
  });

  it("survives a malformed percent-encoding in the path", () => {
    expect(run({ path: "/%E0%A4%A", query: {}, body: {} })).toBeUndefined();
  });
});
