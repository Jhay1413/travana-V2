import { describe, expect, it } from "vitest";
import { mcpUrl, restBaseUrl, routineStatusText, setupSteps, sortTokens, webhookUrlProblem } from "./connector";

describe("connector addresses", () => {
  it("builds the MCP and REST addresses from the origin, ignoring a trailing slash", () => {
    expect(mcpUrl("https://app.travana.test")).toBe("https://app.travana.test/api/v2/isell/mcp");
    expect(mcpUrl("https://app.travana.test/")).toBe("https://app.travana.test/api/v2/isell/mcp");
    expect(restBaseUrl("https://app.travana.test")).toBe("https://app.travana.test/api/v2/isell");
  });

  it("setup steps name the header and the connector, and never contain a real token", () => {
    const steps = setupSteps("https://app.travana.test").join("\n");
    expect(steps).toContain("Authorization: Bearer <token>");
    expect(steps).toContain("https://app.travana.test/api/v2/isell/mcp");
    expect(steps).toContain("list_pending_checks");
    expect(steps).toContain("submit_booking_checks_batch");
    expect(steps).not.toMatch(/trv_/);
    expect(steps).toContain("never include names, dates of birth, email addresses or phone numbers");
  });
});

describe("webhookUrlProblem", () => {
  it("blank is fine (it clears the URL); http and nonsense are not", () => {
    expect(webhookUrlProblem("")).toBeNull();
    expect(webhookUrlProblem("   ")).toBeNull();
    expect(webhookUrlProblem("https://hooks.example.com/abc")).toBeNull();
    expect(webhookUrlProblem("http://hooks.example.com/abc")).toMatch(/https/);
    expect(webhookUrlProblem("https://")).toMatch(/valid/);
  });
});

describe("routineStatusText", () => {
  const fmt = (iso: string) => `at ${iso.slice(0, 10)}`;
  it("never sent, sent, failed", () => {
    expect(routineStatusText({ lastStatus: null, lastError: null, lastTriggeredAt: null }, fmt)).toBe("Not sent yet");
    expect(routineStatusText({ lastStatus: "sent", lastError: null, lastTriggeredAt: "2026-12-18T07:00:00Z" }, fmt)).toBe("Last sent at 2026-12-18");
    expect(routineStatusText({ lastStatus: "failed", lastError: "Grok answered HTTP 502", lastTriggeredAt: "2026-12-18T07:00:00Z" }, fmt)).toBe(
      "Last attempt at 2026-12-18 failed: Grok answered HTTP 502",
    );
  });
});

describe("sortTokens", () => {
  it("active tokens first (newest first), revoked last", () => {
    const sorted = sortTokens([
      { id: "a", revokedAt: "2026-12-01T00:00:00Z", createdAt: "2026-11-01T00:00:00Z" },
      { id: "b", revokedAt: null, createdAt: "2026-10-01T00:00:00Z" },
      { id: "c", revokedAt: null, createdAt: "2026-12-10T00:00:00Z" },
    ]);
    expect(sorted.map((t) => t.id)).toEqual(["c", "b", "a"]);
  });
});
