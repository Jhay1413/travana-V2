import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

vi.mock("./agent-brief.service", () => ({ agentBriefService: { getBrief: vi.fn(), getNote: vi.fn(), saveNote: vi.fn() } }));

import { agentBriefController as controller } from "./agent-brief.controller";
import { agentBriefService } from "./agent-brief.service";

function res() {
  const r = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), setHeader: vi.fn().mockReturnThis() };
  return r as unknown as Response & typeof r;
}

function req(over: Partial<Request>): Request {
  return { orgId: "o1", orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null, query: {}, params: { userId: "u9" }, body: {}, ...over } as unknown as Request;
}

beforeEach(() => vi.resetAllMocks());

describe("getBrief", () => {
  it("defaults to today, passes the person, and is never cached", async () => {
    vi.mocked(agentBriefService.getBrief).mockResolvedValue({ day: "today" } as never);
    const response = res();
    await controller.getBrief(req({}), response, vi.fn());
    expect(agentBriefService.getBrief).toHaveBeenCalledWith(expect.objectContaining({ orgId: "o1" }), "u9", "today");
    expect(response.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: { day: "today" } }));
  });

  it("passes yesterday through", async () => {
    vi.mocked(agentBriefService.getBrief).mockResolvedValue({} as never);
    await controller.getBrief(req({ query: { day: "yesterday" } as never }), res(), vi.fn());
    expect(agentBriefService.getBrief).toHaveBeenCalledWith(expect.anything(), "u9", "yesterday");
  });
});

describe("notes", () => {
  it("reads the note without caching it", async () => {
    vi.mocked(agentBriefService.getNote).mockResolvedValue({ body: "b", updatedAt: null, updatedByName: null });
    const response = res();
    await controller.getNote(req({}), response, vi.fn());
    expect(agentBriefService.getNote).toHaveBeenCalledWith(expect.anything(), "u9");
    expect(response.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
  });

  it("hands the text to the service and answers with the saved note", async () => {
    vi.mocked(agentBriefService.saveNote).mockResolvedValue({ body: "agreed", updatedAt: "2026-12-14T10:00:00.000Z", updatedByName: "Tina" });
    const response = res();
    await controller.saveNote(req({ body: { body: "agreed" } }), response, vi.fn());
    expect(agentBriefService.saveNote).toHaveBeenCalledWith(expect.anything(), "u9", "agreed");
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ body: "agreed" }) }));
  });
});
