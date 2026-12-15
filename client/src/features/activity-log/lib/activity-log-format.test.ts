import { describe, it, expect } from "vitest";
import { detailsText, formatWhen, whatText, whoText } from "./activity-log-format";

describe("formatWhen", () => {
  it("shows UK time: winter is UTC, summer is one hour ahead", () => {
    expect(formatWhen("2026-12-15T14:32:00Z")).toBe("15 Dec, 14:32");
    expect(formatWhen("2026-07-01T14:32:00Z")).toBe("1 Jul, 15:32");
  });
  it("is empty for a bad value", () => {
    expect(formatWhen("nope")).toBe("");
  });
});

describe("whoText", () => {
  it("names the person, marks a Super Admin acting inside the agency, and handles a failed sign-in", () => {
    expect(whoText({ actorName: "Ann Agent", impersonated: false, action: "client.create" })).toBe("Ann Agent");
    expect(whoText({ actorName: "Pat", impersonated: true, action: "deal.update" })).toBe("Pat (Super Admin)");
    expect(whoText({ actorName: null, impersonated: false, action: "auth.sign_in_failed" })).toBe("Not signed in");
    expect(whoText({ actorName: " ", impersonated: false, action: "client.create" })).toBe("Someone");
  });
});

describe("whatText", () => {
  it("prefers the summary, then the label of the thing, then the action label", () => {
    expect(whatText({ summary: "Created a client", entityLabel: "Jane", label: "Client created" })).toBe("Created a client");
    expect(whatText({ summary: null, entityLabel: "Jane", label: "Client created" })).toBe("Jane");
    expect(whatText({ summary: null, entityLabel: null, label: "Client created" })).toBe("Client created");
  });
});

describe("detailsText", () => {
  it("shows small facts only", () => {
    expect(detailsText({ orgName: null, metadata: { fields: ["status", "priority"], channel: "sms", outcome: "fallback", rows: 5 } }))
      .toBe("Changed: status, priority · Channel: sms · Result: opened on their own phone · 5 rows");
    expect(detailsText({ orgName: null, metadata: null })).toBe("");
    expect(detailsText({ orgName: "Acme", metadata: { on: false } }, true)).toBe("Acme · Switched off");
  });
});
