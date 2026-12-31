import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../contact-link/contact-link.repository", () => ({
  contactLinkRepository: { findByClient: vi.fn(), findByContact: vi.fn(), link: vi.fn() },
}));
vi.mock("../conversations/conversations.repository", () => ({ conversationsRepository: { list: vi.fn() } }));
vi.mock("../conversations/conversations.service", () => ({ conversationsService: { getById: vi.fn() } }));
vi.mock("../neon-client/neon-client.service", () => ({ neonClientService: { getNeonClientById: vi.fn() } }));
vi.mock("../organization/organization.repository", () => ({ organizationRepository: { findById: vi.fn() } }));
vi.mock("../user/user.repository", () => ({ userRepository: { findById: vi.fn() } }));
vi.mock("./whatsapp-templates.repository", () => ({ whatsappTemplatesRepository: { send: vi.fn() } }));
vi.mock("../sms/sms.service", () => ({
  normalisePhone: (raw: string | null | undefined) => {
    const p = (raw ?? "").replace(/[^\d+]/g, "");
    if (!p) return null;
    if (p.startsWith("+")) return p;
    if (p.startsWith("0")) return `+44${p.slice(1)}`;
    return p.startsWith("44") ? `+${p}` : `+44${p}`;
  },
}));

import { relinkAfterPhoneSend, resolveWhatsappRecipient } from "./whatsapp-recipient.service";
import { contactLinkRepository } from "../contact-link/contact-link.repository";
import { conversationsRepository } from "../conversations/conversations.repository";
import { conversationsService } from "../conversations/conversations.service";
import { neonClientService } from "../neon-client/neon-client.service";
import type { ListConversationsParams, SsConversation } from "../conversations/conversations.types";

const PROFILE = "07700 900123";
const conversation = (contactId: string, phone: string | null, channelType = "whatsapp"): SsConversation =>
  ({ id: `cv-${contactId}`, tenant_id: "t", channel_id: "ch1", status: "open", created_at: "x", channel_type: channelType, contact_id: contactId, contact: phone ? { phone } : {} });

/** What SendSeven answers for the linked contact's chats and for the search by number. */
function sendSeven(own: SsConversation[], search: SsConversation[] = []): void {
  vi.mocked(conversationsRepository.list).mockImplementation(async (p: ListConversationsParams) =>
    ({ items: p.contactId ? own : search, pagination: {} }) as never);
}

const resolve = (profilePhone: string | null = PROFILE) => resolveWhatsappRecipient({ orgId: "o1", clientId: "c1", profilePhone });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.mocked(contactLinkRepository.findByClient).mockResolvedValue({ sendsevenContactId: "old" } as never);
  sendSeven([conversation("old", "07911 123456")]);
});

describe("resolveWhatsappRecipient", () => {
  it.each(["07700900123", "+447700900123", "447700900123", "+44 (0)7700 900123"])("same number written as %s: the link stands", async (phone) => {
    sendSeven([conversation("old", phone)]);
    expect(await resolve()).toEqual({ contactId: "old", replacesContactId: null });
  });

  it("no link: nothing to look up, send by number", async () => {
    vi.mocked(contactLinkRepository.findByClient).mockResolvedValue(null);
    expect(await resolve()).toEqual({ contactId: null, replacesContactId: null });
    expect(conversationsRepository.list).not.toHaveBeenCalled();
  });

  it("no profile number: the linked contact is used as before", async () => {
    expect(await resolve(null)).toEqual({ contactId: "old", replacesContactId: null });
    expect(conversationsRepository.list).not.toHaveBeenCalled();
  });

  it("different number, no chat for the profile number: send by number, replacing the old link", async () => {
    expect(await resolve()).toEqual({ contactId: null, replacesContactId: "old" });
  });

  it("different number with an existing chat for the profile number: that contact, WhatsApp preferred", async () => {
    sendSeven([conversation("old", "07911 123456")], [conversation("sms", "07700900123", "sms"), conversation("new", "+447700900123")]);
    expect(await resolve()).toEqual({ contactId: "new", replacesContactId: "old" });
  });

  it("a search hit whose number is not the profile number is ignored", async () => {
    sendSeven([], [conversation("other", "07700 999999")]);
    expect(await resolve()).toEqual({ contactId: null, replacesContactId: "old" });
  });

  it("a linked contact with no number, or no chat at all: the profile number wins", async () => {
    sendSeven([conversation("old", null)]);
    expect((await resolve()).replacesContactId).toBe("old");
    sendSeven([]);
    expect((await resolve()).replacesContactId).toBe("old");
  });

  it("a failed lookup: the profile number wins", async () => {
    vi.mocked(conversationsRepository.list).mockRejectedValue(new Error("down"));
    expect(await resolve()).toEqual({ contactId: null, replacesContactId: "old" });
  });
});

describe("relinkAfterPhoneSend", () => {
  const run = () => relinkAfterPhoneSend({ orgId: "o1", clientId: "c1", profilePhone: PROFILE, conversationId: "cv9", userId: "u1" });
  beforeEach(() => {
    vi.mocked(conversationsService.getById).mockResolvedValue({ contact_id: "new" } as never);
    vi.mocked(neonClientService.getNeonClientById).mockResolvedValue({ id: "c1" } as never);
    vi.mocked(contactLinkRepository.findByContact).mockResolvedValue(null);
  });

  it("moves the client to the contact just messaged", async () => {
    await run();
    expect(contactLinkRepository.link).toHaveBeenCalledWith("o1", "new", "c1", "u1");
  });

  it("leaves every link alone when the new contact belongs to another client", async () => {
    vi.mocked(contactLinkRepository.findByContact).mockResolvedValue({ clientId: "c2" } as never);
    await run();
    expect(contactLinkRepository.link).not.toHaveBeenCalled();
  });

  it("does nothing when the numbers match", async () => {
    sendSeven([conversation("old", PROFILE)]);
    await run();
    expect(contactLinkRepository.link).not.toHaveBeenCalled();
  });

  it("never throws: the message is already out", async () => {
    vi.mocked(contactLinkRepository.findByClient).mockRejectedValue(new Error("db"));
    await expect(run()).resolves.toBeUndefined();
  });
});
