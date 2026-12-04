import { describe, expect, it } from "vitest";
import { activeSnooze, clientDisplayName, needsReply, toConversationDto, toMessageDto } from "./portal-inbox.mapper";
import type { PortalConversationRow } from "./portal-inbox.types";

const CLIENT = "11111111-1111-4111-8111-111111111111";
const DEAL = "33333333-3333-4333-8333-333333333333";
const NOW = new Date("2026-12-04T12:00:00Z");

const row = (over: Partial<PortalConversationRow> = {}): PortalConversationRow => ({
  clientId: CLIENT,
  orgId: "org-a",
  firstName: "Sam",
  surname: "Traveller",
  phone: "07700900000",
  email: null,
  firstMessageAt: new Date("2026-12-01T09:00:00Z"),
  lastMessageAt: new Date("2026-12-03T09:00:00Z"),
  lastCustomerAt: new Date("2026-12-03T09:00:00Z"),
  lastAgentAt: null,
  unreadCount: 2,
  status: null,
  snoozedUntil: null,
  assignedUserId: null,
  assigneeName: null,
  conversationType: null,
  staffLastReadAt: null,
  stateUpdatedAt: null,
  ...over,
});

describe("toConversationDto", () => {
  it("fills the Inbox conversation fields the client maps from, with channel portal", () => {
    expect(toConversationDto(row({ assignedUserId: "u1", assigneeName: "Ann", conversationType: "sales" }), undefined, NOW)).toEqual({
      id: `portal:${CLIENT}`,
      tenant_id: "org-a",
      channel_id: "portal",
      channel_type: "portal",
      status: "open",
      created_at: "2026-12-01T09:00:00.000Z",
      updated_at: "2026-12-03T09:00:00.000Z",
      contact_id: CLIENT,
      client_id: CLIENT,
      contact: { id: CLIENT, name: "Sam Traveller", phone: "07700900000", email: null },
      subject: "Sam Traveller",
      assigned_user_id: "u1",
      assigned_user: { id: "u1", name: "Ann" },
      conversation_type: "sales",
      last_message_at: "2026-12-03T09:00:00.000Z",
      last_message: null,
      is_live_chat: false,
      is_email: false,
      is_portal: true,
      needs_reply: true,
      unread: true,
      unread_count: 2,
      snoozed_until: null,
      snooze_reopen_on_message: true,
      closed_at: null,
      tags: [],
      inbox_id: null,
      last_customer_message_at: "2026-12-03T09:00:00.000Z",
      last_agent_message_at: null,
    });
  });

  it("the last message hides the deal marker and carries the deal id", () => {
    const dto = toConversationDto(row(), { clientId: CLIENT, sender: "client", text: `❤️ Interested in deal: Beach Deal [deal:${DEAL}]`, createdAt: new Date("2026-12-03T09:00:00Z") }, NOW);
    expect(dto.last_message).toMatchObject({ text: "❤️ Interested in deal: Beach Deal", direction: "inbound", deal_id: DEAL, message_type: "text" });
  });

  it("an agent's last message is outbound and shown exactly as stored", () => {
    const dto = toConversationDto(row(), { clientId: CLIENT, sender: "agent", text: "hello [deal:abc]", createdAt: new Date("2026-12-03T10:00:00Z") }, NOW);
    expect(dto.last_message).toMatchObject({ text: "hello [deal:abc]", direction: "outbound", deal_id: null });
  });

  it("done shows as closed with no snooze; a future snooze is reported and a lapsed one is not", () => {
    expect(toConversationDto(row({ status: "done", snoozedUntil: new Date("2027-01-01") }), undefined, NOW)).toMatchObject({ status: "closed", snoozed_until: null });
    expect(toConversationDto(row({ status: "open", snoozedUntil: new Date("2026-12-05T09:00:00Z") }), undefined, NOW).snoozed_until).toBe("2026-12-05T09:00:00.000Z");
    expect(toConversationDto(row({ status: "open", snoozedUntil: new Date("2026-12-04T11:00:00Z") }), undefined, NOW).snoozed_until).toBeNull();
  });
});

describe("closed_at and the no-row default", () => {
  it("a Done conversation reports when its state row last changed, not the last message time", () => {
    const dto = toConversationDto(row({ status: "done", stateUpdatedAt: new Date("2026-12-04T08:00:00Z") }), undefined, NOW);
    expect(dto).toMatchObject({ status: "closed", closed_at: "2026-12-04T08:00:00.000Z" });
  });
  it("Done only by the no-row default (answered, never touched) has no closed_at; an open one never does", () => {
    expect(toConversationDto(row({ status: "done", stateUpdatedAt: null }), undefined, NOW)).toMatchObject({ status: "closed", closed_at: null });
    expect(toConversationDto(row({ status: "open", stateUpdatedAt: new Date("2026-12-04T08:00:00Z") }), undefined, NOW).closed_at).toBeNull();
  });
  it("no state row, customer spoke last: Open and needing a reply; agent spoke last: Done and not needing one", () => {
    const customerLast = row({ status: "open", lastCustomerAt: new Date("2026-12-03T09:00:00Z"), lastAgentAt: new Date("2026-12-02T09:00:00Z") });
    expect(toConversationDto(customerLast, undefined, NOW)).toMatchObject({ status: "open", needs_reply: true });
    const agentLast = row({ status: "done", lastCustomerAt: new Date("2026-12-02T09:00:00Z"), lastAgentAt: new Date("2026-12-03T09:00:00Z"), unreadCount: 0 });
    expect(toConversationDto(agentLast, undefined, NOW)).toMatchObject({ status: "closed", needs_reply: false });
  });
});

