import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

vi.mock("./daily-brief.service", () => ({ dailyBriefService: { getBrief: vi.fn(), setMeetingTick: vi.fn() } }));

import { dailyBriefController as controller } from "./daily-brief.controller";
import { dailyBriefService } from "./daily-brief.service";

function res() {
  const r = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), setHeader: vi.fn().mockReturnThis() };
  return r as unknown as Response & typeof r;
}

function req(over: Partial<Request>): Request {
  return { orgId: "o1", orgRole: "org_admin", orgRoles: ["org_admin"], branchId: null, query: {}, params: {}, body: {}, ...over } as unknown as Request;
}

beforeEach(() => vi.resetAllMocks());

describe("getBrief", () => {
  it("defaults to today and the whole agency, and is never cached", async () => {
    vi.mocked(dailyBriefService.getBrief).mockResolvedValue({ day: "today" } as never);
    const response = res();
    await controller.getBrief(req({}), response, vi.fn());
    expect(dailyBriefService.getBrief).toHaveBeenCalledWith(expect.objectContaining({ orgId: "o1" }), "today", "agency");
    expect(response.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: { day: "today" } }));
  });

  it("passes the chosen day and scope through", async () => {
    vi.mocked(dailyBriefService.getBrief).mockResolvedValue({} as never);
    await controller.getBrief(req({ query: { day: "yesterday", scope: "homeworkers" } as never }), res(), vi.fn());
    expect(dailyBriefService.getBrief).toHaveBeenCalledWith(expect.anything(), "yesterday", "homeworkers");
  });
});

describe("tickPoint", () => {
  it("hands the key, date and flag to the service", async () => {
    vi.mocked(dailyBriefService.setMeetingTick).mockResolvedValue({ key: "target", date: "2026-12-14", ticked: true });
    const response = res();
    await controller.tickPoint(req({ params: { pointKey: "target" } as never, body: { date: "2026-12-14", ticked: true } }), response, vi.fn());
    expect(dailyBriefService.setMeetingTick).toHaveBeenCalledWith(expect.anything(), "target", "2026-12-14", true);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ data: { key: "target", date: "2026-12-14", ticked: true } }));
  });
});
