import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// A customer's message (all three kinds) is saved, then shown in the staff Inbox, then copied to Live Chat.
// A failure in either of the last two steps is logged as an error and must never lose or block the message.

vi.mock("./portal.repository", () => ({
  portalRepository: {
    insertClientPortalMessage: vi.fn(),
    hasClientInterestMessage: vi.fn(),
    findClientOrg: vi.fn(),
    findDealForInterest: vi.fn(),
  },
}));
vi.mock("./portal-quotes.service", () => ({ portalQuotesService: {} }));
vi.mock("../quote/quote-public.repository", () => ({ quotePublicRepository: {} }));
vi.mock("../quote/quote-public.service", () => ({ quotePublicService: {} }));
vi.mock("../../../services/portal-chat-bridge", () => ({ bridgePortalMessageToChat: vi.fn() }));
vi.mock("../portal-inbox/portal-inbox.service", () => ({ portalInboxService: { recordCustomerMessage: vi.fn() } }));
vi.mock("../auto-messages/out-of-hours/out-of-hours.hook", () => ({ onPortalInbound: vi.fn() }));
vi.mock("../referral/referral.service", () => ({}));
vi.mock("../referral/referral-payout.service", () => ({}));
vi.mock("../referral/referral-withdrawal.service", () => ({}));
vi.mock("../wallet/wallet.service", () => ({}));
vi.mock("../tag/tag.service", () => ({}));
vi.mock("../notification/push-notification.service", () => ({}));

import { portalService } from "./portal.service";
import { portalRepository } from "./portal.repository";
import { bridgePortalMessageToChat } from "../../../services/portal-chat-bridge";
import { portalInboxService } from "../portal-inbox/portal-inbox.service";
import { onPortalInbound } from "../auto-messages/out-of-hours/out-of-hours.hook";

const repo = vi.mocked(portalRepository);
const inbox = vi.mocked(portalInboxService);
const bridge = vi.mocked(bridgePortalMessageToChat);
const DEAL = "11111111-1111-4111-8111-111111111111";

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  repo.insertClientPortalMessage.mockResolvedValue(undefined);
  repo.hasClientInterestMessage.mockResolvedValue(false);
  repo.findClientOrg.mockResolvedValue({ orgId: "org-a" });
  repo.findDealForInterest.mockResolvedValue({ title: "Deal", destinationName: null, countryName: null });
  inbox.recordCustomerMessage.mockResolvedValue(undefined);
  bridge.mockResolvedValue(undefined);
});

afterEach(() => errorSpy.mockRestore());

describe("a customer's message reaches the Inbox", () => {
  it("a plain message: saved, then Inbox, then Live Chat, in that order", async () => {
    const order: string[] = [];
    repo.insertClientPortalMessage.mockImplementation(async () => void order.push("save"));
    inbox.recordCustomerMessage.mockImplementation(async () => void order.push("inbox"));
    bridge.mockImplementation(async () => void order.push("bridge"));
    await portalService.sendMessage("c1", "  Hello  ");
    expect(order).toEqual(["save", "inbox", "bridge"]);
    expect(repo.insertClientPortalMessage).toHaveBeenCalledWith("c1", "Hello");
    expect(inbox.recordCustomerMessage).toHaveBeenCalledWith("c1");
    expect(bridge.mock.calls[0].slice(0, 3)).toEqual(["c1", "Hello", false]);
  });

  it("a quote request does the same", async () => {
    await portalService.submitQuoteRequest("c1", { destination: "Spain" });
    expect(repo.insertClientPortalMessage).toHaveBeenCalledTimes(1);
    expect(inbox.recordCustomerMessage).toHaveBeenCalledWith("c1");
    expect(bridge.mock.calls[0][2]).toBe(false);
  });

  it("an 'I'm interested' tap does the same, and still copies the deal link to Live Chat", async () => {
    expect(await portalService.recordInterest("c1", DEAL)).toEqual({ alreadyTold: false });
    expect(inbox.recordCustomerMessage).toHaveBeenCalledWith("c1");
    expect(bridge.mock.calls[0][2]).toBe(true);
    expect(bridge.mock.calls[0][3]?.html).toContain(`/quotes/${DEAL}`);
  });

  it("a repeat tap sends nothing to the Inbox either", async () => {
    repo.hasClientInterestMessage.mockResolvedValue(true);
    expect(await portalService.recordInterest("c1", DEAL)).toEqual({ alreadyTold: true });
    expect(inbox.recordCustomerMessage).not.toHaveBeenCalled();
  });
});

describe("a failing step never loses or blocks the message, and is logged as an error", () => {
  it("Inbox step fails: the message is saved, Live Chat still gets it, the call succeeds, an error is logged", async () => {
    inbox.recordCustomerMessage.mockRejectedValue(new Error("db down"));
    await expect(portalService.sendMessage("c1", "Hello")).resolves.toBeUndefined();
    expect(repo.insertClientPortalMessage).toHaveBeenCalledTimes(1);
    expect(bridge).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][0])).toContain("not shown in the Inbox");
  });

  it("Live Chat bridge fails: the call succeeds and an error is logged", async () => {
    bridge.mockRejectedValue(new Error("bridge down"));
    await expect(portalService.submitQuoteRequest("c1", {})).resolves.toBeUndefined();
    expect(inbox.recordCustomerMessage).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][0])).toContain("not copied to Live Chat");
  });

  it("both fail on an interested tap: still answers alreadyTold false", async () => {
    inbox.recordCustomerMessage.mockRejectedValue(new Error("x"));
    bridge.mockRejectedValue(new Error("y"));
    await expect(portalService.recordInterest("c1", DEAL)).resolves.toEqual({ alreadyTold: false });
    expect(errorSpy).toHaveBeenCalledTimes(2);
  });

  it("when saving the message itself fails, nothing is shown anywhere", async () => {
    repo.insertClientPortalMessage.mockRejectedValue(new Error("save failed"));
    await expect(portalService.sendMessage("c1", "Hello")).rejects.toThrow("save failed");
    expect(inbox.recordCustomerMessage).not.toHaveBeenCalled();
    expect(bridge).not.toHaveBeenCalled();
  });
});

describe('out-of-hours hook', () => {
  it('is called once, with the client, AFTER the message is saved and shown in the Inbox', async () => {
    const order: string[] = [];
    repo.insertClientPortalMessage.mockImplementation(async () => void order.push('saved'));
    inbox.recordCustomerMessage.mockImplementation(async () => void order.push('inbox'));
    vi.mocked(onPortalInbound).mockImplementation(async () => void order.push('hook'));
    await portalService.sendMessage('c1', 'hello');
    expect(order).toEqual(['saved', 'inbox', 'hook']);
    expect(onPortalInbound).toHaveBeenCalledWith('c1');
  });

  it('a failing Inbox step does not stop the hook', async () => {
    inbox.recordCustomerMessage.mockRejectedValue(new Error('x'));
    await portalService.sendMessage('c1', 'hello');
    expect(onPortalInbound).toHaveBeenCalledTimes(1);
  });
});
