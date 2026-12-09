import { describe, it, expect, beforeAll } from "vitest";
import { bookingRepository } from "./booking.repository";
import { neonClientRepository } from "../neon-client/neon-client.repository";
import { LIVE_EXPECTED, seedLiveBookingScenario, type LiveBookingFixture } from "../../test/live-booking-fixture";

let fx: LiveBookingFixture;

beforeAll(async () => {
  fx = await seedLiveBookingScenario();
});

describe("client booking counts count live bookings only", () => {
  it("VIP count (countByClientId)", async () => {
    expect(await bookingRepository.countByClientId(fx.clientId)).toBe(LIVE_EXPECTED.bookings);
  });

  it("client list deal counts (countDealsByClientIds booking part)", async () => {
    const [row] = await neonClientRepository.countDealsByClientIds([fx.clientId]);
    expect(row.bookingCount).toBe(LIVE_EXPECTED.bookings);
  });
});
