import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MessageQuickReply } from "@shared/schema";
import type { Scope } from "../../utils/scope";

vi.mock("./quick-replies.repository", () => ({
  quickRepliesRepository: { listVisible: vi.fn(), findVisibleById: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), incrementUse: vi.fn() },
}));
vi.mock("../neon-client/neon-client.service", () => ({ neonClientService: { getNeonClientById: vi.fn() } }));
vi.mock("../contact-link/contact-link.service", () => ({ contactLinkService: { getStatus: vi.fn() } }));
vi.mock("../conversations/conversations.service", () => ({ conversationsService: { getById: vi.fn() } }));
vi.mock("../portal-inbox/portal-inbox.service", () => ({ portalInboxService: { getConversation: vi.fn() } }));
vi.mock("../sms/sms.service", () => ({ buildContextForClient: vi.fn() }));
vi.mock("../user/user.repository", () => ({ userRepository: { findRoleAndNameById: vi.fn() } }));
vi.mock("../branch/branch.repository", () => ({ branchRepository: { findById: vi.fn() } }));

import { fillReply, quickRepliesService as service } from "./quick-replies.service";
import { quickRepliesRepository as repo } from "./quick-replies.repository";
import { neonClientService } from "../neon-client/neon-client.service";
import { contactLinkService } from "../contact-link/contact-link.service";
import { conversationsService } from "../conversations/conversations.service";
import { portalInboxService } from "../portal-inbox/portal-inbox.service";
import { buildContextForClient } from "../sms/sms.service";
import { userRepository } from "../user/user.repository";
import { branchRepository } from "../branch/branch.repository";

const CLIENT_ID = "6f9619ff-8b86-d011-b42d-00cf4fc964ff";
const scope = { orgId: "o1", userId: "u1", orgRole: "agent", orgRoles: ["agent"], branchId: "b1" } as unknown as Scope;

function row(over: Partial<MessageQuickReply> = {}): MessageQuickReply {
  return {
    id: "r1", orgId: "o1", title: "Hello", body: "Hi {{first_name}}", channels: ["whatsapp"], visibility: "team",
    ownerUserId: "u1", useCount: 3, lastUsedAt: null, createdBy: "u1", updatedBy: "u1",
    createdAt: new Date("2026-12-01T10:00:00Z"), updatedAt: new Date("2026-12-02T10:00:00Z"), ...over,
  };
}
const client = { id: CLIENT_ID, orgId: "o1", firstName: "Sarah Jane", surename: "Lee", email: "s@x.com" };
const input = { title: "Hello", body: "Hi {{first_name}}", channels: ["whatsapp" as const], visibility: "team" as const };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(buildContextForClient).mockResolvedValue({ destination: "Rome", departure_date: "1 Jun 2027" } as never);
  vi.mocked(userRepository.findRoleAndNameById).mockResolvedValue({ name: "James Bond", role: "agent" });
  vi.mocked(branchRepository.findById).mockResolvedValue({ phone: "01234 567890" } as never);
  vi.mocked(repo.incrementUse).mockResolvedValue(undefined);
});

describe("fillReply", () => {
  it("fills known values and leaves unknown ones as {Label}, listed once", () => {
    const out = fillReply("Hi {{first_name}}, {{destination}} on {{departure_date}} / {{destination}}", { first_name: "Sam", destination: "" });
    expect(out.text).toBe("Hi Sam, {Destination} on {Departure date} / {Destination}");
    expect(out.unresolved).toEqual(["destination", "departure_date"]);
  });
  it("leaves text it does not recognise untouched", () => {
    expect(fillReply("Hi {{whatever}}", {})).toEqual({ text: "Hi {{whatever}}", unresolved: [] });
  });
});

