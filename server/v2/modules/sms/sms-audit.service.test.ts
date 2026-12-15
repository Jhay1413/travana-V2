import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: vi.fn() } }));

import { smsAuditService } from "./sms-audit.service";
import { activityLogService } from "../activity-log/activity-log.service";

const ctx = { orgId: "o1", userId: "u1" };
const record = vi.mocked(activityLogService.recordEntity);

beforeEach(() => vi.clearAllMocks());

describe("smsAuditService", () => {
  it("template created / edited / deleted use the template action and the template name", () => {
    smsAuditService.templateCreated(ctx, { id: "t1", name: "Welcome" });
    smsAuditService.templateEdited(ctx, { id: "t1", name: "Welcome" }, ["body", "active"]);
    smsAuditService.templateDeleted(ctx, "t1", "Welcome");
    expect(record).toHaveBeenNthCalledWith(1, ctx, "settings.template.change", { type: "sms-template", id: "t1", label: "Welcome" }, { summary: "Created the text message template Welcome" });
    expect(record).toHaveBeenNthCalledWith(2, ctx, "settings.template.change", { type: "sms-template", id: "t1", label: "Welcome" }, { summary: "Edited the text message template Welcome", metadata: { fields: ["body", "active"] } });
    expect(record).toHaveBeenNthCalledWith(3, ctx, "settings.template.change", { type: "sms-template", id: "t1", label: "Welcome" }, { summary: "Deleted the text message template Welcome" });
  });

  it("a delete of an unknown template still reads cleanly", () => {
    smsAuditService.templateDeleted(ctx, "t9", undefined);
    expect(record.mock.calls[0]![3]).toEqual({ summary: "Deleted the text message template" });
  });

  it("a send reports counts and channel, never text; a single recipient carries the client id", () => {
    smsAuditService.messagesSent(ctx, { recipients: 1, singleClientId: "c1", purpose: "manual", sent: 1, skipped: 0, failed: 0 });
    expect(record).toHaveBeenCalledWith(ctx, "message.send", { type: "sms", id: "c1" }, {
      summary: "Sent a text message to 1 client",
      metadata: { channel: "sms", purpose: "manual", recipients: 1, sent: 1, skipped: 0, failed: 0 },
    });
    smsAuditService.messagesSent(ctx, { recipients: 3, singleClientId: null, purpose: "manual", sent: 2, skipped: 1, failed: 0 });
    expect(record.mock.calls[1]![2]).toEqual({ type: "sms", id: null });
    expect(record.mock.calls[1]![3]).toMatchObject({ summary: "Sent a text message to 3 clients" });
  });
});
