import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./sms.repository", () => ({ smsRepository: { createMessage: vi.fn() } }));
vi.mock("./sms.service", () => ({
  sendSms: vi.fn(),
  consumeSmsCredit: vi.fn(),
  attachChargeToMessage: vi.fn(),
  normalisePhone: (raw: string | null) => (raw ? raw : null),
}));
vi.mock("../usage/usage.service", () => ({ usageService: { recordUsage: vi.fn() } }));

import { sendBulkSms, type BulkSmsInput, type BulkSmsRecipient } from "./sms-bulk.service";
import { smsRepository } from "./sms.repository";
import { attachChargeToMessage, consumeSmsCredit, sendSms } from "./sms.service";
import { usageService } from "../usage/usage.service";

const client = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, firstName: "Sam", surename: "Lee", phoneNumber: "+447700900123", smsOptIn: true, ...over }) as unknown as BulkSmsRecipient;
const input = (over: Partial<BulkSmsInput> = {}): BulkSmsInput => ({
  orgId: "o1", userId: "u1", performerName: "A B", templateId: null, templateName: null, triggerSource: "manual",
  clients: [client("c1")], composeBody: async (c) => "Hi " + c.id, ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(sendSms).mockResolvedValue({ sid: "s1", status: "accepted" });
  vi.mocked(consumeSmsCredit).mockResolvedValue({ enabled: true, overage: true, chargeId: "ch-1" });
  vi.mocked(smsRepository.createMessage).mockResolvedValue({ id: "m1" } as never);
});

describe("sendBulkSms", () => {
  it("counts only the texts that went out, each for the sender, with credit as before", async () => {
    vi.mocked(sendSms).mockResolvedValueOnce({ sid: "s1", status: "accepted" }).mockRejectedValueOnce(new Error("provider down"));
    const out = await sendBulkSms(input({ clients: [client("c1"), client("c2"), client("c3", { smsOptIn: false }), client("c4", { phoneNumber: null })] }));
    expect(out).toEqual({
      sent: 1, skipped: 2, failed: 1,
      results: [
        { clientId: "c1", status: "sent", sid: "s1", overage: true },
        { clientId: "c2", status: "failed", error: "provider down" },
        { clientId: "c3", status: "skipped_optout" },
        { clientId: "c4", status: "skipped_no_phone" },
      ],
    });
    expect(usageService.recordUsage).toHaveBeenCalledTimes(1);
    expect(usageService.recordUsage).toHaveBeenCalledWith({ orgId: "o1", metric: "sms", type: "manual", source: "manual", userId: "u1", channel: "sms" });
    expect(consumeSmsCredit).toHaveBeenCalledTimes(2);
    expect(attachChargeToMessage).toHaveBeenCalledTimes(2);
  });

  it("without an organisation no credit is consumed", async () => {
    await sendBulkSms(input({ orgId: null }));
    expect(consumeSmsCredit).not.toHaveBeenCalled();
    expect(usageService.recordUsage).toHaveBeenCalledWith(expect.objectContaining({ orgId: null }));
  });
});
