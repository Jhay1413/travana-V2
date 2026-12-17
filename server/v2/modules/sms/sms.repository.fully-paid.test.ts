import { describe, it, expect, vi } from "vitest";

vi.mock("../../config/database", () => ({ db: {}, pool: {} }));
vi.mock("../portal/portal-quotes.repository", () => ({ customerVisibleQuoteWhere: vi.fn() }));
vi.mock("../portal/portal.repository", () => ({ liveBookingWhere: vi.fn() }));

import { smsRepository } from "./sms.repository";

describe("the old automatic balance reminder is gone", () => {
  it("the SMS repository no longer reads the paid tick (staff send balance reminders from Balances)", () => {
    expect(smsRepository).not.toHaveProperty("isBookingFullyPaid");
  });
});
