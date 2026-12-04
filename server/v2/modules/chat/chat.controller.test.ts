import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The Live Chat HTTP contract: the caller's id, agency and FULL role union reach the service, and a portal chat that
// moved to the Inbox answers 409 with a body the client can turn into a redirect.

vi.mock("./chat.service", () => ({
  chatService: { getConversations: vi.fn(), getMessages: vi.fn(), sendMessage: vi.fn(), markRead: vi.fn() },
}));

import { AppError } from "../../utils/error-handler";
import { errorHandler } from "../../middlewares/error.middleware";
import { chatService } from "./chat.service";
import { PORTAL_CHAT_MOVED_CODE } from "./chat.types";
import chatRoutes from "./chat.routes";

const svc = vi.mocked(chatService);
const CLIENT = "11111111-1111-4111-8111-111111111111";

let server: Server;
let base: string;
let signedIn = true;

beforeAll(() => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      orgId: "org-a",
      orgRole: "agent",
      orgRoles: ["agent", "homeworker"],
      branchId: null,
      user: signedIn ? { authType: "password", userId: "user-1" } : undefined,
    });
    next();
  });
  app.use("/api/v2/chat", chatRoutes);
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2/chat`;
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  vi.resetAllMocks();
  signedIn = true;
});

describe("viewer passed to the service", () => {
  it("is the user, their agency and their full role union", async () => {
    svc.getConversations.mockResolvedValue([] as never);
    await fetch(`${base}/conversations`);
    expect(svc.getConversations).toHaveBeenCalledWith({ userId: "user-1", orgId: "org-a", roles: ["agent", "homeworker"] });
  });

  it("is passed on read, send and mark-read too; nobody signed in is 401 before the service", async () => {
    svc.getMessages.mockResolvedValue([] as never);
    svc.sendMessage.mockResolvedValue({} as never);
    svc.markRead.mockResolvedValue(undefined);
    await fetch(`${base}/conversations/c1/messages`);
    await fetch(`${base}/conversations/c1/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: "<p>hi</p>" }) });
    await fetch(`${base}/conversations/c1/read`, { method: "POST" });
    const viewer = { userId: "user-1", orgId: "org-a", roles: ["agent", "homeworker"] };
    expect(svc.getMessages).toHaveBeenCalledWith("c1", viewer);
    expect(svc.sendMessage).toHaveBeenCalledWith("c1", viewer, "<p>hi</p>");
    expect(svc.markRead).toHaveBeenCalledWith("c1", viewer);

    signedIn = false;
    expect((await fetch(`${base}/conversations`)).status).toBe(401);
    expect(svc.getConversations).not.toHaveBeenCalled();
  });
});

describe("a portal chat moved to the Inbox", () => {
  it("is a 409 whose body carries the code and the Inbox conversation id", async () => {
    svc.getMessages.mockRejectedValue(
      new AppError("This customer chat is answered in the Inbox", 409, true, PORTAL_CHAT_MOVED_CODE, { inboxConversationId: `portal:${CLIENT}` }),
    );
    const res = await fetch(`${base}/conversations/c1/messages`);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      message: "This customer chat is answered in the Inbox",
      code: PORTAL_CHAT_MOVED_CODE,
      inboxConversationId: `portal:${CLIENT}`,
    });
  });
});
