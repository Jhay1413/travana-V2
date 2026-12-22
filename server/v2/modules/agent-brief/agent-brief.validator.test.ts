import { describe, expect, it } from "vitest";
import { getAgentBriefValidator, getNoteValidator, saveNoteValidator } from "./agent-brief.validator";

describe("getAgentBriefValidator", () => {
  it("accepts today, yesterday and no day", () => {
    expect(getAgentBriefValidator.safeParse({ params: { userId: "u_123-abc" }, query: { day: "yesterday" }, body: {} }).success).toBe(true);
    expect(getAgentBriefValidator.parse({ params: { userId: "u1" }, query: {} }).query.day).toBe("today");
  });

  it("rejects an unknown day and a malformed user id", () => {
    expect(getAgentBriefValidator.safeParse({ params: { userId: "u1" }, query: { day: "tomorrow" } }).success).toBe(false);
    expect(getAgentBriefValidator.safeParse({ params: { userId: "a b" }, query: {} }).success).toBe(false);
    expect(getAgentBriefValidator.safeParse({ params: { userId: "x".repeat(129) }, query: {} }).success).toBe(false);
    expect(getNoteValidator.safeParse({ params: { userId: "" } }).success).toBe(false);
  });
});

describe("saveNoteValidator", () => {
  it("accepts a note up to 5000 characters, including an empty one", () => {
    expect(saveNoteValidator.safeParse({ params: { userId: "u1" }, body: { body: "" } }).success).toBe(true);
    expect(saveNoteValidator.safeParse({ params: { userId: "u1" }, body: { body: "x".repeat(5000) } }).success).toBe(true);
  });

  it("rejects a longer note and a body that is not text", () => {
    expect(saveNoteValidator.safeParse({ params: { userId: "u1" }, body: { body: "x".repeat(5001) } }).success).toBe(false);
    expect(saveNoteValidator.safeParse({ params: { userId: "u1" }, body: { body: 12 } }).success).toBe(false);
    expect(saveNoteValidator.safeParse({ params: { userId: "u1" }, body: {} }).success).toBe(false);
  });
});
