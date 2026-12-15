import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./platform-admin.repository", () => ({ platformAdminRepository: { orgExists: vi.fn() } }));
vi.mock("../bot-config/bot-config.service", () => ({
  botConfigService: { getStatus: vi.fn(), update: vi.fn(), enable: vi.fn(), disable: vi.fn(), setMode: vi.fn() },
}));
vi.mock("../knowledge-base/knowledge-base.service", () => ({
  knowledgeBaseService: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));

import { platformAdminAiService } from "./platform-admin-ai.service";
import { platformAdminRepository } from "./platform-admin.repository";
import { botConfigService } from "../bot-config/bot-config.service";
import { knowledgeBaseService } from "../knowledge-base/knowledge-base.service";

const ORG = "org-1";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(platformAdminRepository.orgExists).mockResolvedValue(true);
});

describe("platformAdminAiService", () => {
  it("passes the explicit org id to the bot-config service", async () => {
    vi.mocked(botConfigService.update).mockResolvedValue({ config: null } as never);
    await platformAdminAiService.updateBotConfig(ORG, { greeting: "Hello" }, "admin-1");
    expect(botConfigService.update).toHaveBeenCalledWith(ORG, { greeting: "Hello" }, "admin-1");

    await platformAdminAiService.enableBot(ORG, "draft");
    expect(botConfigService.enable).toHaveBeenCalledWith(ORG, "draft");
    await platformAdminAiService.disableBot(ORG);
    expect(botConfigService.disable).toHaveBeenCalledWith(ORG);
    await platformAdminAiService.setBotMode(ORG, "send");
    expect(botConfigService.setMode).toHaveBeenCalledWith(ORG, "send");
    await platformAdminAiService.getBotConfig(ORG);
    expect(botConfigService.getStatus).toHaveBeenCalledWith(ORG);
  });

  it("passes the explicit org id to the knowledge-base service", async () => {
    await platformAdminAiService.listKnowledge(ORG);
    expect(knowledgeBaseService.list).toHaveBeenCalledWith(ORG);
    await platformAdminAiService.createKnowledge(ORG, { title: "T", content: "C" } as never, "admin-1");
    expect(knowledgeBaseService.create).toHaveBeenCalledWith(ORG, { title: "T", content: "C" }, "admin-1");
    await platformAdminAiService.updateKnowledge(ORG, "e1", { title: "T2" });
    expect(knowledgeBaseService.update).toHaveBeenCalledWith(ORG, "e1", { title: "T2" });
    await platformAdminAiService.removeKnowledge(ORG, "e1");
    expect(knowledgeBaseService.remove).toHaveBeenCalledWith(ORG, "e1");
  });

  it("404s for an unknown organisation and touches nothing", async () => {
    vi.mocked(platformAdminRepository.orgExists).mockResolvedValue(false);
    await expect(platformAdminAiService.getBotConfig("missing")).rejects.toMatchObject({ statusCode: 404 });
    await expect(platformAdminAiService.updateBotConfig("missing", {}, null)).rejects.toMatchObject({ statusCode: 404 });
    await expect(platformAdminAiService.enableBot("missing", undefined)).rejects.toMatchObject({ statusCode: 404 });
    await expect(platformAdminAiService.listKnowledge("missing")).rejects.toMatchObject({ statusCode: 404 });
    await expect(platformAdminAiService.createKnowledge("missing", {} as never, null)).rejects.toMatchObject({ statusCode: 404 });
    await expect(platformAdminAiService.removeKnowledge("missing", "e1")).rejects.toMatchObject({ statusCode: 404 });
    expect(botConfigService.update).not.toHaveBeenCalled();
    expect(botConfigService.enable).not.toHaveBeenCalled();
    expect(knowledgeBaseService.create).not.toHaveBeenCalled();
    expect(knowledgeBaseService.remove).not.toHaveBeenCalled();
  });
});