describe("list / available", () => {
  it("maps rows, flags the caller's own and scopes by org and user", async () => {
    vi.mocked(repo.listVisible).mockResolvedValue([row(), row({ id: "r2", ownerUserId: "u2", channels: ["portal", "whatsapp"] })]);
    const out = await service.list(scope);
    expect(repo.listVisible).toHaveBeenCalledWith("o1", "u1");
    expect(out.items.map((i) => i.isMine)).toEqual([true, false]);
    expect(out.items[1].channels).toEqual(["whatsapp", "portal"]);
    expect(out.items[0].updatedAt).toBe("2026-12-02T10:00:00.000Z");
  });
  it("passes the channel to the repository", async () => {
    vi.mocked(repo.listVisible).mockResolvedValue([]);
    await service.available(scope, "portal");
    expect(repo.listVisible).toHaveBeenCalledWith("o1", "u1", "portal");
  });
  it("refuses a caller with no org or no user", async () => {
    await expect(service.list({ ...scope, orgId: "" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.list({ ...scope, userId: null })).rejects.toMatchObject({ statusCode: 401 });
  });
});

describe("create / update / remove", () => {
  it("creates with the caller as owner and org from scope", async () => {
    vi.mocked(repo.insert).mockResolvedValue(row());
    await service.create(scope, input);
    expect(repo.insert).toHaveBeenCalledWith("o1", "u1", { ...input, ownerUserId: "u1" });
  });
  it("404s when the reply is not visible to the caller (other org or someone's private one)", async () => {
    vi.mocked(repo.findVisibleById).mockResolvedValue(null);
    await expect(service.update(scope, "r1", input)).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.update).not.toHaveBeenCalled();
  });
  it("keeps the original owner on an edit by a colleague", async () => {
    vi.mocked(repo.findVisibleById).mockResolvedValue(row({ ownerUserId: "u2" }));
    vi.mocked(repo.update).mockResolvedValue(row({ ownerUserId: "u2" }));
    await service.update(scope, "r1", input);
    expect(repo.update).toHaveBeenCalledWith("o1", "u1", "r1", { ...input, ownerUserId: "u2" });
  });
  it("refuses making a colleague's team reply private", async () => {
    vi.mocked(repo.findVisibleById).mockResolvedValue(row({ ownerUserId: "u2" }));
    await expect(service.update(scope, "r1", { ...input, visibility: "me" })).rejects.toMatchObject({ statusCode: 403 });
    expect(repo.update).not.toHaveBeenCalled();
  });
  it("lets the owner make their team reply private", async () => {
    vi.mocked(repo.findVisibleById).mockResolvedValue(row());
    vi.mocked(repo.update).mockResolvedValue(row({ visibility: "me" }));
    await expect(service.update(scope, "r1", { ...input, visibility: "me" })).resolves.toMatchObject({ visibility: "me" });
  });
  it("404s when update loses the race", async () => {
    vi.mocked(repo.findVisibleById).mockResolvedValue(row());
    vi.mocked(repo.update).mockResolvedValue(null);
    await expect(service.update(scope, "r1", input)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("delete 404s when nothing was removed", async () => {
    vi.mocked(repo.delete).mockResolvedValue(false);
    await expect(service.remove(scope, "r1")).rejects.toMatchObject({ statusCode: 404 });
    vi.mocked(repo.delete).mockResolvedValue(true);
    await expect(service.remove(scope, "r1")).resolves.toEqual({ removed: true });
  });
});

describe("render", () => {
  beforeEach(() => vi.mocked(repo.findVisibleById).mockResolvedValue(row({ body: "Hi {{first_name}}, {{destination}} {{departure_date}} - {{agent_name}} {{shop_phone}}" })));

  it("404s for a reply the caller cannot see, before touching any client", async () => {
    vi.mocked(repo.findVisibleById).mockResolvedValue(null);
    await expect(service.render(scope, "r1", { clientId: CLIENT_ID })).rejects.toMatchObject({ statusCode: 404 });
    expect(neonClientService.getNeonClientById).not.toHaveBeenCalled();
    expect(repo.incrementUse).not.toHaveBeenCalled();
  });

  it("renders from a client inside the caller's scope and counts the use", async () => {
    vi.mocked(neonClientService.getNeonClientById).mockResolvedValue(client as never);
    const out = await service.render(scope, "r1", { clientId: CLIENT_ID });
    expect(neonClientService.getNeonClientById).toHaveBeenCalledWith(CLIENT_ID, scope);
    expect(out).toEqual({ text: "Hi Sarah, Rome 1 Jun 2027 - James 01234 567890", unresolved: [] });
    expect(repo.incrementUse).toHaveBeenCalledWith("o1", "r1");
  });

  it("an out-of-scope client is a 404 and nothing is counted", async () => {
    vi.mocked(neonClientService.getNeonClientById).mockRejectedValue(Object.assign(new Error("Client not found"), { statusCode: 404 }));
    await expect(service.render(scope, "r1", { clientId: CLIENT_ID })).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.incrementUse).not.toHaveBeenCalled();
  });

  it("a SendSeven conversation resolves its linked client through the contact link", async () => {
    vi.mocked(conversationsService.getById).mockResolvedValue({ id: "c1", contact_id: "ct1" } as never);
    vi.mocked(contactLinkService.getStatus).mockResolvedValue({ linkedClient: client } as never);
    const out = await service.render(scope, "r1", { conversationId: "c1" });
    expect(conversationsService.getById).toHaveBeenCalledWith("o1", "c1");
    expect(contactLinkService.getStatus).toHaveBeenCalledWith("ct1", {}, scope);
    expect(out.text).toContain("Hi Sarah");
  });

  it("an unlinked or out-of-scope linked client leaves client details unresolved but still renders", async () => {
    vi.mocked(conversationsService.getById).mockResolvedValue({ id: "c1", contact_id: "ct1" } as never);
    vi.mocked(contactLinkService.getStatus).mockResolvedValue({ linkedClient: null } as never);
    const out = await service.render(scope, "r1", { conversationId: "c1" });
    expect(out.unresolved).toEqual(["first_name", "destination", "departure_date"]);
    expect(out.text).toBe("Hi {First name}, {Destination} {Departure date} - James 01234 567890");
    expect(buildContextForClient).not.toHaveBeenCalled();
  });

  it("a conversation that is not the org's is a 404 and nothing else runs", async () => {
    vi.mocked(conversationsService.getById).mockRejectedValue(Object.assign(new Error("nf"), { statusCode: 404 }));
    await expect(service.render(scope, "r1", { conversationId: "c9" })).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.incrementUse).not.toHaveBeenCalled();
  });

  it("a portal conversation must be one of the org's portal chats", async () => {
    vi.mocked(portalInboxService.getConversation).mockRejectedValue(Object.assign(new Error("nf"), { statusCode: 404 }));
    await expect(service.render(scope, "r1", { conversationId: `portal:${CLIENT_ID}` })).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.render(scope, "r1", { conversationId: "portal:not-a-uuid" })).rejects.toMatchObject({ statusCode: 404 });
    expect(conversationsService.getById).not.toHaveBeenCalled();
  });

  it("a valid portal conversation resolves its client through the client scope", async () => {
    vi.mocked(portalInboxService.getConversation).mockResolvedValue({} as never);
    vi.mocked(neonClientService.getNeonClientById).mockResolvedValue(client as never);
    const out = await service.render(scope, "r1", { conversationId: `portal:${CLIENT_ID}` });
    expect(portalInboxService.getConversation).toHaveBeenCalledWith("o1", `portal:${CLIENT_ID}`);
    expect(out.text).toContain("Hi Sarah");
  });

  it("a portal chat whose client the caller cannot see still renders, details unresolved", async () => {
    vi.mocked(portalInboxService.getConversation).mockResolvedValue({} as never);
    vi.mocked(neonClientService.getNeonClientById).mockRejectedValue(new Error("Client not found"));
    const out = await service.render(scope, "r1", { conversationId: `portal:${CLIENT_ID}` });
    expect(out.unresolved).toContain("first_name");
  });

  it("an unresolved shop phone (caller has no branch) is listed", async () => {
    vi.mocked(neonClientService.getNeonClientById).mockResolvedValue(client as never);
    const out = await service.render({ ...scope, branchId: null } as Scope, "r1", { clientId: CLIENT_ID });
    expect(out.unresolved).toEqual(["shop_phone"]);
    expect(branchRepository.findById).not.toHaveBeenCalled();
  });

  it("a failing use counter never fails the render", async () => {
    vi.mocked(neonClientService.getNeonClientById).mockResolvedValue(client as never);
    vi.mocked(repo.incrementUse).mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(service.render(scope, "r1", { clientId: CLIENT_ID })).resolves.toMatchObject({ unresolved: [] });
  });
});
