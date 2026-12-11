import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./portal-inbox.repository", () => ({
  portalInboxRepository: { findOne: vi.fn(), insertAgentMessage: vi.fn(), applyState: vi.fn(), findLiveChatConversationId: vi.fn(), insertLiveChatMessage: vi.fn() },
}));
vi.mock("../../realtime/realtime.service", () => ({ realtimeService: { publish: vi.fn() } }));
vi.mock("../notification/push-notification.service", () => ({ pushNotificationService: { sendToClient: vi.fn() } }));
vi.mock("../user/user.repository", () => ({ userRepository: { findRoleAndNameById: vi.fn() } }));
vi.mock("../user-org-roles/user-org-roles.repository", () => ({ userOrgRolesRepository: {} }));

import { realtimeService } from "../../realtime/realtime.service";
import { pushNotificationService } from "../notification/push-notification.service";
import { portalInboxRepository } from "./portal-inbox.repository";
import { portalInboxService } from "./portal-inbox.service";

const repo = vi.mocked(portalInboxRepository);
const CLIENT = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.resetAllMocks();
  repo.findOne.mockResolvedValue({ clientId: CLIENT, orgId: "org-a" } as never);
  repo.insertAgentMessage.mockResolvedValue({} as never);
});

describe("replyAutomatic (the out-of-hours reply in the Customer Hub)", () => {
  it("saves ONE agent row with no user, pushes to the customer and publishes message.sent", async () => {
    await portalInboxService.replyAutomatic("org-a", CLIENT, "  We are closed.  ");
    expect(repo.insertAgentMessage).toHaveBeenCalledTimes(1);
    expect(repo.insertAgentMessage).toHaveBeenCalledWith(CLIENT, null, "Your Travel Agent", "We are closed.");
    expect(pushNotificationService.sendToClient).toHaveBeenCalledTimes(1);
    expect(realtimeService.publish).toHaveBeenCalledWith("org-a", { type: "message.sent", conversationId: `portal:${CLIENT}` });
  });

  it("does not assign, mark read, change the status or copy to Live Chat: staff still owe the customer an answer", async () => {
    await portalInboxService.replyAutomatic("org-a", CLIENT, "hi");
    expect(repo.applyState).not.toHaveBeenCalled();
    expect(repo.insertLiveChatMessage).not.toHaveBeenCalled();
  });

  it("a push failure does not undo the saved message", async () => {
    vi.mocked(pushNotificationService.sendToClient).mockRejectedValue(new Error("push down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(portalInboxService.replyAutomatic("org-a", CLIENT, "hi")).resolves.toBeUndefined();
    expect(repo.insertAgentMessage).toHaveBeenCalledTimes(1);
  });

  it("refuses another agency's client (404) and an empty text, writing nothing", async () => {
    repo.findOne.mockResolvedValue(null);
    await expect(portalInboxService.replyAutomatic("org-b", CLIENT, "hi")).rejects.toMatchObject({ statusCode: 404 });
    await expect(portalInboxService.replyAutomatic("org-a", CLIENT, "   ")).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.insertAgentMessage).not.toHaveBeenCalled();
  });
});
