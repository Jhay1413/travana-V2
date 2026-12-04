import { describe, expect, it } from "vitest";
import {
  clientIdFromPortalConversationId,
  isPortalConversationId,
  isUuid,
  portalConversationId,
  sendsPortalIdToSendSeven,
  targetsSendSevenWithPortalId,
} from "./portal-conversation-id";

const CLIENT = "0b7c9e66-7425-40de-944b-e07fc1f90ae7";

describe("portal conversation ids", () => {
  it("builds and recognises the portal:<clientId> form", () => {
    expect(portalConversationId(CLIENT)).toBe(`portal:${CLIENT}`);
    expect(isPortalConversationId(`portal:${CLIENT}`)).toBe(true);
  });

  it("does not treat SendSeven ids, empty values or nulls as portal", () => {
    expect(isPortalConversationId("7c9e6679-7425-40de-944b-e07fc1f90ae7")).toBe(false);
    expect(isPortalConversationId("")).toBe(false);
    expect(isPortalConversationId(null)).toBe(false);
    expect(isPortalConversationId(undefined)).toBe(false);
    expect(isPortalConversationId("PORTAL:x")).toBe(false);
  });

  it("extracts the client id only from a well-formed id", () => {
    expect(clientIdFromPortalConversationId(`portal:${CLIENT.toUpperCase()}`)).toBe(CLIENT);
    expect(clientIdFromPortalConversationId("portal:not-a-uuid")).toBeNull();
    expect(clientIdFromPortalConversationId(CLIENT)).toBeNull();
    expect(clientIdFromPortalConversationId(null)).toBeNull();
  });
});

describe("isUuid", () => {
  it("accepts a UUID and nothing else", () => {
    expect(isUuid(CLIENT)).toBe(true);
    expect(isUuid("deal-1")).toBe(false);
    expect(isUuid("../evil")).toBe(false);
    expect(isUuid(null)).toBe(false);
  });
});

describe("the SendSeven request guard", () => {
  it("flags a portal id in the path of a conversations or messages call, encoded or not", () => {
    expect(targetsSendSevenWithPortalId(`/api/v2/conversations/portal:${CLIENT}`)).toBe(true);
    expect(targetsSendSevenWithPortalId(`/api/v2/conversations/portal%3A${CLIENT}/assign/u1`)).toBe(true);
    expect(targetsSendSevenWithPortalId(`/api/v2/messages/portal%3A${CLIENT}`)).toBe(true);
  });

  it("lets the portal endpoints and ordinary SendSeven calls through", () => {
    expect(targetsSendSevenWithPortalId(`/api/v2/portal-conversations/portal%3A${CLIENT}/messages`)).toBe(false);
    expect(targetsSendSevenWithPortalId("/api/v2/conversations/7c9e6679-7425-40de-944b-e07fc1f90ae7")).toBe(false);
    expect(targetsSendSevenWithPortalId("/api/v2/conversations")).toBe(false);
    expect(targetsSendSevenWithPortalId(undefined)).toBe(false);
  });

  it("flags a portal conversation_id in the params or body of a SendSeven call", () => {
    expect(sendsPortalIdToSendSeven({ url: "/api/v2/messages", params: { conversation_id: `portal:${CLIENT}` } })).toBe(true);
    expect(sendsPortalIdToSendSeven({ url: "/api/v2/messages", data: { conversation_id: `portal:${CLIENT}`, text: "hi" } })).toBe(true);
    expect(sendsPortalIdToSendSeven({ url: "/api/v2/messages", data: { conversation_id: "abc", text: "hi" } })).toBe(false);
    // List and other conversation-named fields, snake or camel case.
    expect(sendsPortalIdToSendSeven({ url: "/api/v2/conversations/bulk-close", data: { conversation_ids: ["abc", `portal:${CLIENT}`] } })).toBe(true);
    expect(sendsPortalIdToSendSeven({ url: "/api/v2/conversations/x/merge", data: { target_conversation_id: `portal:${CLIENT}` } })).toBe(true);
    expect(sendsPortalIdToSendSeven({ url: "/api/v2/conversations/x/merge", data: { sourceConversationId: `portal:${CLIENT}` } })).toBe(true);
    expect(sendsPortalIdToSendSeven({ url: "/api/v2/conversations/bulk-close", data: { conversation_ids: ["a", "b"] } })).toBe(false);
    // The same body to the portal endpoint is fine.
    expect(sendsPortalIdToSendSeven({ url: `/api/v2/portal-conversations/portal%3A${CLIENT}/messages`, data: { text: "hi" } })).toBe(false);
  });
});
