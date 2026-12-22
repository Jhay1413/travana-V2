import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";

vi.mock("@/api/client/axios-client", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

import { isellCheckKeys, recordManualRequest } from "./use-isell-check";
import type { BookingIsellChecksView } from "../types";

const view: BookingIsellChecksView = { latest: null, history: [], comparison: null, requests: [], grokSetUp: true };
const result = { requestedAt: "2026-12-18T10:30:00.000Z", dispatched: false, dispatchStatus: "not_configured" as const };

describe("recordManualRequest (the onSuccess of Check iSell now)", () => {
  it("writes the new request into the SAME key the panel and the costings card read, then re-reads that key", async () => {
    const qc = new QueryClient();
    qc.setQueryData(isellCheckKeys.booking("b1"), view);
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    await recordManualRequest(qc, "b1", result);
    const cached = qc.getQueryData<BookingIsellChecksView>(isellCheckKeys.booking("b1"));
    expect(cached?.requests).toHaveLength(1);
    expect(cached?.requests[0]).toMatchObject({ reason: "manual", status: "open", requestedAt: result.requestedAt });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: isellCheckKeys.booking("b1") });
    // The panel and the card use the key for exactly this booking and no other.
    expect(qc.getQueryData(isellCheckKeys.booking("b2"))).toBeUndefined();
  });

  it("does nothing to the cache when the checks were never loaded (it only invalidates)", async () => {
    const qc = new QueryClient();
    await recordManualRequest(qc, "b1", result);
    expect(qc.getQueryData(isellCheckKeys.booking("b1"))).toBeUndefined();
  });

  it("the booking key is the one useBookingIsellChecks uses", () => {
    expect(isellCheckKeys.booking("b1")).toEqual(["isell-check", "booking", "b1"]);
  });
});