describe("deal links cannot be spoofed by customer text", () => {
  const ID = "33333333-3333-4333-8333-333333333333";
  const msg = (text: string, sender: "client" | "agent" = "client") => toMessageDto({ id: "m", sender, agentId: null, agentName: null, text, createdAt: new Date() }, CLIENT, "Sam");

  it("a normal sentence carrying a marker has no deal_id and is shown exactly as typed", () => {
    const out = msg(`Look at this [deal:${ID}]`);
    expect(out.deal_id).toBeNull();
    expect(out.text).toBe(`Look at this [deal:${ID}]`);
  });
  it("a bare tail that is not a UUID is no deal", () => {
    expect(msg("❤️ Interested in deal: javascript:alert(1)").deal_id).toBeNull();
  });
  it("the exact interest shape gets a deal_id with the marker hidden; an agent's identical text never does", () => {
    const text = `❤️ Interested in deal: Beach Deal (Paphos) [deal:${ID}]`;
    expect(msg(text)).toMatchObject({ deal_id: ID, text: "❤️ Interested in deal: Beach Deal (Paphos)" });
    expect(msg(text, "agent").deal_id).toBeNull();
  });
  it("the same rule applies to the list's last message", () => {
    const last = (text: string) => toConversationDto(row(), { clientId: CLIENT, sender: "client", text, createdAt: new Date() }, NOW).last_message;
    expect(last(`hi [deal:${ID}]`)).toMatchObject({ deal_id: null, text: `hi [deal:${ID}]` });
    expect(last(`❤️ Interested in deal: Beach Deal [deal:${ID}]`)).toMatchObject({ deal_id: ID });
  });
});

describe("helpers", () => {
  it("needsReply: the customer's message is newer than staff's, or staff never replied", () => {
    expect(needsReply({ lastCustomerAt: null, lastAgentAt: null })).toBe(false);
    expect(needsReply({ lastCustomerAt: new Date(2), lastAgentAt: null })).toBe(true);
    expect(needsReply({ lastCustomerAt: new Date(2), lastAgentAt: new Date(1) })).toBe(true);
    expect(needsReply({ lastCustomerAt: new Date(1), lastAgentAt: new Date(2) })).toBe(false);
  });
  it("activeSnooze ignores done and lapsed snoozes", () => {
    expect(activeSnooze({ status: "done", snoozedUntil: new Date("2027-01-01") }, NOW)).toBeNull();
    expect(activeSnooze({ status: null, snoozedUntil: null }, NOW)).toBeNull();
    expect(activeSnooze({ status: "open", snoozedUntil: new Date("2026-12-04T12:00:00Z") }, NOW)).toBeNull();
  });
  it("clientDisplayName falls back for a nameless client", () => {
    expect(clientDisplayName({ firstName: " Sam ", surname: null })).toBe("Sam");
    expect(clientDisplayName({ firstName: null, surname: null })).toBe("Portal customer");
  });
});

describe("toMessageDto", () => {
  it("a customer message is inbound, named after the client, no author meta", () => {
    const dto = toMessageDto({ id: "m1", sender: "client", agentId: null, agentName: null, text: "Hi", createdAt: new Date("2026-12-03T09:00:00Z") }, CLIENT, "Sam Traveller");
    expect(dto).toMatchObject({
      id: "m1",
      conversation_id: `portal:${CLIENT}`,
      direction: "inbound",
      sender_type: "client",
      sender_name: "Sam Traveller",
      agent_id: null,
      meta: null,
      text: "Hi",
      attachments: [],
      is_internal: false,
      created_at: "2026-12-03T09:00:00.000Z",
      sent_at: "2026-12-03T09:00:00.000Z",
    });
  });
  it("an agent message is outbound with the author meta the Inbox already renders", () => {
    const dto = toMessageDto({ id: "m2", sender: "agent", agentId: "u1", agentName: null, text: "Hello", createdAt: new Date() }, CLIENT, "Sam");
    expect(dto).toMatchObject({ direction: "outbound", sender_name: "Agent", agent_id: "u1", meta: { source: "travana-agent", agent: { name: "Agent" } } });
  });
});
