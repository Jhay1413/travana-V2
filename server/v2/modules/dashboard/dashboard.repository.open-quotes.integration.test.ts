import { describe, it, expect, beforeAll } from "vitest";
import { dashboardRepository } from "./dashboard.repository";
import { makeBooking, makeClient, makeOrg, makeQuote, makeTransaction, makeUser, truncateAll } from "../../test/factories";

// A quote on a deal that already has a live booking is not open. A lost / inactive booking does not close the deal.
let userId: string;
const WINDOWS = {
  todayStart: new Date("2020-01-01T00:00:00Z"),
  weekStart: new Date("2020-01-01T00:00:00Z"),
  monthStart: new Date("2020-01-01T00:00:00Z"),
  monthEnd: new Date("2100-01-01T00:00:00Z"),
};

beforeAll(async () => {
  await truncateAll();
  const org = await makeOrg();
  const agent = await makeUser();
  userId = agent.id;
  const client = await makeClient({ orgId: org.id });
  const deal = (status: "on_quote" | "on_booking") => makeTransaction({ user_id: agent.id, org_id: org.id, client_id: client.id, status });

  const open = await deal("on_quote");
  await makeQuote({ transaction_id: open.id, package_commission: "100", isFreeQuote: false });

  const converted = await deal("on_booking");
  await makeQuote({ transaction_id: converted.id, package_commission: "900", isFreeQuote: false });
  await makeBooking({ transaction_id: converted.id, booking_status: "BOOKED" });

  const lostBooking = await deal("on_booking");
  await makeQuote({ transaction_id: lostBooking.id, package_commission: "10", isFreeQuote: false });
  await makeBooking({ transaction_id: lostBooking.id, booking_status: "LOST" });
});

describe("open quote figures leave out quotes on a converted deal", () => {
  it("agent stats: open value counts the open deal and the deal whose booking was lost, not the converted one", async () => {
    const s = await dashboardRepository.getAgentStats(userId, WINDOWS);
    expect(s.totalOpenQuotesValue).toBe(110);
    expect(s.quotesCount).toBe(2);
  });
});
