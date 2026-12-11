import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../quote/quote-public.repository", () => ({ quotePublicRepository: { updateSentInfo: vi.fn() } }));
vi.mock("../quote-message/quote-message.repository", () => ({
  quoteMessageRepository: { findOrgIdByQuote: vi.fn(), findByOrg: vi.fn() },
}));

import { quoteShareRepository } from "./quote-share.repository";
import { quotePublicRepository } from "../quote/quote-public.repository";
import { quoteMessageRepository } from "../quote-message/quote-message.repository";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(quoteMessageRepository.findOrgIdByQuote).mockResolvedValue("o1");
});

describe("quoteShareRepository.updateSentInfo", () => {
  it("leaves the end date alone when the agency has no settings row (links never end, as before)", async () => {
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue(null);
    await quoteShareRepository.updateSentInfo("q1", "sms");
    expect(quotePublicRepository.updateSentInfo).toHaveBeenCalledWith("q1", "sms", undefined);
  });

  it("leaves it alone when the quote has no agency", async () => {
    vi.mocked(quoteMessageRepository.findOrgIdByQuote).mockResolvedValue(null);
    await quoteShareRepository.updateSentInfo("q1", "link");
    expect(quotePublicRepository.updateSentInfo).toHaveBeenCalledWith("q1", "link", undefined);
  });

  it("sets the end date linkDays after now once the agency has settings", async () => {
    vi.mocked(quoteMessageRepository.findByOrg).mockResolvedValue({ body: null, signOffAgent: false, linkDays: 14 });
    const before = Date.now();
    await quoteShareRepository.updateSentInfo("q1", "whatsapp");
    const until = vi.mocked(quotePublicRepository.updateSentInfo).mock.calls[0]?.[2] as Date;
    expect(until.getTime() - before).toBeGreaterThanOrEqual(14 * 86_400_000);
    expect(until.getTime() - before).toBeLessThan(14 * 86_400_000 + 5_000);
  });
});
