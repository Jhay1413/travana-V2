import { describe, it, expect, vi } from "vitest";

// The bulk send's HTTP contract: the controller composes each message and the loop lives in sms-bulk.service.
vi.mock("./sms.repository", () => ({ smsRepository: { findOrgNameById: vi.fn(), resolveRecipients: vi.fn() } }));
vi.mock("./sms.service", () => ({ mergeTemplate: (body: string) => body }));
vi.mock("./sms-bulk.service", () => ({ sendBulkSms: vi.fn() }));
vi.mock("./sms-audit.service", () => ({ smsAuditService: { messagesSent: vi.fn() } }));
vi.mock("../platform-admin/platform-admin-credits.repository", () => ({ platformAdminCreditsRepository: {}, startOfMonthUtc: vi.fn() }));
vi.mock("../portal/portal-auth", () => ({ MAGIC_LINK_TTL_MS: 5 }));
vi.mock("../portal/portal-login-token.repository", () => ({ portalLoginTokenRepository: {} }));
vi.mock("../neon-client/neon-client.repository", () => ({ neonClientRepository: {} }));
vi.mock("../auto-messages/auto-messages-gate.service", () => ({ autoMessagesGate: {} }));
vi.mock("../user/user.repository", () => ({ userRepository: { findById: vi.fn() } }));

import { smsController as c } from "./sms.controller";
import { smsRepository } from "./sms.repository";
import { sendBulkSms } from "./sms-bulk.service";
import { userRepository } from "../user/user.repository";

describe("POST /sms/send", () => {
  it("hands the recipients to the bulk service and answers with the same shape as before", async () => {
    const clients = [{ id: "c1" }, { id: "c2" }];
    vi.mocked(userRepository.findById).mockResolvedValue({ id: "u1", role: "agent", firstName: "A", lastName: "B" } as never);
    vi.mocked(smsRepository.resolveRecipients).mockResolvedValue(clients as never);
    const results = [{ clientId: "c1", status: "sent" as const, sid: "s1", overage: false }, { clientId: "c2", status: "failed" as const, error: "x" }];
    vi.mocked(sendBulkSms).mockResolvedValue({ sent: 1, skipped: 0, failed: 1, results });
    const req = {
      body: { bodyOverride: "Hi", recipients: { mode: "all" } }, params: {}, query: {},
      orgId: "o1", orgRole: "agent", orgRoles: ["agent"], user: { authType: "password", userId: "u1" },
    } as never;
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    c.send(req, res as never, vi.fn());
    await new Promise((r) => setImmediate(r));

    expect(sendBulkSms).toHaveBeenCalledWith(expect.objectContaining({ orgId: "o1", userId: "u1", performerName: "A B", templateId: null, triggerSource: "manual", clients }));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: { sent: 1, skipped: 0, failed: 1, total: 2, results }, message: "Sent 1, skipped 0, failed 1" }));
  });
});
