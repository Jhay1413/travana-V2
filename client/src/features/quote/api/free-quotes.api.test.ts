import { beforeEach, describe, expect, it, vi } from "vitest";
import axiosClient from "@/api/client/axios-client";
import { quoteApi } from "./quote.api";

vi.mock("@/api/client/axios-client", () => ({ default: { get: vi.fn() } }));

const get = vi.mocked(axiosClient.get);
const sent = (): URL => new URL(String(get.mock.calls[0][0]), "http://test");

beforeEach(() => {
  get.mockReset();
  get.mockResolvedValue({ data: {} });
});

describe("free quotes board params", () => {
  it("adds types, escaped destinations and featured to the list", async () => {
    await quoteApi.getFreeQuotes(0, 12, false, "none", "", "", "", false, false, "all", [], undefined, { types: ["med", "usa"], dests: ["Majorca, Alcudia"], featured: true });
    expect(sent().pathname).toBe("/api/v2/quotes/free");
    expect(sent().searchParams.get("types")).toBe("med,usa");
    expect(sent().searchParams.get("dests")).toBe("Majorca\\, Alcudia");
    expect(sent().searchParams.get("featured")).toBe("true");
  });

  it("sends none of them by default", async () => {
    await quoteApi.getFreeQuotes();
    expect(sent().search).toBe("?page=0&pageSize=12");
  });

  it("asks for the board facets with the list's filters", async () => {
    await quoteApi.getFreeQuoteBoardFacets({ search: "sun", tags: ["a", "b"], socialStatus: "draft", showOnPortal: true, types: ["med"], rangeStart: "ignored" });
    expect(sent().pathname).toBe("/api/v2/quotes/free/board-facets");
    expect(Object.fromEntries(sent().searchParams)).toEqual({ search: "sun", tags: "a,b", socialStatus: "draft", showOnPortal: "true", types: "med" });
  });

  it("sends the schedule range only for a date filter", async () => {
    await quoteApi.getFreeQuoteBoardFacets({ scheduledOnly: true, scheduleFilter: "today", rangeStart: "a", rangeEnd: "b" });
    expect(Object.fromEntries(sent().searchParams)).toEqual({ scheduledOnly: "true", scheduleFilter: "today", rangeStart: "a", rangeEnd: "b" });
  });
});
