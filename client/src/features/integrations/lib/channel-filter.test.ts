import { describe, expect, it } from "vitest";
import { defaultSelection, effectiveSelection, filterSummaries } from "./channel-filter";
import { ch, lostHealth, summaries } from "./integrations-test-data";

const s = summaries([ch({ id: "w" }), ch({ id: "i", channel_type: "instagram", name: "Tina IG" })], lostHealth("i", "instagram", "Tina IG"));
const types = (l: ReturnType<typeof filterSummaries>) => l.map((x) => x.type);

describe("filterSummaries", () => {
  it("All keeps everything, Connected the ones with an account, Not connected the rest", () => {
    expect(types(filterSummaries(s, { query: "", show: "all" }))).toEqual(["whatsapp", "messenger", "instagram", "telegram"]);
    expect(types(filterSummaries(s, { query: "", show: "on" }))).toEqual(["whatsapp", "instagram"]);
    expect(types(filterSummaries(s, { query: "", show: "off" }))).toEqual(["messenger", "telegram"]);
  });

  it("Not connected includes a type whose accounts are all inactive; Connected leaves it out", () => {
    const inactive = summaries([ch({ id: "w" }), ch({ id: "m", channel_type: "messenger", is_active: false })]);
    expect(types(filterSummaries(inactive, { query: "", show: "off" }))).toEqual(["messenger", "instagram", "telegram"]);
    expect(types(filterSummaries(inactive, { query: "", show: "on" }))).toEqual(["whatsapp"]);
  });

  it("searches the name, the sub-label and the description, ignoring case and spaces at the ends", () => {
    expect(types(filterSummaries(s, { query: "  FACEBOOK ", show: "all" }))).toEqual(["messenger"]);
    expect(types(filterSummaries(s, { query: "messaging apps", show: "all" }))).toHaveLength(4);
    expect(types(filterSummaries(s, { query: "direct messages", show: "all" }))).toEqual(["instagram"]);
    expect(filterSummaries(s, { query: "zzz", show: "all" })).toEqual([]);
  });

  it("combines search and status", () => {
    expect(types(filterSummaries(s, { query: "chat", show: "off" }))).toEqual(["telegram"]);
  });
});

describe("defaultSelection", () => {
  it("is the first channel needing attention, else the first channel", () => {
    expect(defaultSelection(s)).toBe("instagram");
    expect(defaultSelection(summaries([ch({})]))).toBe("whatsapp");
    expect(defaultSelection([])).toBeNull();
  });
});

describe("effectiveSelection", () => {
  it("keeps the person's pick while it exists, else falls back to the default", () => {
    expect(effectiveSelection(s, "telegram")).toBe("telegram");
    expect(effectiveSelection(s, "gmail")).toBe("instagram");
    expect(effectiveSelection(s, null)).toBe("instagram");
  });
  it("keeps a pick that the search or filter has hidden (the panel still shows it; no card is highlighted)", () => {
    const hidden = filterSummaries(s, { query: "facebook", show: "all" });
    expect(types(hidden)).toEqual(["messenger"]);
    expect(effectiveSelection(s, "whatsapp")).toBe("whatsapp");
    expect(hidden.some((x) => x.type === "whatsapp")).toBe(false);
  });
});
