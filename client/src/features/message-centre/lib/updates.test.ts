import { describe, expect, it } from "vitest";
import { DETAIL_LABELS } from "@shared/messages/details";
import type { QuickReply } from "../types";
import {
  UPDATE_CHANNELS,
  UPDATE_DETAIL_KEYS,
  bodyCounter,
  clampBody,
  deleteQuestion,
  draftFromReply,
  draftProblem,
  emptyDraft,
  filterReplies,
  insertAtCursor,
  privateOption,
  serverMessage,
  snippetOf,
  storedLength,
  toInput,
  toggleChannel,
  usedLabel,
} from "./updates";

function reply(over: Partial<QuickReply> = {}): QuickReply {
  return {
    id: "r1",
    title: "Running late",
    body: "Hi {{first_name}}, we are running a little late.",
    channels: ["whatsapp", "portal"],
    visibility: "team",
    useCount: 0,
    isMine: true,
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...over,
  };
}

describe("updates lib", () => {
  it("offers only the five allowed details and four channels", () => {
    expect(UPDATE_DETAIL_KEYS).toEqual(["first_name", "destination", "departure_date", "agent_name", "shop_phone"]);
    expect(UPDATE_CHANNELS.map((c) => c.label)).toEqual(["WhatsApp", "Messenger", "Instagram", "Customer Hub"]);
  });

  it("shows stored placeholders as {Label} and stores them back named", () => {
    const draft = draftFromReply(reply());
    expect(draft.text).toBe("Hi {First name}, we are running a little late.");
    expect(toInput(draft).body).toBe("Hi {{first_name}}, we are running a little late.");
  });

  it("trims and orders channels when building the input", () => {
    const input = toInput({ title: "  Hello  ", text: " Hi ", channels: ["portal", "whatsapp"], visibility: "me" });
    expect(input).toEqual({ title: "Hello", body: "Hi", channels: ["whatsapp", "portal"], visibility: "me" });
  });

  it("starts a new update on WhatsApp and Messenger for the whole team", () => {
    expect(emptyDraft()).toEqual({ title: "", text: "", channels: ["whatsapp", "messenger"], visibility: "team" });
  });

  it("toggles channels without reordering", () => {
    expect(toggleChannel(["whatsapp"], "portal")).toEqual(["whatsapp", "portal"]);
    expect(toggleChannel(["whatsapp", "portal"], "whatsapp")).toEqual(["portal"]);
    expect(toggleChannel(["portal"], "messenger")).toEqual(["messenger", "portal"]);
  });

  it("inserts a detail at the cursor with a space when it would touch a word", () => {
    const labelOf = (k: keyof typeof DETAIL_LABELS) => DETAIL_LABELS[k];
    expect(insertAtCursor("Hi ", 3, "first_name", labelOf)).toEqual({ text: "Hi {First name}", cursor: 15 });
    expect(insertAtCursor("Hi", 2, "first_name", labelOf).text).toBe("Hi {First name}");
    expect(insertAtCursor("Hi , bye", 3, "first_name", labelOf).text).toBe("Hi {First name}, bye");
    expect(insertAtCursor("", 0, "destination", labelOf)).toEqual({ text: "{Destination}", cursor: 13 });
    expect(insertAtCursor("abc", 99, "agent_name", labelOf).text).toBe("abc {Agent name}");
  });

  it("counts the stored length, which is longer than the display form", () => {
    expect(storedLength("{First name}")).toBe("{{first_name}}".length);
    expect(bodyCounter("abc")).toBe("3 of 700 characters");
  });

  it("clamps the message to 700 stored characters", () => {
    const long = "a".repeat(695) + "{First name}";
    const clamped = clampBody(long);
    expect(storedLength(clamped)).toBeLessThanOrEqual(700);
    expect(clamped.startsWith("a".repeat(695))).toBe(true);
    expect(clampBody("short")).toBe("short");
    expect(clampBody("b".repeat(900))).toHaveLength(700);
  });

  it("reports the first problem in the draft", () => {
    const ok = { title: "T", text: "Hello", channels: ["whatsapp" as const], visibility: "team" as const };
    expect(draftProblem(ok)).toBeNull();
    expect(draftProblem({ ...ok, title: " " })).toBe("Give it a name and a message.");
    expect(draftProblem({ ...ok, text: "" })).toBe("Give it a name and a message.");
    expect(draftProblem({ ...ok, channels: [] })).toBe("Pick at least one channel.");
    expect(draftProblem({ ...ok, title: "x".repeat(81) })).toContain("under 80");
  });

  it("words the usage count", () => {
    expect(usedLabel(0)).toBe("new");
    expect(usedLabel(12)).toBe("used 12×");
  });

  it("makes a one-line snippet with placeholders", () => {
    expect(snippetOf("Hi {{first_name}},\n\nsee you   soon")).toBe("Hi {First name}, see you soon");
  });

  it("searches name and message as staff read them", () => {
    const list = [reply(), reply({ id: "r2", title: "Passport reminder", body: "Bring your passport" })];
    expect(filterReplies(list, "")).toHaveLength(2);
    expect(filterReplies(list, "PASSPORT").map((r) => r.id)).toEqual(["r2"]);
    expect(filterReplies(list, "first name").map((r) => r.id)).toEqual(["r1"]);
    expect(filterReplies(list, "zzz")).toEqual([]);
  });

  it("words the delete question by who it is shared with", () => {
    expect(deleteQuestion("me")).toBe("Delete this update?");
    expect(deleteQuestion("team")).toBe("Delete for everyone?");
  });

  it("blocks Just me on a team update written by someone else", () => {
    expect(privateOption(null).disabled).toBe(false);
    expect(privateOption(reply({ isMine: true })).disabled).toBe(false);
    const other = privateOption(reply({ isMine: false }));
    expect(other.disabled).toBe(true);
    expect(other.reason).toMatch(/wrote this update/);
  });

  it("prefers the server message", () => {
    expect(serverMessage({ response: { data: { message: "Choose at least one channel" } } })).toBe("Choose at least one channel");
    expect(serverMessage(new Error("boom"))).toBe("boom");
    expect(serverMessage(null)).toBe("Something went wrong. Please try again.");
  });
});
