import { describe, it, expect, vi, beforeEach } from "vitest";

const gate = vi.hoisted(() => ({ ruleVerdict: vi.fn() }));
vi.mock("../whatsapp-templates/whatsapp-recipient.service", () => ({ relinkAfterPhoneSend: vi.fn() }));
vi.mock("../auto-messages/auto-messages-gate.service", () => ({ autoMessagesGate: gate }));
vi.mock("./customer-messaging.repository", () => ({
  LogUnavailableError: class extends Error {},
  customerMessagingRepository: { listActiveSwitchRows: vi.fn() },
}));
vi.mock("../sms/sms.repository", () => ({ smsRepository: {} }));
vi.mock("../sms/sms.service", () => ({ normalisePhone: vi.fn(), buildContextForClient: vi.fn() }));
vi.mock("../whatsapp-templates/whatsapp-settings.service", () => ({ whatsappSettingsService: {} }));
vi.mock("../conversation-integration/conversation-integration.service", () => ({ conversationIntegrationService: {} }));
vi.mock("../channels/channels.service", () => ({ channelsService: {} }));
vi.mock("../usage/usage.service", () => ({ usageService: {} }));
vi.mock("../whatsapp-templates/whatsapp-templates.repository", () => ({ whatsappTemplatesRepository: {} }));
vi.mock("../whatsapp-templates/whatsapp-delivery.service", () => ({ pickWhatsappChannel: vi.fn(), resolveVariableValues: vi.fn(), sendTemplate: vi.fn(), templateRecipient: vi.fn() }));
vi.mock("../utils/sendseven", () => ({ runWithSendSevenConfigAsync: vi.fn() }));

import { isSwitchedOn } from "./customer-messaging-whatsapp.service";
import { customerMessagingRepository as repo } from "./customer-messaging.repository";
import { relinkAfterPhoneSend } from "../whatsapp-templates/whatsapp-recipient.service";

const input = (over: Partial<{ triggerDaysBefore: number; bookingId: string }> = {}) => ({
  orgId: "o1",
  purpose: "departure_reminder" as const,
  context: { bookingId: "b1", triggerDaysBefore: 14, ...over },
});
const activeRow = { autoTrigger: "days_before_departure", category: "custom", triggerDaysBefore: 14 };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("isSwitchedOn precedence", () => {
  it("with no rule, the legacy SMS active row decides (nothing flips at deploy)", async () => {
    gate.ruleVerdict.mockResolvedValue("legacy");
    vi.mocked(repo.listActiveSwitchRows).mockResolvedValue([activeRow]);
    expect(await isSwitchedOn(input())).toBe(true);
    vi.mocked(repo.listActiveSwitchRows).mockResolvedValue([]);
    expect(await isSwitchedOn(input())).toBe(false);
  });

  it("a rule that says on wins even when no SMS row is active", async () => {
    gate.ruleVerdict.mockResolvedValue("on");
    vi.mocked(repo.listActiveSwitchRows).mockResolvedValue([]);
    expect(await isSwitchedOn(input())).toBe(true);
    expect(repo.listActiveSwitchRows).not.toHaveBeenCalled();
  });

  it("a rule that says off wins even when an SMS row is active", async () => {
    gate.ruleVerdict.mockResolvedValue("off");
    vi.mocked(repo.listActiveSwitchRows).mockResolvedValue([activeRow]);
    expect(await isSwitchedOn(input())).toBe(false);
    expect(repo.listActiveSwitchRows).not.toHaveBeenCalled();
  });

  it("asks the gate with the org, purpose, days and booking", async () => {
    gate.ruleVerdict.mockResolvedValue("off");
    await isSwitchedOn(input());
    expect(gate.ruleVerdict).toHaveBeenCalledWith({ orgId: "o1", purpose: "departure_reminder", triggerDaysBefore: 14, bookingId: "b1" });
  });
});
