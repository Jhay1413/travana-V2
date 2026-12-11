import { describe, expect, it } from "vitest";
import { appendReply, fillInNote, matchesQuickReply, quickReplyChannel } from "./quick-reply";

describe("quick reply helpers", () => {
  it("maps the four channels and hides email and SMS", () => {
    expect(quickReplyChannel("whatsapp")).toBe("whatsapp");
    expect(quickReplyChannel("messenger")).toBe("messenger");
    expect(quickReplyChannel("instagram")).toBe("instagram");
    expect(quickReplyChannel("portal")).toBe("portal");
    expect(quickReplyChannel("email")).toBeNull();
    expect(quickReplyChannel("sms")).toBeNull();
  });

  it("appends after what the agent typed", () => {
    expect(appendReply("", "Hello")).toBe("Hello");
    expect(appendReply("   ", "Hello")).toBe("Hello");
    expect(appendReply("Hi Sarah", "Hello")).toBe("Hi Sarah\nHello");
    expect(appendReply("Hi Sarah\n", "Hello")).toBe("Hi Sarah\nHello");
    expect(appendReply("Hi Sarah ", "Hello")).toBe("Hi Sarah Hello");
  });

  it("names the details left to fill in", () => {
    expect(fillInNote([])).toBeNull();
    expect(fillInNote(["first_name"])).toBe("Fill in: First name");
    expect(fillInNote(["destination", "departure_date"])).toBe("Fill in: Destination, Departure date");
  });

  it("searches title and message", () => {
    const reply = { title: "Running late", body: "We are on our way" };
    expect(matchesQuickReply(reply, "")).toBe(true);
    expect(matchesQuickReply(reply, "LATE")).toBe(true);
    expect(matchesQuickReply(reply, "way")).toBe(true);
    expect(matchesQuickReply(reply, "passport")).toBe(false);
  });
});
