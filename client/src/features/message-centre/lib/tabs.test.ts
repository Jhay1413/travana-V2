import { describe, expect, it } from "vitest";
import type { MessageCentreOverview } from "../types";
import { tabCount, tabFromSearch } from "./tabs";

const overview: MessageCentreOverview = {
  connection: { state: "connected", numbers: [] },
  templates: { approved: 1, total: 6, pending: 0, rejected: 0 },
  automatic: { on: 3, total: 9, channel: "whatsapp", quietHours: false },
  sentThisMonth: 0,
};

describe("tabFromSearch", () => {
  it("reads a known tab and ignores anything else", () => {
    expect(tabFromSearch("?tab=automatic")).toBe("automatic");
    expect(tabFromSearch("?tab=nope")).toBe("templates");
    expect(tabFromSearch("")).toBe("templates");
  });
});

describe("tabCount", () => {
  it("is empty until the overview loads", () => {
    expect(tabCount("templates", undefined)).toBeNull();
  });
  it("counts templates and automatic messages that are on", () => {
    expect(tabCount("templates", overview)).toBe("6");
    expect(tabCount("automatic", overview)).toBe("3 on");
    expect(tabCount("quote", overview)).toBeNull();
  });
  it("hides the templates count without a WhatsApp number", () => {
    expect(tabCount("templates", { ...overview, templates: null })).toBeNull();
  });
});
